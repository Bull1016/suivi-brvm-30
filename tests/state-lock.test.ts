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
      async del(key: string) {
        return data.delete(key) ? 1 : 0;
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
      return store.withStateLock("dividends", async () => "nested");
    });
    expect(result).toBe("nested");
    expect((await store.getState()).lastCompositionCheckUrl).toBe("https://www.brvm.org/a.pdf");
  });

  it("reports isSyncing only for a quotation synchronization", async () => {
    const { store } = await load();
    const hold = deferred();

    const dividends = store.withStateLock("dividends", () => hold.promise);
    expect(await store.isSyncing()).toBe(false);
    hold.resolve();
    await dividends;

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

  it("waits for a briefly held lock, then writes", async () => {
    const { store, service } = await load();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(cotationHtml, { status: 200 })));
    const hold = deferred();
    const holder = store.withStateLock("quotations", () => hold.promise);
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
    const [first, second] = state.stocks;
    const outsider = state.stocks[10];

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
    await store.withStateLock("dividends", async () => {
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
