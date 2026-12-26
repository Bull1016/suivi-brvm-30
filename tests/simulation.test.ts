// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { PricePoint } from "../lib/brvm/types";
import {
  annualizedReturn, commonPeriod, equalWeights, followIndex, reliablePayments, runScenarios, simulate,
  type SimulatedAsset, type SimulationPlan,
} from "../src/utils/simulation";

const points = (...rows: [string, number][]): PricePoint[] => rows.map(([date, close]) => [date, close, 10]);
const asset = (over: Partial<SimulatedAsset> = {}): SimulatedAsset => ({
  symbol: "A", weight: 1, payments: [], points: points(["2025-01-01", 100], ["2025-02-03", 80], ["2025-03-03", 120]), ...over,
});
const plan = (over: Partial<SimulationPlan> = {}): SimulationPlan => ({ initial: 1000, monthly: 0, feePct: 0, reinvestDividends: true, ...over });

/** One close on the first day of each month, from January of `year`. */
const monthly = (year: number, count: number, close: (i: number) => number) =>
  points(...Array.from({ length: count }, (_, i): [string, number] => [new Date(Date.UTC(year, i, 1)).toISOString().slice(0, 10), close(i)]));

describe("Replay of a plan", () => {
  it("buys whole shares, fees included, and keeps the rest in cash", () => {
    const result = simulate([asset()], plan({ initial: 1050, feePct: 1 }), "2025-01-01", "2025-03-03")!;
    // 1 050 / 101 → 10 shares for 1 010 (10 of fees), 40 left.
    expect(result.positions).toEqual([{ symbol: "A", shares: 10, value: 1200 }]);
    expect(result.fees).toBeCloseTo(10);
    expect(result.cash).toBeCloseTo(40);
    expect(result.value).toBeCloseTo(1240);
    expect(result.gainPct).toBeCloseTo((1240 / 1050 - 1) * 100);
    expect(result.annualizedPct).toBeNull();
  });

  it("buys exactly n shares when the payment is worth n shares", () => {
    const exact = simulate([asset({ points: points(["2025-01-01", 0.1], ["2025-01-02", 0.1]) })], plan({ initial: 0.3 }), "2025-01-01", "2025-01-02")!;
    expect(exact.positions[0].shares).toBe(3);
  });

  it("adds each monthly payment, none on the last day", () => {
    const result = simulate([asset()], plan({ initial: 100, monthly: 100 }), "2025-01-01", "2025-03-03")!;
    // February 1st is paid on the 3rd at 80: one share, 20 left. March 1st falls on the end.
    expect(result.invested).toBe(200);
    expect(result.positions[0].shares).toBe(2);
    expect(result.timeline.map((t) => t.value)).toEqual([100, 180, 260]);
  });

  it("does not take a payment for a gain nor hide a fall behind it", () => {
    const result = simulate([asset()], plan({ initial: 1000, monthly: 1000 }), "2025-01-01", "2025-03-03")!;
    expect(result.maxDrawdown).toBeCloseTo(-20);
  });

  it("receives a dividend on the shares held before its ex-date, then reinvests or keeps it", () => {
    const paying = asset({ payments: [{ exDate: "2025-02-01", amount: 8 }] });
    const reinvested = simulate([paying], plan(), "2025-01-01", "2025-03-03")!;
    expect(reinvested.dividends).toBe(80);
    expect(reinvested.positions[0].shares).toBe(11);
    expect(reinvested.value).toBe(1320);
    const kept = simulate([paying], plan({ reinvestDividends: false }), "2025-01-01", "2025-03-03")!;
    expect(kept.positions[0].shares).toBe(10);
    expect(kept.value).toBe(1280);
    expect(kept.cash).toBe(80);
    // Detached before the purchase: not received.
    expect(simulate([paying], plan(), "2025-02-03", "2025-03-03")!.dividends).toBe(0);
  });

  it("splits the payments, and waits for a stock to trade before buying it", () => {
    const late = asset({ symbol: "B", weight: 0.5, points: points(["2024-12-20", 50], ["2025-02-03", 100], ["2025-03-03", 100]) });
    const result = simulate([asset({ weight: 0.5 }), late], plan(), "2025-01-01", "2025-03-03")!;
    expect(result.positions.map((p) => p.shares)).toEqual([5, 5]);
    expect(result.timeline[0].value).toBe(1000);
  });

  it("refuses a period a stock does not cover", () => {
    expect(simulate([asset()], plan(), "2024-12-31", "2025-03-03")).toBeNull();
    expect(simulate([asset()], plan(), "2025-03-03", "2025-03-03")).toBeNull();
    expect(simulate([], plan(), "2025-01-01", "2025-03-03")).toBeNull();
  });
});

describe("Yearly return", () => {
  it("matches the compound rate of a single payment, and dates later ones", () => {
    expect(annualizedReturn([{ date: "2024-01-01", amount: 100 }], 121, "2025-12-31")).toBeCloseTo(10, 0);
    const late = annualizedReturn([{ date: "2024-01-01", amount: 100 }, { date: "2025-07-01", amount: 100 }], 221, "2025-12-31")!;
    expect(late).toBeGreaterThan(5);
    expect(annualizedReturn([{ date: "2025-06-01", amount: 100 }], 110, "2025-12-31")).toBeNull();
  });
});

describe("Dividends that can be counted", () => {
  const closes = asset().points;
  it("rejects the stock when an amount of the period is uncertain, not when it is older", () => {
    const uncertain = { exDate: "2025-02-01", netAdjustedAmount: 5, basisUnverified: true };
    expect(reliablePayments([uncertain], closes, "2025-01-01")).toBeNull();
    expect(reliablePayments([uncertain], closes, "2025-02-15")).toEqual([]);
    expect(reliablePayments([{ exDate: "2025-02-01", netAdjustedAmount: null }], closes, "2025-01-01")).toBeNull();
    expect(reliablePayments([{ exDate: "2025-02-01", netAdjustedAmount: 40 }], closes, "2025-01-01")).toBeNull();
    expect(reliablePayments([], closes, "2025-01-01")).toBeNull();
    expect(reliablePayments([{ exDate: "2025-02-01", netAdjustedAmount: 5 }], closes, "2025-01-01")).toEqual([{ exDate: "2025-02-01", amount: 5 }]);
  });
});

describe("Comparison with the index", () => {
  it("follows the same payments, and needs the index on the first day", () => {
    const timeline = simulate([asset()], plan({ initial: 100, monthly: 100 }), "2025-01-01", "2025-03-03")!.timeline;
    const index = points(["2025-01-01", 200], ["2025-02-03", 100], ["2025-03-03", 200]);
    expect(followIndex(timeline, index)!.map((p) => p.value)).toEqual([100, 150, 300]);
    expect(followIndex(timeline, index.slice(1))).toBeNull();
  });
});

describe("Scenarios", () => {
  it("starts the plan each month and returns periods that really happened", () => {
    const history = monthly(2022, 37, (i) => 100 + i);
    const result = runScenarios([asset({ points: history })], plan({ initial: 100_000 }), 1);
    expect(result).toMatchObject({ count: 25, distinct: 3, losses: 0 });
    // Same yearly rise in FCFA: the first start, at the lowest price, gains the most.
    expect(result.cases!.best.start).toBe("2022-01-01");
    expect(result.cases!.median.start).toBe("2023-01-01");
    expect(result.cases!.worst).toMatchObject({ start: "2024-01-01", end: "2025-01-01" });
  });

  it("counts the losses", () => {
    expect(runScenarios([asset({ points: monthly(2022, 37, (i) => 200 - i) })], plan({ initial: 100_000 }), 1).losses).toBe(25);
  });

  it("gives no case under 12 periods, and none for a history shorter than the period", () => {
    const history = monthly(2024, 24, () => 100);
    expect(runScenarios([asset({ points: history })], plan(), 1)).toMatchObject({ count: 12, distinct: 1 });
    expect(runScenarios([asset({ points: history.slice(1) })], plan(), 1)).toMatchObject({ count: 11, cases: null });
    expect(runScenarios([asset({ points: history })], plan(), 3)).toEqual({ count: 0, distinct: 0, losses: 0, cases: null });
  });

  it("pays the same total in every period", () => {
    const result = runScenarios([asset({ points: monthly(2022, 37, (i) => 100 + i) })], plan({ initial: 0, monthly: 1000 }), 1);
    expect(new Set(Object.values(result.cases!).map((c) => c.invested))).toEqual(new Set([11_000]));
  });
});

describe("Helpers", () => {
  it("finds the period common to all stocks", () => {
    expect(commonPeriod([asset().points, points(["2025-02-01", 1], ["2025-02-20", 1])])).toEqual({ first: "2025-02-01", last: "2025-03-03" });
    expect(commonPeriod([asset().points, []])).toBeNull();
    expect(commonPeriod([])).toBeNull();
  });
  it("shares 100 % in whole numbers", () => {
    expect(equalWeights(3)).toEqual([34, 33, 33]);
    expect(equalWeights(0)).toEqual([]);
  });
});
