// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Http = typeof import("../lib/brvm/http");

/** Records every Upstash limiter created and every key it limits. */
const upstash = vi.hoisted(() => {
  const created: { limiter: unknown; prefix?: string; analytics?: boolean }[] = [];
  const limited: { prefix?: string; key: string }[] = [];
  class Ratelimit {
    private prefix?: string;
    constructor(config: { limiter: unknown; prefix?: string; analytics?: boolean }) {
      this.prefix = config.prefix;
      created.push({ limiter: config.limiter, prefix: config.prefix, analytics: config.analytics });
    }
    static slidingWindow(maxRequests: number, window: string) {
      return { maxRequests, window };
    }
    async limit(key: string) {
      limited.push({ prefix: this.prefix, key });
      return { success: true };
    }
  }
  return { created, limited, Ratelimit };
});

vi.mock("@upstash/ratelimit", () => ({ Ratelimit: upstash.Ratelimit }));

/** Loads a fresh http module (empty counters, no cached limiter, warning not yet emitted). */
async function loadHttp(): Promise<Http> {
  vi.resetModules();
  return import("../lib/brvm/http");
}

beforeEach(() => {
  upstash.created.length = 0;
  upstash.limited.length = 0;
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) {
    vi.stubEnv(name, "");
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Rate limit profiles (audit M-04)", () => {
  it("declares the Sprint 2 limits", async () => {
    const { RATE_LIMIT_PROFILES } = await loadHttp();
    for (const profile of ["sync", "divs", "desc", "boc"] as const) {
      expect(RATE_LIMIT_PROFILES[profile]).toMatchObject({ maxRequests: 10, windowMs: 60_000, window: "1 m" });
    }
    expect(RATE_LIMIT_PROFILES.confirm).toMatchObject({ maxRequests: 5, windowMs: 15 * 60_000, window: "15 m" });
  });

  it.each(["sync", "divs", "desc", "boc", "confirm"] as const)(
    "%s blocks at its limit and reopens after its window (memory fallback)",
    async (profile) => {
      vi.useFakeTimers();
      const { checkRateLimit, RATE_LIMIT_PROFILES } = await loadHttp();
      const { maxRequests, windowMs } = RATE_LIMIT_PROFILES[profile];
      for (let i = 0; i < maxRequests; i++) {
        expect(await checkRateLimit(profile, "198.51.100.1")).toBe(true);
      }
      expect(await checkRateLimit(profile, "198.51.100.1")).toBe(false);
      expect(await checkRateLimit(profile, "198.51.100.2")).toBe(true);

      vi.advanceTimersByTime(windowMs);
      expect(await checkRateLimit(profile, "198.51.100.1")).toBe(true);
    }
  );

  it("never shares counters between profiles", async () => {
    const { checkRateLimit } = await loadHttp();
    for (let i = 0; i < 10; i++) await checkRateLimit("desc", "198.51.100.9");
    expect(await checkRateLimit("desc", "198.51.100.9")).toBe(false);
    expect(await checkRateLimit("boc", "198.51.100.9")).toBe(true);
    expect(await checkRateLimit("sync", "198.51.100.9")).toBe(true);
  });

  it("creates one Upstash limiter per profile with its own limit, prefix and no analytics", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
    const { checkRateLimit } = await loadHttp();

    expect(await checkRateLimit("confirm", "203.0.113.4")).toBe(true);
    expect(await checkRateLimit("boc", "203.0.113.4")).toBe(true);
    expect(await checkRateLimit("boc", "203.0.113.5")).toBe(true);

    expect(upstash.created).toEqual([
      { limiter: { maxRequests: 5, window: "15 m" }, prefix: "ratelimit:confirm", analytics: false },
      { limiter: { maxRequests: 10, window: "1 m" }, prefix: "ratelimit:boc", analytics: false },
    ]);
    expect(upstash.limited).toEqual([
      { prefix: "ratelimit:confirm", key: "confirm:203.0.113.4" },
      { prefix: "ratelimit:boc", key: "boc:203.0.113.4" },
      { prefix: "ratelimit:boc", key: "boc:203.0.113.5" },
    ]);
  });
});

describe("Missing Redis in production (audit M-04)", () => {
  it("warns once in production without Redis", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { warnIfRedisMissingInProduction } = await loadHttp();
    warnIfRedisMissingInProduction();
    warnIfRedisMissingInProduction();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/Redis \(Upstash\) is not configured in production/);
  });

  it("stays silent with Redis or outside production", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    vi.stubEnv("NODE_ENV", "development");
    (await loadHttp()).warnIfRedisMissingInProduction();

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("KV_REST_API_URL", "https://example.upstash.io");
    vi.stubEnv("KV_REST_API_TOKEN", "token");
    (await loadHttp()).warnIfRedisMissingInProduction();

    expect(warn).not.toHaveBeenCalled();
  });
});
