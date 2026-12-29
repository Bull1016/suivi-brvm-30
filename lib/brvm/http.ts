import { createHash, timingSafeEqual } from "node:crypto";
import { Ratelimit, type Duration } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

type HeaderMap = Record<string, string | string[] | undefined>;

/** Upstash credentials, under the Upstash or Vercel KV variable names. */
function redisCredentials(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  return url && token ? { url, token } : null;
}

let redisWarningEmitted = false;

/**
 * Logs once when production runs without Redis: state, locks, caches and rate limits then
 * stay in memory, per instance (audit M-04). The application keeps running.
 */
export function warnIfRedisMissingInProduction(): void {
  if (redisWarningEmitted || process.env.NODE_ENV !== "production" || redisCredentials()) return;
  redisWarningEmitted = true;
  console.warn(
    "Redis (Upstash) is not configured in production: state, locks, caches and rate limits " +
      "are kept in memory, per instance. Set UPSTASH_REDIS_REST_URL/TOKEN (or KV_REST_API_URL/TOKEN)."
  );
}

/** Limit of one rate limit profile; `window` is the same duration in Upstash notation. */
type RateLimitConfig = { maxRequests: number; windowMs: number; window: Duration };

/** Rate limit profiles (audit M-04): each one has its own limit and its own counters. */
export const RATE_LIMIT_PROFILES = {
  /** "Actualiser" button (POST /api/brvm30/sync). */
  sync: { maxRequests: 10, windowMs: 60_000, window: "1 m" },
  /** Manual dividend resynchronization of one stock. */
  divs: { maxRequests: 10, windowMs: 60_000, window: "1 m" },
  /** Company description generation, on cache miss only. */
  desc: { maxRequests: 10, windowMs: 60_000, window: "1 m" },
  /** Bulletin (BOC) analysis, on cache miss only. */
  boc: { maxRequests: 10, windowMs: 60_000, window: "1 m" },
  /** Operator composition confirmation, against token guessing. */
  confirm: { maxRequests: 5, windowMs: 15 * 60_000, window: "15 m" },
  /** Operator entry of fundamentals, corporate actions and journal (plan phase 3), counted before the token check. */
  admin: { maxRequests: 60, windowMs: 15 * 60_000, window: "15 m" },
  /** AI qualitative proposal (plan phase 6), on top of the admin profile: one Gemini call each. */
  qualitative: { maxRequests: 10, windowMs: 60 * 60_000, window: "1 h" },
  /** Member sign-in: codes entered and Google round trips, against code guessing. */
  signin: { maxRequests: 30, windowMs: 15 * 60_000, window: "15 m" },
  /** Sign-in codes requested by one caller; mobile operators share one IP between many people. */
  signinCode: { maxRequests: 10, windowMs: 15 * 60_000, window: "15 m" },
  /** Sign-in codes sent to one address (key: its hash), whatever the caller. */
  signinAddress: { maxRequests: 6, windowMs: 60 * 60_000, window: "1 h" },
  /** Posts published by one member (key: account id). */
  publish: { maxRequests: 10, windowMs: 60 * 60_000, window: "1 h" },
  /** Comments and edits of one member (key: account id). */
  comment: { maxRequests: 30, windowMs: 15 * 60_000, window: "15 m" },
  /** Votes of one member (key: account id). */
  vote: { maxRequests: 100, windowMs: 15 * 60_000, window: "15 m" },
  /** Messages reported by one member (key: account id). */
  report: { maxRequests: 20, windowMs: 60 * 60_000, window: "1 h" },
  /** Report alerts sent to the operator, all members together. */
  reportAlert: { maxRequests: 10, windowMs: 60 * 60_000, window: "1 h" },
  /** Every community write of one caller, against many accounts; mobile operators share one IP between many people. */
  community: { maxRequests: 200, windowMs: 15 * 60_000, window: "15 m" },
  /** Handle change and account deletion. */
  profile: { maxRequests: 20, windowMs: 15 * 60_000, window: "15 m" },
} as const satisfies Record<string, RateLimitConfig>;

export type RateLimitProfile = keyof typeof RATE_LIMIT_PROFILES;

const upstashLimiters = new Map<RateLimitProfile, Ratelimit | null>();
const memoryRateLimitMap = new Map<string, { count: number; resetAt: number }>();
let memoryRateLimitCleanupTimer: ReturnType<typeof setInterval> | null = null;

function startMemoryRateLimitCleanup(): void {
  if (memoryRateLimitCleanupTimer) return;

  memoryRateLimitCleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, record] of memoryRateLimitMap) {
      if (now >= record.resetAt) memoryRateLimitMap.delete(key);
    }
  }, 60000);
  memoryRateLimitCleanupTimer.unref?.();
}

/** Returns the Upstash limiter of a profile, created on first use; null without Redis. */
function getUpstashLimiter(profile: RateLimitProfile): Ratelimit | null {
  if (upstashLimiters.has(profile)) return upstashLimiters.get(profile) ?? null;
  const credentials = redisCredentials();
  const config = RATE_LIMIT_PROFILES[profile];
  const limiter = credentials
    ? new Ratelimit({
        redis: new Redis(credentials),
        limiter: Ratelimit.slidingWindow(config.maxRequests, config.window),
        prefix: `ratelimit:${profile}`,
        analytics: false,
      })
    : null;
  upstashLimiters.set(profile, limiter);
  return limiter;
}

/** Counts one request in the in-memory fallback window of a profile. */
function checkMemoryRateLimit(key: string, config: RateLimitConfig): boolean {
  const now = Date.now();
  startMemoryRateLimitCleanup();
  const record = memoryRateLimitMap.get(key);
  if (!record || now >= record.resetAt) {
    memoryRateLimitMap.set(key, { count: 1, resetAt: now + config.windowMs });
    return true;
  }
  if (record.count >= config.maxRequests) return false;
  record.count += 1;
  return true;
}

/**
 * Checks the rate limit of a profile for one caller (key "<profile>:<ip>"). Uses Upstash
 * when configured, with the profile's own limit; falls back to memory on error or without Redis.
 */
export async function checkRateLimit(profile: RateLimitProfile, callerIp?: string): Promise<boolean> {
  const key = `${profile}:${callerIp || "127.0.0.1"}`;
  const config = RATE_LIMIT_PROFILES[profile];

  const limiter = getUpstashLimiter(profile);
  if (limiter) {
    try {
      const { success } = await limiter.limit(key);
      return success;
    } catch (e) {
      console.error(`Upstash ratelimit error (${profile}), falling back to memory:`, e);
    }
  }
  return checkMemoryRateLimit(key, config);
}

/** Reads the first string value for a case-insensitive request header. */
function headerValue(headers: HeaderMap | undefined, name: string): string {
  if (!headers) return "";
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(direct)) return direct[0] ?? "";
  return direct ?? "";
}

/** Reduces a Vercel query parameter to one string value. */
export function queryParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

/** Request fields needed to resolve the caller IP on Express or Vercel. */
type IpSource = {
  headers?: HeaderMap;
  socket?: { remoteAddress?: string };
  /** Express `req.ip`, which honors the "trust proxy" setting. */
  ip?: string;
};

/** IP used when the platform gives none, so a rate limit still applies. */
const UNKNOWN_CALLER_IP = "127.0.0.1";

/**
 * Resolves the caller IP. On Vercel, the platform header `x-vercel-forwarded-for` is
 * trusted; on Express, `req.ip` is used so the fail-closed proxy setting applies.
 */
export function getCallerIp(req: IpSource, platform: "vercel" | "express"): string {
  if (platform === "vercel") {
    return headerValue(req.headers, "x-vercel-forwarded-for") || req.socket?.remoteAddress || UNKNOWN_CALLER_IP;
  }
  return req.ip || req.socket?.remoteAddress || UNKNOWN_CALLER_IP;
}

/** Compares a bearer header with a secret in constant time; an empty secret never matches. */
function bearerMatches(authHeader: string, secret: string | undefined): boolean {
  if (!secret) return false;
  // Hashing gives both sides the same length, as timingSafeEqual requires.
  const provided = createHash("sha256").update(authHeader).digest();
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  return timingSafeEqual(provided, expected);
}

/** Checks whether a request carries valid Vercel cron authorization (CRON_SECRET). */
export function isCronAuthorized(req: { method?: string; headers?: HeaderMap }): boolean {
  return bearerMatches(headerValue(req.headers, "authorization"), process.env.CRON_SECRET);
}

/** Checks whether a request carries the operator token (ADMIN_TOKEN), distinct from CRON_SECRET. */
export function isAdminAuthorized(req: { headers?: HeaderMap }): boolean {
  return bearerMatches(headerValue(req.headers, "authorization"), process.env.ADMIN_TOKEN);
}
