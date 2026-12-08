// @vitest-environment node
import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Store = typeof import("../lib/brvm/store");
type Service = typeof import("../lib/brvm/service");

const cotationHtml = fs.readFileSync(path.join(__dirname, "fixtures", "sika-cotation.html"), "utf-8");

/** Minimal in-memory stand-in for the Upstash commands the store uses. */
const fakeRedis = vi.hoisted(() => {
  const data = new Map<string, unknown>();
  return {
    data,
    Redis: class {
      async get(key: string) {
        return data.has(key) ? structuredClone(data.get(key)) : null;
      }
      async set(key: string, value: unknown, opts?: { nx?: boolean; ex?: number }) {
        if (opts?.nx && data.has(key)) return null;
        data.set(key, structuredClone(value));
        return "OK";
      }
      async del(...keys: string[]) {
        return keys.filter((key) => data.delete(key)).length;
      }
      async hset(key: string, fields: Record<string, unknown>) {
        const hash = (data.get(key) as Record<string, unknown> | undefined) ?? {};
        data.set(key, { ...hash, ...structuredClone(fields) });
        return Object.keys(fields).length;
      }
      async hdel(key: string, ...fields: string[]) {
        const hash = { ...((data.get(key) as Record<string, unknown> | undefined) ?? {}) };
        const removed = fields.filter((field) => field in hash).length;
        for (const field of fields) delete hash[field];
        // Redis deletes a hash once its last field is removed.
        if (Object.keys(hash).length === 0) data.delete(key);
        else data.set(key, hash);
        return removed;
      }
      async hgetall(key: string) {
        return data.has(key) ? structuredClone(data.get(key)) : null;
      }
      multi() {
        return this.pipeline();
      }
      pipeline() {
        const calls: (() => Promise<unknown>)[] = [];
        const pipeline = {
          set: (key: string, value: unknown) => (calls.push(() => this.set(key, value)), pipeline),
          hset: (key: string, fields: Record<string, unknown>) => (calls.push(() => this.hset(key, fields)), pipeline),
          hgetall: (key: string) => (calls.push(() => this.hgetall(key)), pipeline),
          exec: async () => {
            const results = [];
            for (const call of calls) results.push(await call());
            return results;
          },
        };
        return pipeline;
      }
      async eval(_script: string, keys: string[], args: string[]) {
        // Mirrors RELEASE_LOCK_SCRIPT: delete only when the token matches.
        if (data.get(keys[0]) === args[0]) {
          data.delete(keys[0]);
          return 1;
        }
        return 0;
      }
    },
  };
});

/** Loads fresh store and service modules so each test starts from the seed, in memory mode. */
async function load(): Promise<{ store: Store; service: Service }> {
  vi.resetModules();
  const store = await import("../lib/brvm/store");
  const service = await import("../lib/brvm/service");
  return { store, service };
}

/** Promise resolved from the outside, to hold the lock for as long as a test needs. */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  // Memory mode: no Redis credentials.
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) {
    vi.stubEnv(name, "");
  }
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("State lock (audit A-02)", () => {
  it("refuses saveState outside the lock", async () => {
    const { store } = await load();
    const state = await store.getState();
    await expect(store.saveState(state)).rejects.toThrow("withStateLock");
  });

  it("is re-entrant inside the same async chain", async () => {
    const { store } = await load();
    const result = await store.withStateLock("quotations", async () => {
      await store.updateCompositionControl({ lastCompositionCheckUrl: "https://www.brvm.org/a.pdf" });
      return store.withStateLock("composition", async () => "nested");
    });
    expect(result).toBe("nested");
    expect((await store.getState()).lastCompositionCheckUrl).toBe("https://www.brvm.org/a.pdf");
  });

  it("reports isSyncing only for a quotation synchronization", async () => {
    const { store } = await load();
    const hold = deferred();

    const composition = store.withStateLock("composition", () => hold.promise);
    expect(await store.isSyncing()).toBe(false);
    hold.resolve();
    await composition;

    const hold2 = deferred();
    const quotations = store.withStateLock("quotations", () => hold2.promise);
    expect(await store.isSyncing()).toBe(true);
    hold2.resolve();
    await quotations;
    expect(await store.isSyncing()).toBe(false);
  });

  it("makes a second quotation sync wait 5 s, then answer 409", async () => {
    vi.useFakeTimers();
    const { store, service } = await load();
    const hold = deferred();
    const first = store.withStateLock("quotations", () => hold.promise);

    const second = service.syncQuotations();
    await vi.advanceTimersByTimeAsync(5100);
    const result = await second;

    expect(result.status).toBe(409);
    hold.resolve();
    await first;
  });

  it("waits for a briefly held stock lock, then writes", async () => {
    const { store, service } = await load();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(cotationHtml, { status: 200 })));
    const hold = deferred();
    const holder = store.withStockLock("SNTS", () => hold.promise);
    setTimeout(hold.resolve, 300);

    const result = await service.syncDividendsForSymbol("SNTS");

    await holder;
    expect(result.status).toBe(200);
  });

  it("keeps both updates when two stocks are synchronized at the same time", async () => {
    const { store, service } = await load();
    // Both scrapes finish before either write: the old read-modify-write lost one of them.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 50));
        return new Response(cotationHtml, { status: 200 });
      })
    );

    const [snts, orac] = await Promise.all([
      service.syncDividendsForSymbol("SNTS"),
      service.syncDividendsForSymbol("ORAC"),
    ]);

    expect(snts.status).toBe(200);
    expect(orac.status).toBe(200);
    const state = await store.getState();
    for (const symbol of ["SNTS", "ORAC"]) {
      const stock = state.stocks.find((s) => s.symbol === symbol);
      expect(stock?.dividends.length).toBe(5);
      expect(stock?.lastUpdated).not.toBe("");
    }
  });

  it("keeps a pending stock pending after a dividend sync (no quotation yet)", async () => {
    const { store, service } = await load();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(cotationHtml, { status: 200 })));
    const before = (await store.getState()).stocks.find((s) => s.symbol === "BICB");
    expect(before?.source).toBe("pending");

    const result = await service.syncDividendsForSymbol("BICB");

    expect(result.status).toBe(200);
    const bicb = (await store.getState()).stocks.find((s) => s.symbol === "BICB");
    expect(bicb?.source).toBe("pending");
    expect(bicb?.currentPrice).toBeNull();
    expect(bicb?.dividends.length).toBe(5);
  });

  it("lets a dividend batch and a single-stock sync both land", async () => {
    const { store, service } = await load();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await new Promise((r) => setTimeout(r, 50));
        return new Response(cotationHtml, { status: 200 });
      })
    );
    const state = await store.getState();
    const [first, second] = service.selectDividendBatch(state.stocks, 0, 2).map((item) => item.stock);
    const outsider = state.stocks.find((s) => s.symbol !== first.symbol && s.symbol !== second.symbol)!;

    const [batch, single] = await Promise.all([
      service.syncDividendsBatch(2),
      service.syncDividendsForSymbol(outsider.symbol),
    ]);

    expect(batch.updated).toEqual([first.symbol, second.symbol]);
    expect(single.status).toBe(200);
    const final = await store.getState();
    for (const symbol of [first.symbol, second.symbol, outsider.symbol]) {
      expect(final.stocks.find((s) => s.symbol === symbol)?.dividends.length).toBe(5);
    }
  });
});

describe("State lock on Redis (audit A-02)", () => {


  beforeEach(() => {
    vi.doMock("@upstash/redis", () => ({ Redis: fakeRedis.Redis }));
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake");
    fakeRedis.data.clear();
  });

  afterEach(() => {
    vi.doUnmock("@upstash/redis");
  });

  it("takes the lock with SET NX and a token, then releases it", async () => {
    const { store } = await load();
    let seen: unknown;
    await store.withStateLock("quotations", async () => {
      seen = fakeRedis.data.get("brvm:syncing");
    });
    expect(String(seen)).toMatch(/^quotations:[0-9a-f-]{36}$/);
    expect(fakeRedis.data.has("brvm:syncing")).toBe(false);
  });

  it("never releases a lock that now belongs to another holder", async () => {
    const { store } = await load();
    await store.withStateLock("composition", async () => {
      // Our lock expired and another instance took it meanwhile.
      fakeRedis.data.set("brvm:syncing", "quotations:other-instance");
    });
    expect(fakeRedis.data.get("brvm:syncing")).toBe("quotations:other-instance");
    expect(await store.isSyncing()).toBe(true);
  });

  it("treats the legacy '1' lock value as a running synchronization", async () => {
    const { store } = await load();
    fakeRedis.data.set("brvm:syncing", "1");
    expect(await store.isSyncing()).toBe(true);
  });

  it("serves a repaired state without writing when the lock is busy", async () => {
    const { store } = await load();
    fakeRedis.data.set("brvm:syncing", "quotations:other-instance");
    const state = await store.getState();
    expect(state.stocks).toHaveLength(30);
    expect(fakeRedis.data.has("brvm:state")).toBe(false);
  });
});

const DIVIDENDS = [
  { year: 2025, amount: 1200, paid: true },
  { year: 2024, amount: 1100, paid: true },
];

/** Builds a valid candidate: the repository composition with its first stock replaced. */
async function candidateReplacingFirstStock() {
  const { BRVM_30_COMPOSITION } = await import("../lib/brvm/constants");
  const [removed, ...kept] = BRVM_30_COMPOSITION.stocks;
  const entrant = { symbol: "NEWX", name: "Nouvelle Entreprise", country: "ci", sector: removed.sector };
  return {
    removed: removed.symbol,
    kept: kept[0].symbol,
    candidate: {
      id: "candidate-1",
      url: "https://www.brvm.org/avis-999.pdf",
      avis: "999-2026",
      date: "2027-01-01",
      archivedPdfUrl: "https://www.brvm.org/avis-999.pdf",
      stocks: [...kept, entrant],
    },
  };
}

describe("Per-stock records (Sprint 3)", () => {
  it("refuses saveStockDividends outside the stock lock", async () => {
    const { store } = await load();
    await store.getState();
    await expect(store.saveStockDividends("SNTS", DIVIDENDS, "2026-12-01T00:00:00.000Z")).rejects.toThrow("withStockLock");
  });

  it("never lets a quotation write and a dividend write of the same stock overwrite each other", async () => {
    const { store } = await load();
    // The quotation sync reads the state before the dividend write lands...
    const before = await store.getState();
    await store.withStockLock("SNTS", () => store.saveStockDividends("SNTS", DIVIDENDS, "2026-12-01T10:00:00.000Z"));
    // ...then saves its (stale) view of the stocks with a new price.
    await store.withStateLock("quotations", () =>
      store.saveState({
        ...before,
        stocks: before.stocks.map((s) => (s.symbol === "SNTS" ? { ...s, currentPrice: 12345, dividends: [] } : s)),
      })
    );

    const snts = (await store.getState()).stocks.find((s) => s.symbol === "SNTS");
    expect(snts?.currentPrice).toBe(12345);
    expect(snts?.dividends).toEqual(DIVIDENDS);
    expect((snts?.lastUpdated ?? "") >= "2026-12-01T10:00:00.000Z").toBe(true);
  });

  it("lets dividend writes run while a quotation sync or another stock holds its lock", async () => {
    const { store } = await load();
    await store.getState();
    const holdQuotations = deferred();
    const holdOther = deferred();
    const quotations = store.withStateLock("quotations", () => holdQuotations.promise);
    const other = store.withStockLock("ORAC", () => holdOther.promise);

    await store.withStockLock("SNTS", () => store.saveStockDividends("SNTS", DIVIDENDS, "2026-12-01T00:00:00.000Z"));

    holdQuotations.resolve();
    holdOther.resolve();
    await Promise.all([quotations, other]);
    expect((await store.getState()).stocks.find((s) => s.symbol === "SNTS")?.dividends).toEqual(DIVIDENDS);
  });

  it("answers 409 when the same stock stays locked", async () => {
    vi.useFakeTimers();
    const { store, service } = await load();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(cotationHtml, { status: 200 })));
    await store.getState();
    const hold = deferred();
    const holder = store.withStockLock("SNTS", () => hold.promise);

    const pending = service.syncDividendsForSymbol("SNTS");
    await vi.advanceTimersByTimeAsync(5100);
    expect((await pending).status).toBe(409);
    hold.resolve();
    await holder;
  });
});

describe("Per-stock records on Redis (Sprint 3)", () => {
  beforeEach(() => {
    vi.doMock("@upstash/redis", () => ({ Redis: fakeRedis.Redis }));
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake");
    fakeRedis.data.clear();
  });

  afterEach(() => {
    vi.doUnmock("@upstash/redis");
  });

  it("migrates the legacy brvm:state document, then deletes it", async () => {
    const { store } = await load();
    const legacy = store.buildSeedState(null);
    legacy.lastSync = "2026-11-30T01:00:00.000Z";
    legacy.lastCompositionCheckUrl = "https://www.brvm.org/a.pdf";
    legacy.stocks[0] = { ...legacy.stocks[0], currentPrice: 2500, high: 2600, low: 2400, variation: 1.5, source: "scraped", lastUpdated: "2026-11-30T01:00:00.000Z", dividends: DIVIDENDS };
    fakeRedis.data.set("brvm:state", structuredClone(legacy));

    const state = await store.getState();

    expect(fakeRedis.data.has("brvm:state")).toBe(false);
    expect(fakeRedis.data.has("brvm:meta")).toBe(true);
    expect([...fakeRedis.data.keys()].filter((k) => k.startsWith("brvm:stock:"))).toHaveLength(30);
    expect(state.lastSync).toBe(legacy.lastSync);
    expect(state.lastCompositionCheckUrl).toBe(legacy.lastCompositionCheckUrl);
    expect(state.stocks.map((s) => s.symbol)).toEqual(legacy.stocks.map((s) => s.symbol));
    expect(state.stocks[0]).toMatchObject({
      currentPrice: 2500,
      high: 2600,
      low: 2400,
      variation: 1.5,
      source: "scraped",
      lastUpdated: "2026-11-30T01:00:00.000Z",
      dividends: DIVIDENDS,
    });
    expect(state.stocks[1]).toMatchObject({ currentPrice: null, source: "pending", dividends: [] });

    // Second access: nothing left to migrate, same state, no rewrite of the metadata.
    const meta = fakeRedis.data.get("brvm:meta");
    expect(await store.getState()).toEqual(state);
    expect(fakeRedis.data.get("brvm:meta")).toBe(meta);
  });

  it("restarts an interrupted migration: no partial state, legacy document kept until done", async () => {
    const { store } = await load();
    const legacy = store.buildSeedState(null);
    legacy.stocks[0] = { ...legacy.stocks[0], currentPrice: 2500, source: "scraped", dividends: DIVIDENDS };
    fakeRedis.data.set("brvm:state", structuredClone(legacy));

    // The function is cut after the stock records, before brvm:meta (the commit marker).
    const originalSet = fakeRedis.Redis.prototype.set;
    const set = vi.spyOn(fakeRedis.Redis.prototype, "set").mockImplementation(async function (
      this: InstanceType<typeof fakeRedis.Redis>,
      key: string,
      value: unknown,
      opts?: { nx?: boolean; ex?: number }
    ) {
      if (key === "brvm:meta") throw new Error(`interrupted before ${key}`);
      return originalSet.call(this, key, value, opts);
    });
    await expect(store.getState()).rejects.toThrow("interrupted before brvm:meta");
    set.mockRestore();
    expect(fakeRedis.data.has("brvm:meta")).toBe(false);
    expect(fakeRedis.data.has("brvm:state")).toBe(true);

    const state = await store.getState();
    expect(state.stocks[0]).toMatchObject({ currentPrice: 2500, dividends: DIVIDENDS });
    expect(fakeRedis.data.has("brvm:state")).toBe(false);
  });

  it("serves the legacy data to a reader while another instance migrates", async () => {
    const { store } = await load();
    const legacy = store.buildSeedState(null);
    legacy.stocks[0] = { ...legacy.stocks[0], currentPrice: 2500, source: "scraped" };
    fakeRedis.data.set("brvm:state", structuredClone(legacy));
    fakeRedis.data.set("brvm:syncing", "maintenance:other-instance");

    const state = await store.getState();

    expect(state.stocks[0].currentPrice).toBe(2500);
    expect(fakeRedis.data.has("brvm:meta")).toBe(false);
  });

  it("never recreates the record of a stock removed while its dividends were being saved", async () => {
    const { store } = await load();
    const { confirmCompositionUpdate } = await import("../lib/brvm/composition-watch");
    await store.getState();
    const { removed, candidate } = await candidateReplacingFirstStock();
    await store.updateCompositionControl({ pendingComposition: candidate });

    // A dividend sync of the leaving stock holds its lock while the composition is confirmed.
    const hold = deferred();
    const write = store.withStockLock(removed, async () => {
      await hold.promise;
      return store.saveStockDividends(removed, DIVIDENDS, "2026-12-01T00:00:00.000Z");
    });
    const confirmation = confirmCompositionUpdate(candidate.id);
    await new Promise((r) => setTimeout(r, 50));
    hold.resolve();

    expect(await write).toBe(false);
    expect((await confirmation).status).toBe(200);
    expect(fakeRedis.data.has(store.stockKey(removed))).toBe(false);
  });

  it("seeds the per-stock model when nothing is stored", async () => {
    const { store } = await load();
    const state = await store.getState();
    expect(state.stocks).toHaveLength(30);
    expect(fakeRedis.data.has("brvm:meta")).toBe(true);
    expect(fakeRedis.data.has(store.stockKey(state.stocks[0].symbol))).toBe(true);
  });

  it("ignores a stock record that is not in the composition", async () => {
    const { store } = await load();
    await store.getState();
    fakeRedis.data.set("brvm:stock:ZZZZ", { quote: { currentPrice: 1, source: "scraped" } });
    expect((await store.getState()).stocks.some((s) => s.symbol === "ZZZZ")).toBe(false);
  });

  it("confirms a composition: leavers deleted, entrants pending, kept dividends intact", async () => {
    const { store } = await load();
    const { confirmCompositionUpdate } = await import("../lib/brvm/composition-watch");
    await store.getState();
    const { removed, kept, candidate } = await candidateReplacingFirstStock();
    await store.withStockLock(kept, () => store.saveStockDividends(kept, DIVIDENDS, "2026-12-01T00:00:00.000Z"));
    await store.updateCompositionControl({ pendingComposition: candidate });

    const result = await confirmCompositionUpdate(candidate.id);

    expect(result.status).toBe(200);
    const state = await store.getState();
    expect(state.compositionVersion).toBe("999-2026");
    expect(state.stocks.some((s) => s.symbol === removed)).toBe(false);
    expect(fakeRedis.data.has(store.stockKey(removed))).toBe(false);
    expect(state.stocks.find((s) => s.symbol === "NEWX")).toMatchObject({
      currentPrice: null,
      dividends: [],
      source: "pending",
    });
    expect(state.stocks.find((s) => s.symbol === kept)?.dividends).toEqual(DIVIDENDS);
  });
});
