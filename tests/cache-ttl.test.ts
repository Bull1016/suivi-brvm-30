// @vitest-environment node
import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parsePurgeArgs, purgeCache, type PurgeRedis } from "../scripts/purge-cache";

type Store = typeof import("../lib/brvm/store");
type Bulletins = typeof import("../lib/brvm/bulletins");

const DAY = 24 * 60 * 60;

/** In-memory stand-in for the Upstash commands used by the caches; records `set` options. */
const fakeRedis = vi.hoisted(() => {
  const data = new Map<string, unknown>();
  const sets: { key: string; opts?: { ex?: number } }[] = [];
  return {
    data,
    sets,
    Redis: class {
      async get(key: string) {
        return data.has(key) ? structuredClone(data.get(key)) : null;
      }
      async set(key: string, value: unknown, opts?: { ex?: number }) {
        sets.push({ key, opts });
        data.set(key, structuredClone(value));
        return "OK";
      }
    },
  };
});

vi.mock("@upstash/redis", () => ({ Redis: fakeRedis.Redis }));

/** Loads fresh store and bulletins modules (empty in-memory caches). */
async function load(): Promise<{ store: Store; bulletins: Bulletins }> {
  vi.resetModules();
  const store = await import("../lib/brvm/store");
  const bulletins = await import("../lib/brvm/bulletins");
  return { store, bulletins };
}

/** Enables or disables Redis for the next load(). */
function useRedis(enabled: boolean) {
  vi.stubEnv("UPSTASH_REDIS_REST_URL", enabled ? "https://example.upstash.io" : "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", enabled ? "token" : "");
  vi.stubEnv("KV_REST_API_URL", "");
  vi.stubEnv("KV_REST_API_TOKEN", "");
}

const ANALYSIS = { analysis: "# BOC", sources: [{ title: "BRVM", uri: "https://www.brvm.org" }] };
const DESCRIPTION = {
  description: "Sonatel est l'opérateur historique de télécommunications du Sénégal.",
  sources: [{ title: "Sonatel", uri: "https://www.sonatel.sn" }],
  generatedAt: "2026-11-30T00:00:00.000Z",
};

beforeEach(() => {
  fakeRedis.data.clear();
  fakeRedis.sets.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("AI cache TTL in Redis (audit M-05)", () => {
  it("stores one v2 key per sourced description, expiring after 30 days", async () => {
    useRedis(true);
    const { store } = await load();
    await store.saveDescription("SNTS.sn", DESCRIPTION);
    expect(fakeRedis.sets).toContainEqual({ key: "brvm:description:v2:SNTS.sn", opts: { ex: 30 * DAY } });
    expect(await store.getDescription("SNTS.sn")).toEqual(DESCRIPTION);
  });

  it("ignores an unsourced description cached before Sprint 3 (audit M-06)", async () => {
    useRedis(true);
    const { store } = await load();
    fakeRedis.data.set("brvm:description:BOAB.bj", "Ancienne description sans source");
    expect(await store.getDescription("BOAB.bj")).toBeNull();
  });

  it("refuses to cache a description without source (audit M-06)", async () => {
    useRedis(true);
    const { store } = await load();
    await expect(store.saveDescription("SNTS.sn", { ...DESCRIPTION, sources: [] })).rejects.toThrow(/sans source/);
  });

  it("stores bulletin analyses for 30 days", async () => {
    useRedis(true);
    const { store } = await load();
    await store.saveBulletinAnalysis("20261127", ANALYSIS);
    expect(fakeRedis.sets).toContainEqual({ key: "brvm:bulletin:20261127", opts: { ex: 30 * DAY } });
    expect(await store.getBulletinAnalysis("20261127")).toEqual(ANALYSIS);
  });
});

describe("AI cache TTL in memory (audit M-05)", () => {
  it("expires descriptions and analyses after 30 days without Redis", async () => {
    useRedis(false);
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T00:00:00Z"));
    const { store } = await load();
    await store.saveDescription("SNTS.sn", DESCRIPTION);
    await store.saveBulletinAnalysis("20261127", ANALYSIS);

    vi.setSystemTime(new Date("2026-12-29T23:59:00Z"));
    expect(await store.getDescription("SNTS.sn")).toEqual(DESCRIPTION);
    expect(await store.getBulletinAnalysis("20261127")).toEqual(ANALYSIS);

    vi.setSystemTime(new Date("2026-12-30T00:00:01Z"));
    expect(await store.getDescription("SNTS.sn")).toBeNull();
    expect(await store.getBulletinAnalysis("20261127")).toBeNull();
  });
});

describe("Bulletin list shared through Redis (audit M-05)", () => {
  const LIST = [{ dateCode: "20261127", dateStr: "27/11/2026", url: "https://www.brvm.org/boc_20261127.pdf" }];

  it("serves a fresh Redis copy without scraping", async () => {
    useRedis(true);
    fakeRedis.data.set("brvm:bulletins", { data: LIST, fetchedAt: Date.now() - 10 * 60 * 1000 });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { bulletins } = await load();
    expect(await bulletins.scrapeOfficialBulletins()).toEqual(LIST);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("scrapes again when the Redis copy is older than one hour, then caches it for one hour", async () => {
    useRedis(true);
    fakeRedis.data.set("brvm:bulletins", { data: LIST, fetchedAt: Date.now() - 61 * 60 * 1000 });
    const html = fs.readFileSync(path.join(__dirname, "fixtures", "brvm-bulletins.html"), "utf-8");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(html, { status: 200 })));
    const { bulletins } = await load();

    const list = await bulletins.scrapeOfficialBulletins();
    expect(list.length).toBeGreaterThan(0);
    expect(list).not.toEqual(LIST);
    expect(fakeRedis.sets).toContainEqual({ key: "brvm:bulletins", opts: { ex: 60 * 60 } });
  });
});

describe("cache:purge script (audit M-05)", () => {
  /** Fake Redis for the purge: SCAN in two pages, DEL counting existing keys. */
  function purgeRedis(keys: string[]) {
    const existing = new Set(keys);
    const deleted: string[] = [];
    const redis: PurgeRedis = {
      async del(...toDelete: string[]) {
        let count = 0;
        for (const key of toDelete) {
          if (existing.delete(key)) {
            deleted.push(key);
            count++;
          }
        }
        return count;
      },
      async scan(cursor, { match }) {
        const prefix = match.replace(/\*$/, "");
        const matching = [...existing].filter((key) => key.startsWith(prefix));
        const half = Math.ceil(matching.length / 2);
        return String(cursor) === "0" ? ["7", matching.slice(0, half)] : ["0", matching.slice(half)];
      },
    };
    return { redis, deleted, existing };
  }

  it("parses the options and rejects invalid ones", () => {
    expect(parsePurgeArgs(["--description", "SNTS.sn", "--bulletin", "20261127", "--legacy"])).toMatchObject({
      descriptions: ["SNTS.sn"],
      bulletins: ["20261127"],
      legacy: true,
    });
    expect(() => parsePurgeArgs([])).toThrow(/Aucune option/);
    expect(() => parsePurgeArgs(["--description", "brvm:state"])).toThrow(/invalide/);
    expect(() => parsePurgeArgs(["--bulletin", "2026-11-27"])).toThrow(/invalide/);
    expect(() => parsePurgeArgs(["--all"])).toThrow(/inconnue/);
  });

  it("deletes only the selected cache keys", async () => {
    const { redis, deleted, existing } = purgeRedis([
      "brvm:state",
      "brvm:bulletins",
      "brvm:descriptions",
      "brvm:description:v2:SNTS.sn",
      "brvm:description:v2:BOAB.bj",
      "brvm:bulletin:20261127",
      "brvm:bulletin:20261126",
    ]);

    expect(await purgeCache(redis, parsePurgeArgs(["--description", "SNTS.sn", "--bulletin", "20261127"]))).toEqual([
      "brvm:description:v2:SNTS.sn",
      "brvm:bulletin:20261127",
    ]);

    await purgeCache(redis, parsePurgeArgs(["--descriptions", "--bulletins", "--legacy"]));
    expect(deleted).toEqual(
      expect.arrayContaining(["brvm:description:v2:BOAB.bj", "brvm:bulletin:20261126", "brvm:descriptions"])
    );
    // The bulletin analysis pattern must not catch the bulletin list, nor touch the state.
    expect([...existing].sort()).toEqual(["brvm:bulletins", "brvm:state"]);

    expect(await purgeCache(redis, parsePurgeArgs(["--bulletin-list"]))).toEqual(["brvm:bulletins"]);
  });

  it("deletes only the unsourced descriptions cached before Sprint 3 with --legacy-descriptions", async () => {
    const { redis, existing } = purgeRedis([
      "brvm:description:SNTS.sn",
      "brvm:description:BOAB.bj",
      "brvm:description:v2:SNTS.sn",
      "brvm:descriptions",
    ]);
    expect((await purgeCache(redis, parsePurgeArgs(["--legacy-descriptions"]))).sort()).toEqual([
      "brvm:description:BOAB.bj",
      "brvm:description:SNTS.sn",
    ]);
    expect([...existing].sort()).toEqual(["brvm:description:v2:SNTS.sn", "brvm:descriptions"]);
  });
});
