// @vitest-environment node
import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanSessions,
  computePerformances,
  computeRisk,
  computeTotalReturn,
  continuousSessions,
  mergeHistory,
  monthsBefore,
  periodPerformance,
} from "../lib/brvm/history";
import { fetchHistoryRange, parseHistoryPoints } from "../lib/brvm/scrape";
import type { PricePoint } from "../lib/brvm/types";
import { loadHistory, parseBackfillArgs } from "../scripts/backfill-history";

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf-8");

/** One close per weekday from `from` to `to`; `close` receives the index of the session. */
function weekdays(from: string, to: string, close: (i: number) => number = () => 1000): PricePoint[] {
  const points: PricePoint[] = [];
  for (let t = Date.parse(from); t <= Date.parse(to); t += 86_400_000) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6) points.push([new Date(t).toISOString().slice(0, 10), close(points.length), 100 + points.length]);
  }
  return points;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Session cleaning", () => {
  it("removes the row Sika copies on a public holiday, volume included", () => {
    const rows: PricePoint[] = [["2026-12-25", 7100, 252], ["2026-12-24", 7100, 252], ["2026-12-23", 7010, 4187]];
    expect(cleanSessions(rows).map(([d]) => d)).toEqual(["2026-12-23", "2026-12-24"]);
  });

  it("uses the market calendar for an index published without volume", () => {
    const rows: PricePoint[] = [["2026-12-23", 232.93, null], ["2026-12-24", 231.14, null], ["2026-12-25", 231.14, null], ["2026-12-28", 231.14, null]];
    const calendar = new Set(["2026-12-23", "2026-12-24", "2026-12-28"]);
    expect(cleanSessions(rows, calendar).map(([d]) => d)).toEqual([...calendar]);
  });

  it("removes a holiday copied after the last day of the calendar, not a new session", () => {
    const calendar = new Set(["2026-12-23", "2026-12-24"]);
    const rows: PricePoint[] = [["2026-12-23", 232.93, null], ["2026-12-24", 231.14, null], ["2026-12-25", 231.14, null]];
    expect(cleanSessions(rows, calendar).map(([d]) => d)).toEqual([...calendar]);
    expect(cleanSessions([...rows, ["2026-12-28", 232.5, null]], calendar).map(([d]) => d)).toEqual([...calendar, "2026-12-28"]);
  });

  it("keeps two sessions with the same close and different volumes", () => {
    expect(cleanSessions([["2026-12-23", 100, 5], ["2026-12-24", 100, 6]])).toHaveLength(2);
  });

  it("reads the closes of the real history page, oldest first", () => {
    const points = parseHistoryPoints(fixture("sika-historiques-SNTS.html"));
    expect(points.length).toBeGreaterThan(10);
    expect(points[0][0] < points[points.length - 1][0]).toBe(true);
    expect(points.every(([date, close]) => /^\d{4}-\d{2}-\d{2}$/.test(date) && close > 0)).toBe(true);
    expect(parseHistoryPoints("<html></html>")).toEqual([]);
  });
});

describe("Merge", () => {
  it("appends a session and keeps a volume already known", () => {
    const stored: PricePoint[] = [["2026-12-23", 100, 5], ["2026-12-24", 101, 7]];
    expect(mergeHistory(stored, [["2026-12-24", 101, null]])).toEqual(stored);
    expect(mergeHistory(stored, [["2026-12-28", 102, null]])).toEqual([...stored, ["2026-12-28", 102, null]]);
  });

  it("replaces the span read again, so a day without a trade disappears", () => {
    const stored: PricePoint[] = [["2026-12-21", 99, 1], ["2026-12-22", 99, null], ["2026-12-23", 100, null]];
    const merged = mergeHistory(stored, [["2026-12-21", 99, 1], ["2026-12-23", 100, 4]]);
    expect(merged).toEqual([["2026-12-21", 99, 1], ["2026-12-23", 100, 4]]);
  });

  it("rescales the older closes once Sika has adjusted its own after a split", () => {
    const old = weekdays("2026-01-01", "2026-06-30", () => 40_000);
    const adjusted = old.slice(-40).map(([d, c, v]): PricePoint => [d, c / 10, v! * 10]);
    const merged = mergeHistory(old, adjusted);
    expect(merged).toHaveLength(old.length);
    expect(merged.every(([, close]) => close === 4000)).toBe(true);
    expect(merged[0][2]).toBe(1000);
  });

  it("does not rescale for one corrected close", () => {
    const old = weekdays("2026-01-01", "2026-06-30");
    const again = old.slice(-40).map((p, i): PricePoint => (i === 0 ? [p[0], 1200, p[2]] : p));
    expect(mergeHistory(old, again)[0][1]).toBe(1000);
  });

  it("forgets the sessions older than five years", () => {
    const merged = mergeHistory(weekdays("2020-01-01", "2020-01-31"), weekdays("2026-12-01", "2026-12-24"));
    expect(merged[0][0]).toBe("2026-12-01");
  });
});

describe("Performances", () => {
  it("clamps the end of a month", () => {
    expect(monthsBefore("2026-03-31", 1)).toBe("2026-02-28");
    expect(monthsBefore("2028-02-29", 12)).toBe("2027-02-28");
  });

  it("measures from the last close on or before the start of the period", () => {
    const points: PricePoint[] = [["2025-12-30", 100, 1], ["2026-01-05", 110, 1], ["2026-11-20", 118, 1], ["2026-12-24", 120, 1]];
    expect(periodPerformance(points, "ytd")).toBeCloseTo(20);
    expect(periodPerformance(points, "m1")).toBeCloseTo((120 / 118 - 1) * 100);
  });

  it("is unknown, never shortened, when the history does not reach the period", () => {
    const performances = computePerformances(weekdays("2026-10-01", "2026-12-24"));
    expect(performances).toEqual({ w1: 0, m1: 0, ytd: null, y1: null, y5: null });
    expect(computePerformances([["2026-12-24", 100, 1]])).toEqual({ w1: null, m1: null, ytd: null, y1: null, y5: null });
  });

  it("refuses a reference close that is too old", () => {
    expect(periodPerformance([["2026-06-01", 100, 1], ["2026-12-24", 120, 1]], "m1")).toBeNull();
  });

  it("never takes an unadjusted split for a performance", () => {
    const points: PricePoint[] = [...weekdays("2026-01-01", "2026-12-18", () => 40_000), ["2026-12-21", 4000, 1], ["2026-12-24", 4100, 1]];
    expect(continuousSessions(points)).toHaveLength(2);
    expect(computePerformances(points).ytd).toBeNull();
  });
});

describe("Risk", () => {
  it("measures volatility, worst fall and days without a trade", () => {
    const closes = weekdays("2025-12-01", "2026-12-24", (i) => (i % 2 ? 1010 : 1000));
    const calendar = closes.map(([d]) => d);
    const traded = closes.filter((_, i) => i % 10 !== 5);
    const risk = computeRisk(traded, calendar)!;
    expect(risk.from >= "2025-12-24").toBe(true);
    expect(risk.untradedShare!).toBeGreaterThan(8);
    expect(risk.untradedShare!).toBeLessThan(12);
    expect(risk.maxDrawdown).toBeCloseTo((1000 / 1010 - 1) * 100);
    // Daily returns of ±0.995 % → about 15.7 % a year.
    expect(computeRisk(closes, calendar)!.volatility).toBeCloseTo(15.8, 0);
  });

  it("stays unknown on a short history or without a covering calendar", () => {
    expect(computeRisk(weekdays("2026-12-01", "2026-12-24"), [])).toBeNull();
    expect(computeRisk(weekdays("2026-06-01", "2026-12-24"), ["2026-12-24"])!.untradedShare).toBeNull();
  });
});

describe("Total return", () => {
  const sessions: PricePoint[] = [["2026-01-02", 1000, 1], ["2026-06-01", 1000, 1], ["2026-12-24", 1100, 1]];

  it("reinvests each net dividend at the close of its ex-date", () => {
    const result = computeTotalReturn(sessions, [{ exDate: "2026-05-30", amount: 100 }, { exDate: "2025-05-30", amount: 90 }])!;
    expect(result.value).toBeCloseTo(21);
    expect(result.dividends).toBe(1);
  });

  it("is unknown when an amount is uncertain, on another share base, or when no detachment is known", () => {
    expect(computeTotalReturn(sessions, [{ exDate: "2026-06-01", amount: null }])).toBeNull();
    expect(computeTotalReturn(sessions, [{ exDate: "2026-06-01", amount: 800 }])).toBeNull();
    expect(computeTotalReturn(sessions, [])).toBeNull();
  });
});

describe("Backfill", () => {
  it("reads the ranges from today back and stops before the listing", async () => {
    const fetchRange = vi.fn(async (_ticker: string, from: string, to: string): Promise<PricePoint[]> => (from > "2026-05-01" ? [[to, 100, 1]] : []));
    const points = await loadHistory("X.ci", "2026-12-24", fetchRange, 0);
    expect(points.map(([d]) => d)).toEqual(["2026-12-24", "2026-09-27"]);
    expect(fetchRange).toHaveBeenCalledTimes(4);
    for (const [, from, to] of fetchRange.mock.calls) expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBeLessThan(90);
  });

  it("tells an empty range from an error", async () => {
    const answer = (body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body))));
    answer({ error: "nodata", lst: null });
    expect(await fetchHistoryRange("X.ci", "2026-01-01", "2026-02-01")).toEqual([]);
    answer({ error: "toolong", lst: null });
    await expect(fetchHistoryRange("X.ci", "2026-01-01", "2026-02-01")).rejects.toThrow("toolong");
    answer({ error: "", lst: [{ Date: "24/12/2026", Close: 7100, Volume: 252 }, { Date: "x", Close: 1 }] });
    expect(await fetchHistoryRange("X.ci", "2026-01-01", "2026-02-01")).toEqual([["2026-12-24", 7100, 252]]);
  });

  it("asks for an explicit target", () => {
    expect(() => parseBackfillArgs([])).toThrow();
    expect(() => parseBackfillArgs(["--all", "SNTS"])).toThrow();
    expect(() => parseBackfillArgs(["--force"])).toThrow();
    expect(parseBackfillArgs(["--dry-run", "SNTS"])).toEqual({ all: false, dryRun: true, symbols: ["SNTS"] });
  });
});

describe("Recording of a session", () => {
  it("records each confirmed session once, and never a price read during trading", async () => {
    for (const name of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "BRVM_30_AVIS_URL"]) vi.stubEnv(name, "");
    vi.resetModules();
    const symbols = (JSON.parse(fixture("../../data/brvm30-composition.json")) as { stocks: { symbol: string; country: string }[] }).stocks;
    let price = 1000;
    let composite = "475.96";
    vi.doMock("../lib/brvm/scrape", async (importOriginal) => {
      const original = await importOriginal<typeof import("../lib/brvm/scrape")>();
      return {
        ...original,
        scrapeSikaQuotes: vi.fn(async (page: { html?: string }) => {
          page.html = `<table><tr><td><a href="/marches/cotation_BRVMC">C</a></td><td>1</td><td>1</td><td>1</td><td>${composite}</td></tr></table>`;
          return symbols.map((s) => ({ ...s, currentPrice: price, high: price, low: price, variation: 0 }));
        }),
        fetchBRVMSectors: vi.fn(async () => ({})),
        fetchMarketIndices: vi.fn(async (histories: Record<string, unknown> = {}) => {
          histories.BRVMC = original.parseIndexHistory(fixture("sika-historiques-BRVMC.html"));
          return original.buildMarketIndices(histories);
        }),
      };
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T01:00:00Z"));
    const service = await import("../lib/brvm/service");
    const read = async (code: string) => ((await service.priceHistory(code)).body as { points: PricePoint[] }).points;

    expect((await service.syncQuotations()).status).toBe(200);
    expect(await read("SNTS")).toEqual([["2026-12-24", 1000, null]]);
    expect((await read("BRVMC")).at(-1)![0]).toBe("2026-12-24");
    expect((await service.listStocks()).stocks[0].performances).toEqual({ w1: null, m1: null, ytd: null, y1: null, y5: null });

    // Trading under way: the page no longer shows the last closing value of the Composite.
    vi.setSystemTime(new Date("2026-12-28T11:00:00Z"));
    price = 1050;
    composite = "480.10";
    expect((await service.syncQuotations()).status).toBe(200);
    expect(await read("SNTS")).toEqual([["2026-12-24", 1000, null]]);

    expect((await service.priceHistory("NOPE")).status).toBe(404);
    vi.doUnmock("../lib/brvm/scrape");
  });
});
