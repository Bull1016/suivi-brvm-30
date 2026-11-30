import { createHash, timingSafeEqual } from "node:crypto";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

type HeaderMap = Record<string, string | string[] | undefined>;

let ratelimitInstance: Ratelimit | null | undefined = undefined;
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

function getRateLimiter(): Ratelimit | null {
  if (ratelimitInstance !== undefined) return ratelimitInstance;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (url && token) {
    const redis = new Redis({ url, token });
    ratelimitInstance = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(10, "1 m"),
      analytics: true,
    });
    return ratelimitInstance;
  }
  ratelimitInstance = null;
  return null;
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

/** Attempts allowed on the operator confirmation route per caller and window. */
export const CONFIRM_RATE_LIMIT = { maxRequests: 5, windowMs: 15 * 60 * 1000 } as const;

let confirmLimiterInstance: Ratelimit | null | undefined = undefined;

/** Dedicated Upstash limiter: the shared one is fixed at 10 / min (audit M-04). */
function getConfirmRateLimiter(): Ratelimit | null {
  if (confirmLimiterInstance !== undefined) return confirmLimiterInstance;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  confirmLimiterInstance =
    url && token
      ? new Ratelimit({
          redis: new Redis({ url, token }),
          limiter: Ratelimit.slidingWindow(CONFIRM_RATE_LIMIT.maxRequests, "15 m"),
          prefix: "ratelimit:confirm",
        })
      : null;
  return confirmLimiterInstance;
}

/** Limits operator confirmation attempts (5 per 15 min per caller) against token guessing. */
export async function checkConfirmRateLimit(callerIp?: string): Promise<boolean> {
  const key = `confirm:${callerIp || "127.0.0.1"}`;
  const limiter = getConfirmRateLimiter();
  if (limiter) {
    try {
      const { success } = await limiter.limit(key);
      return success;
    } catch (e) {
      console.error("Upstash confirm ratelimit error, falling back to memory:", e);
    }
  }
  return checkRateLimit(key, CONFIRM_RATE_LIMIT.maxRequests, CONFIRM_RATE_LIMIT.windowMs);
}

/** Checks rate limits for sensitive endpoints (10 requests / minute per caller key). */
export async function checkRateLimit(callerKey?: string, maxRequests = 10, windowMs = 60000): Promise<boolean> {
  const limiterKey = callerKey || "127.0.0.1";

  const limiter = getRateLimiter();
  if (limiter) {
    try {
      const { success } = await limiter.limit(limiterKey);
      return success;
    } catch (e) {
      console.error("Upstash ratelimit error, falling back to memory:", e);
    }
  }

  const now = Date.now();
  startMemoryRateLimitCleanup();
  const record = memoryRateLimitMap.get(limiterKey);
  if (!record || now >= record.resetAt) {
    memoryRateLimitMap.set(limiterKey, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (record.count >= maxRequests) {
    return false;
  }

  record.count += 1;
  return true;
}
