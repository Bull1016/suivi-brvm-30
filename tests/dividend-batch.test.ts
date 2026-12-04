// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StockData } from "../lib/brvm/types";

type Service = typeof import("../lib/brvm/service");
type Store = typeof import("../lib/brvm/store");

const scrapeStockDividends = vi.hoisted(() => vi.fn());
const scrapeStockFundamentals = vi.hoisted(() => vi.fn());
vi.mock("../lib/brvm/scrape.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/brvm/scrape")>()),
  scrapeStockDividends,
  scrapeStockFundamentals,
}));

/** Fundamental pages with nothing found (no network in tests). */
const NO_FUNDAMENTALS = { company: null, quote: null, history: null, events: null, errors: [] };

const HISTORY = [{ year: 2025, amount: 100, paid: true }];

/** Minimal stock: `withHistory` decides whether it already has a dividend history. */
function stock(symbol: string, withHistory: boolean): StockData {
  return {
    symbol,
    name: symbol,
    country: "ci",
    sector: "Services Financiers",
    currentPrice: 1000,
    high: 1000,
    low: 1000,
    variation: 0,
    dividends: withHistory ? HISTORY : [],
    streak: 0,
    latestDividend: null,
    lastUpdated: "",
    source: "scraped",
  };
}

/** 30 stocks S0..S29; the indexes in `withoutHistory` have no dividend history. */
function stocks(withoutHistory: number[] = []): StockData[] {
  return Array.from({ length: 30 }, (_, i) => stock(`S${i}`, !withoutHistory.includes(i)));
}

/** Loads fresh store and service modules in memory mode. */
async function load(): Promise<{ service: Service; store: Store }> {
  vi.resetModules();
  return { store: await import("../lib/brvm/store"), service: await import("../lib/brvm/service") };
}

beforeEach(() => {
  for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) {
    vi.stubEnv(name, "");
  }
  scrapeStockDividends.mockReset();
  scrapeStockDividends.mockResolvedValue(HISTORY);
  scrapeStockFundamentals.mockReset();
  scrapeStockFundamentals.mockResolvedValue(NO_FUNDAMENTALS);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Dividend batch selection (audit M-12)", () => {
  it("takes the stocks without history first, then completes from the cursor", async () => {
    const { service } = await load();
    const batch = service.selectDividendBatch(stocks([3, 20, 25]), 10, 5);
    expect(batch.map((item) => item.stock.symbol)).toEqual(["S3", "S20", "S25", "S10", "S11"]);
    expect(batch.map((item) => item.cursorAfter)).toEqual([undefined, undefined, undefined, 11, 12]);
  });

  it("takes 5 stocks from the cursor when every stock has a history, wrapping around", async () => {
    const { service } = await load();
    const batch = service.selectDividendBatch(stocks(), 28, 5);
    expect(batch.map((item) => item.stock.symbol)).toEqual(["S28", "S29", "S0", "S1", "S2"]);
    expect(batch.at(-1)?.cursorAfter).toBe(3);
  });

  it("skips a cursor stock already taken as a priority, and moves the cursor past it", async () => {
    const { service } = await load();
    const batch = service.selectDividendBatch(stocks([11]), 10, 3);
    expect(batch.map((item) => item.stock.symbol)).toEqual(["S11", "S10", "S12"]);
    expect(batch.at(-1)?.cursorAfter).toBe(13);
  });

  it("never selects a stock twice and caps priorities at the batch size", async () => {
    const { service } = await load();
    const batch = service.selectDividendBatch(stocks([0, 1, 2, 3, 4, 5, 6]), 0, 5);
    expect(batch.map((item) => item.stock.symbol)).toEqual(["S0", "S1", "S2", "S3", "S4"]);
    expect(batch.every((item) => item.cursorAfter === undefined)).toBe(true);
  });
});

describe("Dividend batch run (audit M-12)", () => {
  it("refreshes 5 stocks by default and saves them", async () => {
    const { service, store } = await load();
    const result = await service.syncDividendsBatch();
    expect(result.updated).toHaveLength(5);
    const state = await store.getState();
    for (const symbol of result.updated) {
      expect(state.stocks.find((s) => s.symbol === symbol)?.dividends).toEqual(HISTORY);
    }
  });

  it("keeps the other stocks when one scrape fails", async () => {
    const { service } = await load();
    scrapeStockDividends.mockRejectedValueOnce(new Error("HTTP 500"));
    const result = await service.syncDividendsBatch();
    expect(result.updated).toHaveLength(4);
  });

  it("stops scraping once the time budget is spent, keeping what was already saved", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { service, store } = await load();
    // Each scrape takes 20 s: stocks start at 0 and 20 s (under the 40 s budget);
    // the third would start at 40 s and is left for the next run.
    scrapeStockDividends.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 20_000);
      return HISTORY;
    });
    const result = await service.syncDividendsBatch();
    expect(result.updated).toHaveLength(2);
    const state = await store.getState();
    for (const symbol of result.updated) {
      expect(state.stocks.find((s) => s.symbol === symbol)?.dividends).toEqual(HISTORY);
    }
  });

  it("downloads the fundamental pages with the batch hard limit as deadline", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T02:00:00.000Z"));
    const { service } = await load();
    await service.syncDividendsBatch(1);
    expect(scrapeStockFundamentals).toHaveBeenCalledTimes(1);
    const [, , options] = scrapeStockFundamentals.mock.calls[0];
    expect(options.deadline).toBe(Date.parse("2026-12-03T02:00:00.000Z") + service.DIVIDEND_BATCH_HARD_LIMIT_MS);
  });

  it("saves the dividends even when the fundamentals import throws", async () => {
    const { service, store } = await load();
    scrapeStockFundamentals.mockResolvedValue({ ...NO_FUNDAMENTALS, events: "not an array" });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await service.syncDividendsBatch(1);
    expect(result.updated).toHaveLength(1);
    const state = await store.getState();
    expect(state.stocks.find((s) => s.symbol === result.updated[0])?.dividends).toEqual(HISTORY);
  });

  it("moves the cursor only past the cursor stocks actually processed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { service, store } = await load();
    const state = await store.getState();
    const plan = service.selectDividendBatch(state.stocks, 0, 5);
    scrapeStockDividends.mockImplementation(async () => {
      vi.setSystemTime(Date.now() + 20_000);
      return HISTORY;
    });
    const result = await service.syncDividendsBatch();
    const processed = plan.slice(0, 2);
    const lastCursor = [...processed].reverse().find((item) => item.cursorAfter !== undefined)?.cursorAfter ?? 0;
    expect(result.cursor).toBe(lastCursor);
  });
});
