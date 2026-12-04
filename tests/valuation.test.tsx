import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import {
  defaultAssumptions,
  discountedCashFlows,
  gordon,
  gridMethods,
  simulateValuation,
  valueWith,
  verdictFor,
  VALUATION_DEFAULTS,
} from "../lib/brvm/fundamentals/valuation";
import { ValuationSimulator } from "../src/components/stock/ValuationSimulator";
import type { FundamentalsResponse, ServedFinancialPeriod } from "../lib/brvm/types";

/** Annual period with only the given fields (manual). */
function period(fields: Record<string, number>): ServedFinancialPeriod {
  const p: ServedFinancialPeriod = {
    year: 2025,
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
    storedPerShare: { eps: null, dps: null },
    perShareAdjustment: 1,
    fieldSources: {},
    updatedAt: "2026-12-04T00:00:00.000Z",
  };
  const target = p as unknown as Record<string, Record<string, number | null>>;
  for (const [path, value] of Object.entries(fields)) {
    const [group, key] = path.split(".");
    target[group] = { ...(target[group] ?? {}), [key]: value };
    p.fieldSources[path] = "manual";
  }
  return p;
}

const BASE = defaultAssumptions("Télécommunications");

afterEach(() => cleanup());

describe("Valuation formulas, checked by hand (plan phase 7)", () => {
  it("PER: target PER × EPS", () => {
    const r = valueWith("per", { price: 4100, sharesOutstanding: 1e9, period: period({ "perShare.eps": 400 }) }, { ...BASE, targetPer: 10 });
    expect(r).toMatchObject({ value: 4000, gapPct: -2.4, verdict: "fair" });
  });

  it("PER falls back on net income / shares when EPS is missing", () => {
    const r = valueWith("per", { price: null, sharesOutstanding: 1_000_000, period: period({ "income.netIncome": 500 }) }, { ...BASE, targetPer: 10 });
    expect(r.value).toBe(5000);
    expect(r.verdict).toBeNull();
  });

  it("PER: not meaningful when the net income is a loss, even with a positive stored EPS", () => {
    const r = valueWith("per", { price: 4100, sharesOutstanding: 1e9, period: period({ "perShare.eps": 400, "income.netIncome": -50 }) }, BASE);
    expect(r).toMatchObject({ value: null, note: expect.stringMatching(/non significatif/) });
  });

  it("a nil target multiple is not blamed on the net debt", () => {
    const r = valueWith("pb", { price: 3000, sharesOutstanding: 20_000_000, period: period({ "balance.equity": 40_000 }) }, { ...BASE, targetPb: 0 });
    expect(r.note).toMatch(/valeur estimée nulle/);
    expect(r.note).not.toMatch(/dette/);
  });

  it("P/B: target P/B × equity per share", () => {
    // 40 000 MFCFA / 20 000 000 shares = 2 000 FCFA; × 1,5.
    const r = valueWith("pb", { price: 3000, sharesOutstanding: 20_000_000, period: period({ "balance.equity": 40_000 }) }, { ...BASE, targetPb: 1.5 });
    expect(r.value).toBe(3000);
  });

  it("DDM (Gordon): DPS × (1 + g) / (k − g)", () => {
    // 174 × 1,03 / 0,09 = 1 991,33.
    expect(gordon(174, 12, 3)).toBeCloseTo(1991.33, 2);
    const r = valueWith("ddm", { price: 4100, sharesOutstanding: 1e9, period: period({ "perShare.dps": 174 }) }, { ...BASE, costOfEquity: 12, growth: 3 });
    expect(r).toMatchObject({ value: 1991, verdict: "overvalued" });
  });

  it("refuses DDM and DCF when the discount rate does not exceed growth", () => {
    expect(gordon(100, 5, 5)).toEqual({ note: expect.stringMatching(/pas de calcul/) });
    expect(discountedCashFlows(100, 4, 5, 5)).toEqual({ note: expect.stringMatching(/pas de calcul/) });
    const sim = simulateValuation({ price: 1000, sharesOutstanding: 1e6, period: period({ "perShare.dps": 50, "perShare.eps": 80 }) }, { ...BASE, costOfEquity: 3, growth: 3 }, ["ddm", "per"]);
    expect(sim.warnings).toHaveLength(1);
    expect(sim.results[0]).toMatchObject({ value: null, note: expect.stringMatching(/pas de calcul/) });
    expect(sim.results[1].value).toBe(880);
  });

  it("DCF equals the perpetuity without growth, and Gordon after one year", () => {
    // g = 0: 100 / 0,10 = 1 000, whatever the horizon.
    expect(discountedCashFlows(100, 10, 0, 2)).toBeCloseTo(1000, 6);
    // One year: 102 / 1,1 + (102 × 1,02 / 0,08) / 1,1 = 1 275 = 100 × 1,02 / 0,08.
    expect(discountedCashFlows(100, 10, 2, 1)).toBeCloseTo(1275, 6);
    // Equity = 1 000 − debt 200 + cash 50 = 850 MFCFA, over 1 000 000 shares.
    const r = valueWith(
      "dcf",
      {
        price: 1000,
        sharesOutstanding: 1_000_000,
        period: period({ "cashFlow.operating": 130, "cashFlow.capex": -30, "balance.financialDebt": 200, "balance.cash": 50 }),
      },
      { ...BASE, costOfEquity: 10, growth: 0, horizon: 2 }
    );
    expect(r).toMatchObject({ value: 850, gapPct: -15, verdict: "overvalued" });
  });

  it("EV/EBITDA and EV/EBIT: multiple × metric − net debt", () => {
    const p = period({ "income.ebitda": 300, "income.operatingIncome": -10, "balance.financialDebt": 200, "balance.cash": 50 });
    const input = { price: 1000, sharesOutstanding: 1_000_000, period: p };
    expect(valueWith("evEbitda", input, { ...BASE, targetEvEbitda: 5 })).toMatchObject({ value: 1350, verdict: "undervalued" });
    expect(valueWith("evEbit", input, BASE)).toMatchObject({ value: null, note: expect.stringMatching(/≤ 0/) });
    expect(valueWith("evEbitda", { ...input, period: period({ "income.ebitda": 300 }) }, BASE).missing).toEqual(["dettes financières", "trésorerie"]);
  });

  it("reports a negative equity value instead of a verdict", () => {
    const p = period({ "income.ebitda": 10, "balance.financialDebt": 500, "balance.cash": 0 });
    expect(valueWith("evEbitda", { price: 1000, sharesOutstanding: 1e6, period: p }, BASE)).toMatchObject({ verdict: null, note: expect.stringMatching(/négative/) });
  });

  it("gives the ±10 % verdict (D7)", () => {
    expect(verdictFor(5000, 4000)).toEqual({ gapPct: 25, verdict: "undervalued" });
    expect(verdictFor(3500, 4000)).toEqual({ gapPct: -12.5, verdict: "overvalued" });
    expect(verdictFor(4400, 4000)).toEqual({ gapPct: 10, verdict: "fair" });
    expect(verdictFor(3600, 4000)).toEqual({ gapPct: -10, verdict: "fair" });
  });

  it("averages the computed methods and uses the validated defaults (§10.5)", () => {
    const sim = simulateValuation(
      { price: 1000, sharesOutstanding: 1_000_000, period: period({ "perShare.eps": 100, "balance.equity": 1000 }) },
      { ...defaultAssumptions("Services Financiers") },
      gridMethods("Services Financiers")
    );
    // PER 9 × 100 = 900; P/B 1,5 × 1 000 = 1 500; DDM missing.
    expect(sim.results.map((r) => r.value)).toEqual([1500, 900, null]);
    expect(sim.synthesis).toEqual({ value: 1200, gapPct: 20, verdict: "undervalued", count: 2 });
    expect(Object.keys(VALUATION_DEFAULTS)).toHaveLength(7);
    expect(defaultAssumptions("Consommation Discrétionnaire")).toMatchObject({ costOfEquity: 14, growth: 3, targetPer: 10, targetEvEbit: 7 });
  });
});

/** Minimal served response for the simulator. */
function served(grid: string, p: ServedFinancialPeriod, price: number | null): FundamentalsResponse {
  return {
    success: true,
    symbol: "TEST",
    name: "Test",
    country: "ci",
    grid,
    status: "available",
    currentPrice: price,
    marketCap: price === null ? null : price,
    market: {
      sharesOutstanding: 1_000_000,
      floatPct: null,
      shareholders: [],
      executives: null,
      high52w: null,
      low52w: null,
      avgVolume: null,
      avgVolumeSessions: 0,
      beta1y: null,
      fetchedAt: "2026-12-04T00:00:00.000Z",
    },
    financials: [p],
    dividendEvents: [],
    corporateActions: [],
    qualitative: null,
    analysis: { latestYear: 2025, latest: [], byYear: [], history: [], completeness: { items: [], score: 0 } },
  };
}

describe("Simulator on the stock page", () => {
  it("prefills the bank grid, recomputes on change and warns when k ≤ g", () => {
    const data = served("Services Financiers", period({ "perShare.eps": 100, "perShare.dps": 50, "balance.equity": 1000 }), 1000);
    const { getByRole, getByLabelText, queryByLabelText, getByText } = render(<ValuationSimulator data={data} />);
    expect(getByText(/pas un conseil en investissement/)).toBeTruthy();
    expect((getByLabelText(/PER cible/) as HTMLInputElement).value).toBe("9");
    expect((getByLabelText(/P\/B cible/) as HTMLInputElement).value).toBe("1,5");
    expect(queryByLabelText(/Horizon/)).toBeNull();
    expect(queryByLabelText(/EV\/EBITDA/)).toBeNull();

    const table = getByRole("table");
    const perRow = within(table).getByRole("rowheader", { name: "PER cible" }).closest("tr") as HTMLElement;
    expect(perRow.textContent).toMatch(/900 FCFA/);
    fireEvent.change(getByLabelText(/PER cible/), { target: { value: "12" } });
    expect(perRow.textContent).toMatch(/1\s200 FCFA/);

    fireEvent.change(getByLabelText(/Croissance perpétuelle/), { target: { value: "13" } });
    expect(getByText(/doit être supérieur à la croissance/)).toBeTruthy();

    fireEvent.change(getByLabelText(/PER cible/), { target: { value: "abc" } });
    expect(getByText(/Hypothèse invalide : PER cible/)).toBeTruthy();
    fireEvent.click(getByRole("button", { name: /Valeurs par défaut/ }));
    expect((getByLabelText(/PER cible/) as HTMLInputElement).value).toBe("9");
  });

  it("does not offer the DCF horizon (no effect with one growth rate) and shows missing inputs", () => {
    const { queryByLabelText, getByRole } = render(<ValuationSimulator data={served("Télécommunications", period({}), null)} />);
    expect(queryByLabelText(/Horizon du DCF/)).toBeNull();
    const dcfRow = within(getByRole("table")).getByRole("rowheader", { name: /DCF/ }).closest("tr") as HTMLElement;
    expect(dcfRow.textContent).toMatch(/non renseigné \(manque : flux d'exploitation/);
  });
});
