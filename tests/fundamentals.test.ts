// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  adjustDividendEvent,
  adjustFinancialPeriod,
  periodEndDate,
  shareBaseFactor,
  toNetDividend,
} from "../lib/brvm/fundamentals/adjust";
import type {
  AuditEntry,
  CorporateAction,
  FinancialPeriod,
  FundamentalsResponse,
  MarketProfile,
  QualitativeProfile,
  SectorPeersResponse,
} from "../lib/brvm/types";

type Store = typeof import("../lib/brvm/store");
type Service = typeof import("../lib/brvm/service");

/** Minimal in-memory stand-in for the Upstash commands the store uses, lists included. */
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
      async lpush(key: string, ...values: unknown[]) {
        const list = (data.get(key) as unknown[] | undefined) ?? [];
        // Redis LPUSH inserts each value at the head in turn: the last argument ends up first.
        const next = [...[...values].reverse().map((v) => structuredClone(v)), ...list];
        data.set(key, next);
        return next.length;
      }
      async ltrim(key: string, start: number, stop: number) {
        const list = (data.get(key) as unknown[] | undefined) ?? [];
        data.set(key, list.slice(start, stop + 1));
        return "OK";
      }
      async lrange(key: string, start: number, stop: number) {
        const list = (data.get(key) as unknown[] | undefined) ?? [];
        return structuredClone(list.slice(start, stop + 1));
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
          lpush: (key: string, ...values: unknown[]) => (calls.push(() => this.lpush(key, ...values)), pipeline),
          ltrim: (key: string, start: number, stop: number) => (calls.push(() => this.ltrim(key, start, stop)), pipeline),
          exec: async () => {
            const results = [];
            for (const call of calls) results.push(await call());
            return results;
          },
        };
        return pipeline;
      }
      async eval(_script: string, keys: string[], args: string[]) {
        if (data.get(keys[0]) === args[0]) {
          data.delete(keys[0]);
          return 1;
        }
        return 0;
      }
    },
  };
});

vi.mock("@upstash/redis", () => ({ Redis: fakeRedis.Redis }));

const REDIS_ENV = ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"];

/** Loads fresh store and service modules (memory mode unless Redis variables are stubbed). */
async function load(): Promise<{ store: Store; service: Service }> {
  vi.resetModules();
  const store = await import("../lib/brvm/store");
  const service = await import("../lib/brvm/service");
  return { store, service };
}

/** SNTS 10-for-1 split, first session on the new base (phase 0, §10.4). */
const SNTS_SPLIT: CorporateAction = { symbol: "SNTS", date: "2026-10-26", factor: 10, label: "Fractionnement 10 pour 1" };

/** Builds a period with every amount null except the given ones. */
function period(overrides: Partial<FinancialPeriod> & Pick<FinancialPeriod, "year">): FinancialPeriod {
  return {
    period: "FY",
    scope: "consolidated",
    income: {
      revenue: null,
      costOfSales: null,
      operatingIncome: null,
      financialResult: null,
      preTaxIncome: null,
      netIncome: null,
      netIncomeGroupShare: null,
      ebitda: null,
      depreciation: null,
    },
    perShare: { eps: null, dps: null },
    fieldSources: {},
    updatedAt: "2026-12-03T00:00:00.000Z",
    ...overrides,
  };
}

/** SNTS company page figures captured in tests/fixtures/sika-societe-SNTS.html. */
const SNTS_MARKET: MarketProfile = {
  sharesOutstanding: 1_000_000_000,
  floatPct: 22.47,
  shareholders: [
    { name: "FRANCE TELECOM", pct: 42.3 },
    { name: "ETAT DU SENEGAL", pct: 27.7 },
  ],
  executives: "Directeur Général : Brelotte BA",
  high52w: 4710,
  low52w: 2440,
  avgVolume: null,
  avgVolumeSessions: 0,
  beta1y: 1.38,
  fetchedAt: "2026-12-03T00:00:00.000Z",
};

beforeEach(() => {
  for (const name of REDIS_ENV) vi.stubEnv(name, "");
});

afterEach(() => {
  vi.unstubAllEnvs();
  fakeRedis.data.clear();
});

describe("Share-base and tax adjustments (D12, D20)", () => {
  it("closes each period on its last day", () => {
    expect(periodEndDate(2025, "FY")).toBe("2025-12-31");
    expect(periodEndDate(2026, "H1")).toBe("2026-06-30");
    expect(periodEndDate(2026, "Q1")).toBe("2026-03-31");
    expect(periodEndDate(2026, "9M")).toBe("2026-09-30");
  });

  it("divides SNTS amounts dated before the split by 10, not those after", () => {
    expect(shareBaseFactor("SNTS", "2026-05-22", [SNTS_SPLIT])).toBe(10);
    expect(shareBaseFactor("SNTS", "2026-10-26", [SNTS_SPLIT])).toBe(1);
    expect(shareBaseFactor("BOAB", "2026-05-22", [SNTS_SPLIT])).toBe(1);
  });

  it("multiplies successive actions and ignores invalid ones", () => {
    const actions: CorporateAction[] = [
      { symbol: "XXXX", date: "2024-01-01", factor: 2, label: "Attribution 1 pour 1" },
      { symbol: "XXXX", date: "2025-01-01", factor: 5, label: "Fractionnement" },
      { symbol: "XXXX", date: "2025-06-01", factor: 0, label: "Invalide" },
      { symbol: "XXXX", date: "01/07/2025", factor: 3, label: "Date invalide" },
    ];
    expect(shareBaseFactor("XXXX", "2023-12-31", actions)).toBe(10);
    expect(shareBaseFactor("XXXX", "2024-06-30", actions)).toBe(5);
  });

  it("serves the SNTS 2026 dividend event (1 740 net) as 174 on the current base", () => {
    const served = adjustDividendEvent(
      { exDate: "2026-05-22", paymentDate: "2026-05-26", amount: 1740, basis: "net" },
      "SNTS",
      "sn",
      [SNTS_SPLIT]
    );
    expect(served.netAdjustedAmount).toBe(174);
    expect(served.adjustmentFactor).toBe(10);
    expect(served.amount).toBe(1740);
  });

  it("converts a gross amount to net with a known rate only", () => {
    // SAPH, exercice 2025: 489 brut, 430,32 net (phase 0, §10.4).
    expect(toNetDividend(489, "gross", "ci")).toBe(430.32);
    expect(toNetDividend(489, "gross", "CI")).toBe(430.32);
    expect(toNetDividend(585, "net", "bj")).toBe(585);
    expect(toNetDividend(1000, "gross", "sn")).toBeNull();
    const served = adjustDividendEvent({ exDate: "2026-08-27", amount: 1000, basis: "gross" }, "SNTS", "sn", []);
    expect(served.netAdjustedAmount).toBeNull();
  });

  it("adjusts manual per-share amounts but never Sika ones (already on the current base)", () => {
    const manual = adjustFinancialPeriod(
      period({ year: 2024, perShare: { eps: 3937, dps: 1655 }, fieldSources: { "perShare.eps": "manual", "perShare.dps": "manual" } }),
      "SNTS",
      [SNTS_SPLIT]
    );
    expect(manual.perShare).toEqual({ eps: 393.7, dps: 165.5 });
    expect(manual.perShareAdjustment).toBe(10);

    const sika = adjustFinancialPeriod(
      period({ year: 2025, perShare: { eps: 413.59, dps: 174 }, fieldSources: { "perShare.eps": "sika", "perShare.dps": "sika" } }),
      "SNTS",
      [SNTS_SPLIT]
    );
    expect(sika.perShare).toEqual({ eps: 413.59, dps: 174 });
    expect(sika.perShareAdjustment).toBe(1);

    const after = adjustFinancialPeriod(
      period({ year: 2026, perShare: { eps: 450, dps: null }, fieldSources: { "perShare.eps": "manual" } }),
      "SNTS",
      [SNTS_SPLIT]
    );
    expect(after.perShare.eps).toBe(450);
    expect(after.perShareAdjustment).toBe(1);
  });
});

describe("Fundamentals store (memory mode)", () => {
  it("refuses fundamental writes outside the stock lock and the state lock", async () => {
    const { store } = await load();
    await store.getState();
    await expect(store.saveStockFundamentals("SNTS", { market: SNTS_MARKET })).rejects.toThrow("withStockLock");
    await expect(store.saveCorporateActions([SNTS_SPLIT])).rejects.toThrow("withStateLock");
  });

  it("does not write a stock outside the composition", async () => {
    const { store } = await load();
    await store.getState();
    const saved = await store.withStockLock("ZZZZ", () => store.saveStockFundamentals("ZZZZ", { market: SNTS_MARKET }));
    expect(saved).toBe(false);
    expect(await store.getStockFundamentals("ZZZZ")).toEqual({});
  });

  it("writes fundamental fields without touching the dividends or the quote", async () => {
    const { store } = await load();
    await store.getState();
    const dividends = [{ year: 2025, amount: 174, paid: true }];
    await store.withStockLock("SNTS", () => store.saveStockDividends("SNTS", dividends, "2026-12-01T00:00:00.000Z"));
    await store.withStockLock("SNTS", () => store.saveStockFundamentals("SNTS", { market: SNTS_MARKET }));
    await store.withStockLock("SNTS", () =>
      store.saveStockFundamentals("SNTS", { dividendEvents: [{ exDate: "2026-05-22", amount: 1740, basis: "net" }] })
    );

    const fundamentals = await store.getStockFundamentals("SNTS");
    expect(fundamentals.market).toEqual(SNTS_MARKET);
    expect(fundamentals.dividendEvents).toHaveLength(1);
    const snts = (await store.getState()).stocks.find((s) => s.symbol === "SNTS");
    expect(snts?.dividends.find((d) => d.year === 2025)?.amount).toBe(174);
  });

  it("keeps the journal newest first and bounded", async () => {
    const { store } = await load();
    const entries: AuditEntry[] = Array.from({ length: store.AUDIT_LOG_MAX_ENTRIES + 20 }, (_, i) => ({
      at: `2026-12-03T00:00:${String(i).padStart(3, "0")}Z`,
      symbol: "SNTS",
      path: "financials.2025.FY.income.revenue",
      before: i,
      after: i + 1,
    }));
    await store.appendAuditEntries("SNTS", entries.slice(0, 10));
    await store.appendAuditEntries("SNTS", entries.slice(10));

    const journal = await store.getAuditEntries("SNTS");
    expect(journal).toHaveLength(store.AUDIT_LOG_MAX_ENTRIES);
    expect(journal[0].before).toBe(entries.length - 1);
    expect(await store.getAuditEntries("SNTS", 2)).toEqual([journal[0], journal[1]]);
    expect(await store.getAuditEntries("BOAB")).toEqual([]);
  });
});

describe("GET /api/brvm30/fundamentals/:symbol", () => {
  it("answers 404 for a symbol outside the index", async () => {
    const { service } = await load();
    const result = await service.stockFundamentals("ZZZZ");
    expect(result.status).toBe(404);
  });

  it("serves a stock without data as pending, with nothing invented", async () => {
    const { service } = await load();
    const result = await service.stockFundamentals("boab");
    expect(result.status).toBe(200);
    const body = result.body as FundamentalsResponse;
    expect(body).toMatchObject({
      success: true,
      symbol: "BOAB",
      grid: "Services Financiers",
      status: "pending",
      // The seed may hold a quotation; without a share count there is no market cap.
      marketCap: null,
      market: null,
      financials: [],
      dividendEvents: [],
      corporateActions: [],
      qualitative: null,
    });
  });

  it("serves a complete stock on the current share base, without an unvalidated profile", async () => {
    const { store, service } = await load();
    const state = await store.getState();
    await store.withStateLock("quotations", async () => {
      await store.saveState({
        ...state,
        stocks: state.stocks.map((s) =>
          s.symbol === "SNTS" ? { ...s, currentPrice: 4100, source: "scraped" as const, lastUpdated: "2026-12-03T00:00:00.000Z" } : s
        ),
      });
      await store.saveCorporateActions([SNTS_SPLIT, { symbol: "BOAB", date: "2024-11-01", factor: 2, label: "Test" }]);
    });
    const pendingProfile = { status: "pending", sources: [] } as unknown as QualitativeProfile;
    await store.withStockLock("SNTS", () =>
      store.saveStockFundamentals("SNTS", {
        market: SNTS_MARKET,
        financials: [
          period({ year: 2024, income: { ...period({ year: 2024 }).income, revenue: 1_776_443 }, perShare: { eps: 3937, dps: 1655 }, fieldSources: { "perShare.eps": "manual", "perShare.dps": "manual" } }),
          period({ year: 2026, period: "H1", perShare: { eps: 220, dps: null }, fieldSources: { "perShare.eps": "manual" } }),
          period({ year: 2025, perShare: { eps: 413.59, dps: 174 }, fieldSources: { "perShare.eps": "sika", "perShare.dps": "sika" } }),
        ],
        dividendEvents: [
          { exDate: "2025-05-20", paymentDate: "2025-05-22", amount: 1655, basis: "net" },
          { exDate: "2026-05-22", paymentDate: "2026-05-26", amount: 1740, basis: "net" },
        ],
        qualitative: pendingProfile,
      })
    );

    const body = (await service.stockFundamentals("SNTS")).body as FundamentalsResponse;
    expect(body.status).toBe("available");
    expect(body.marketCap).toBe(4_100_000);
    expect(body.corporateActions).toEqual([SNTS_SPLIT]);
    expect(body.qualitative).toBeNull();
    expect(body.dividendEvents.map((e) => e.netAdjustedAmount)).toEqual([174, 165.5]);
    expect(body.financials.map((p) => `${p.year} ${p.period}`)).toEqual(["2026 H1", "2025 FY", "2024 FY"]);
    expect(body.financials[1].perShare).toEqual({ eps: 413.59, dps: 174 });
    expect(body.financials[2].perShare).toEqual({ eps: 393.7, dps: 165.5 });
    // H1 2026 closed on 30/06, before the split: published on the old share base.
    expect(body.financials[0].perShare.eps).toBe(22);
    expect(body.financials[0].perShareAdjustment).toBe(10);
  });

  it("stores the fields and the journal in Redis under the documented keys", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://fake.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "fake-token");
    const { store, service } = await load();
    await store.getState();
    await store.withStockLock("SNTS", () => store.saveStockFundamentals("SNTS", { market: SNTS_MARKET }));
    await store.withStateLock("maintenance", () => store.saveCorporateActions([SNTS_SPLIT]));
    await store.appendAuditEntries("SNTS", [
      { at: "2026-12-03T00:00:00.000Z", symbol: "SNTS", path: "a", before: null, after: 1 },
      { at: "2026-12-03T00:00:01.000Z", symbol: "SNTS", path: "b", before: null, after: 2 },
    ]);

    expect((fakeRedis.data.get("brvm:stock:SNTS") as Record<string, unknown>).market).toEqual(SNTS_MARKET);
    expect(fakeRedis.data.get("brvm:corporate-actions")).toEqual([SNTS_SPLIT]);
    expect((await store.getAuditEntries("SNTS")).map((e) => e.path)).toEqual(["b", "a"]);
    const body = (await service.stockFundamentals("SNTS")).body as FundamentalsResponse;
    expect(body.market?.sharesOutstanding).toBe(1_000_000_000);
    expect(body.corporateActions).toEqual([SNTS_SPLIT]);
  });
});

describe("GET /api/brvm30/fundamentals/:symbol?view=peers", () => {
  it("answers 404 for a symbol outside the index", async () => {
    const { service } = await load();
    expect((await service.sectorPeers("ZZZZ")).status).toBe(404);
  });

  it("serves every stock of the sector with its PER and beta, and the sector aggregates", async () => {
    const { store, service } = await load();
    const prices: Record<string, number> = { SNTS: 4100, ORAC: 15_000, ONTBF: 2500 };
    const state = await store.getState();
    await store.withStateLock("quotations", () =>
      store.saveState({
        ...state,
        stocks: state.stocks.map((s) => (s.symbol in prices ? { ...s, currentPrice: prices[s.symbol], source: "scraped" as const } : s)),
      })
    );
    const income = period({ year: 2025 }).income;
    await store.withStockLock("SNTS", () =>
      store.saveStockFundamentals("SNTS", {
        market: SNTS_MARKET,
        financials: [period({ year: 2025, perShare: { eps: 410, dps: null }, fieldSources: { "perShare.eps": "sika" } })],
      })
    );
    await store.withStockLock("ORAC", () =>
      store.saveStockFundamentals("ORAC", {
        market: { ...SNTS_MARKET, sharesOutstanding: 100_000_000, beta1y: 0.6 },
        financials: [period({ year: 2025, perShare: { eps: 1000, dps: null }, fieldSources: { "perShare.eps": "sika" } })],
      })
    );
    // Loss-making: no meaningful PER, and no beta published.
    await store.withStockLock("ONTBF", () =>
      store.saveStockFundamentals("ONTBF", {
        market: { ...SNTS_MARKET, sharesOutstanding: 68_000_000, beta1y: null },
        financials: [
          period({ year: 2025, income: { ...income, netIncome: -5000 }, perShare: { eps: -73, dps: null }, fieldSources: { "income.netIncome": "sika" } }),
        ],
      })
    );

    const result = await service.sectorPeers("orac");
    expect(result.status).toBe(200);
    const body = result.body as SectorPeersResponse;
    expect(body.symbol).toBe("ORAC");
    expect(body.sector).toBe("Télécommunications");
    const bySymbol = Object.fromEntries(body.peers.map((p) => [p.symbol, p]));
    expect(Object.keys(bySymbol).sort()).toEqual(["ONTBF", "ORAC", "SNTS"]);
    expect(bySymbol.SNTS).toMatchObject({ marketCap: 4_100_000, per: 10, perYear: 2025, beta1y: 1.38 });
    expect(bySymbol.ORAC).toMatchObject({ marketCap: 1_500_000, per: 15, beta1y: 0.6 });
    expect(bySymbol.ONTBF.per).toBeNull();
    expect(bySymbol.ONTBF.perNote).toMatch(/résultat net/);
    expect(bySymbol.ONTBF.beta1y).toBeNull();
    // (4 100 000 + 1 500 000) / (410 000 + 100 000), loss-making ONTBF left out.
    expect(body.aggregates).toEqual({ per: 10.98, perCount: 2, medianPer: 12.5, medianBeta: 0.99, weightedBeta: 1.17, betaCount: 2 });
  });
});
