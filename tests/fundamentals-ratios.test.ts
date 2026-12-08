// @vitest-environment node
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { parseCompanyPage } from "../lib/brvm/scrape";
import { mergeSikaFinancials } from "../lib/brvm/fundamentals/import";
import { adjustFinancialPeriod } from "../lib/brvm/fundamentals/adjust";
import { analyzeFundamentals, buildHistory, cagr, computeRatios, gridRatioIds, growthRate } from "../lib/brvm/fundamentals/ratios";
import type { MarketProfile, RatioValue, ServedFinancialPeriod } from "../lib/brvm/types";

const NOW = "2026-12-03T02:00:00.000Z";

/** Served annual periods built from a captured Sika company page (real data). */
function servedFromFixture(symbol: string): { periods: ServedFinancialPeriod[]; market: MarketProfile } {
  const company = parseCompanyPage(fs.readFileSync(path.join(__dirname, "fixtures", `sika-societe-${symbol}.html`), "utf-8"));
  if (!company) throw new Error("fixture");
  const periods = mergeSikaFinancials([], company.years, symbol, [], NOW).map((p) => adjustFinancialPeriod(p, symbol, []));
  const market: MarketProfile = {
    sharesOutstanding: company.sharesOutstanding,
    floatPct: company.floatPct,
    shareholders: company.shareholders,
    executives: company.executives,
    high52w: null,
    low52w: null,
    avgVolume: null,
    avgVolumeSessions: 0,
    beta1y: null,
    fetchedAt: NOW,
  };
  return { periods, market };
}

/** Finds a ratio by id. */
function byId(ratios: readonly RatioValue[], id: string): RatioValue {
  const found = ratios.find((r) => r.id === id);
  if (!found) throw new Error(`ratio ${id} absent`);
  return found;
}

/** Period with only the given fields filled (manual source). */
function period(year: number, fields: Record<string, number>): ServedFinancialPeriod {
  const p: ServedFinancialPeriod = {
    year,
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
    updatedAt: NOW,
  };
  const target = p as unknown as Record<string, Record<string, number | null>>;
  for (const [fieldPath, value] of Object.entries(fields)) {
    const [group, key] = fieldPath.split(".");
    target[group] = { ...(target[group] ?? {}), [key]: value };
    p.fieldSources[fieldPath] = "manual";
  }
  return p;
}

describe("Ratios on real data (Sika company pages)", () => {
  it("SNTS 2025: margins, PER, yield, payout and retained earnings at 4 100 FCFA", () => {
    const { periods, market } = servedFromFixture("SNTS");
    const latest = periods.find((p) => p.year === 2025);
    if (!latest) throw new Error("2025");
    const ratios = computeRatios("Télécommunications", { period: latest, sharesOutstanding: market.sharesOutstanding, price: 4100 });
    expect(byId(ratios, "netMargin").value).toBe(21.51);
    // Sika shows a PER of 9,91 at the same price.
    expect(byId(ratios, "per").value).toBe(9.91);
    expect(byId(ratios, "dividendYield").value).toBe(4.24);
    expect(byId(ratios, "payout").value).toBe(42.07);
    expect(byId(ratios, "retainedEarnings").value).toBe(239_588);
    expect(byId(ratios, "roe")).toMatchObject({ value: null, missing: ["balance.equity"] });
    expect(byId(ratios, "ebitdaMargin").missing).toEqual(["income.ebitda"]);
    expect(ratios.slice(0, 4).map((r) => r.id)).toEqual(["ebitdaMargin", "capexToRevenue", "fcf", "netDebtToEbitda"]);
  });

  it("BOAB 2025: bank grid, PNB-based margin, payout above 100 %", () => {
    const { periods, market } = servedFromFixture("BOAB");
    const latest = periods.find((p) => p.year === 2025);
    if (!latest) throw new Error("2025");
    const ratios = computeRatios("Services Financiers", { period: latest, sharesOutstanding: market.sharesOutstanding, price: 9000 });
    expect(ratios[0].id).toBe("roe");
    expect(ratios.some((r) => ["grossMargin", "currentRatio", "gearing", "fcf"].includes(r.id))).toBe(false);
    expect(byId(ratios, "netMargin").value).toBe(39.21);
    expect(byId(ratios, "payout").value).toBe(118.01);
    expect(byId(ratios, "per").value).toBe(18.16);
    expect(byId(ratios, "costOfRiskRatio").missing).toEqual(["sector.costOfRisk", "sector.loans"]);
  });

  it("builds the 5-year history with growth and CAGR", () => {
    const { periods, market } = servedFromFixture("SNTS");
    const analysis = analyzeFundamentals({
      grid: "Télécommunications",
      price: 4100,
      marketCap: 4_100_000,
      market,
      financials: periods,
      qualitative: null,
    });
    expect(analysis.latestYear).toBe(2025);
    expect(analysis.byYear.map((y) => y.year)).toEqual([2025, 2024, 2023, 2022, 2021]);
    expect(analysis.byYear[0].ratios.some((r) => r.id === "per")).toBe(false);
    const revenue = analysis.history.find((l) => l.id === "revenue");
    expect(revenue?.values.map((v) => v.year)).toEqual([2021, 2022, 2023, 2024, 2025]);
    // Sika shows +9,00 % for 2022 and +8,26 % for 2025.
    expect(revenue?.growth[0]).toEqual({ year: 2022, value: 9 });
    expect(revenue?.growth[3]).toEqual({ year: 2025, value: 8.26 });
    expect(revenue?.cagr).toMatchObject({ label: "TCAM 2021–2025", value: 9.56 });
    expect(analysis.history.find((l) => l.id === "netIncome")?.cagr.value).toBe(13.13);
    expect(analysis.history.find((l) => l.id === "equity")?.cagr).toMatchObject({ value: null, missing: ["au moins deux exercices"] });
  });

  it("scores the §10 checklist from the data actually available", () => {
    const { periods, market } = servedFromFixture("SNTS");
    const { completeness } = analyzeFundamentals({
      grid: "Télécommunications",
      price: 4100,
      marketCap: 4_100_000,
      market,
      financials: periods,
      qualitative: null,
    });
    const status = Object.fromEntries(completeness.items.map((i) => [i.id, i.status]));
    expect(status).toEqual({
      1: "missing",
      2: "partial",
      3: "complete",
      4: "complete",
      5: "complete",
      6: "complete",
      7: "complete",
      8: "missing",
      9: "missing",
      10: "missing",
      11: "complete",
      12: "partial",
      13: "missing",
      14: "missing",
      15: "partial",
    });
    // 6 complete + 3 partial (0.5 each) over 15 items; PER and DDM computable, not EV/EBITDA nor DCF.
    expect(completeness.score).toBe(50);
    expect(completeness.items[14].detail).toBe("2 méthode(s) de la grille calculable(s) sur 4 (simulateur).");
  });
});

describe("Edge cases", () => {
  it("never replaces a missing input by 0", () => {
    const ratios = computeRatios("Industriels", { period: period(2025, {}), sharesOutstanding: null, price: null });
    expect(ratios.every((r) => r.value === null)).toBe(true);
    expect(byId(ratios, "per").missing).toEqual(expect.arrayContaining(["currentPrice"]));
    expect(byId(ratios, "pb").missing).toEqual(["balance.equity", "market.sharesOutstanding", "currentPrice"]);
  });

  it("marks PER, payout, ROE and gearing as not meaningful on a loss or negative equity", () => {
    const loss = period(2025, { "income.netIncome": -500, "income.revenue": 10_000, "balance.equity": -200, "balance.financialDebt": 300, "perShare.eps": -5, "perShare.dps": 0 });
    const ratios = computeRatios("Industriels", { period: loss, sharesOutstanding: 100_000_000, price: 1000 });
    expect(byId(ratios, "per")).toMatchObject({ value: null, note: "non significatif (résultat net ≤ 0)" });
    expect(byId(ratios, "payout").note).toMatch(/bénéfice/);
    expect(byId(ratios, "roe").note).toMatch(/capitaux propres/);
    expect(byId(ratios, "gearing").note).toMatch(/capitaux propres/);
    expect(byId(ratios, "netMargin").value).toBe(-5);
  });

  it("computes FCF from CAPEX, or from the investing flow without CAPEX", () => {
    const withCapex = period(2025, { "cashFlow.operating": 1000, "cashFlow.capex": -300, "cashFlow.investing": -900 });
    expect(byId(computeRatios("Industriels", { period: withCapex, sharesOutstanding: null, price: null }), "fcf").value).toBe(700);
    const withoutCapex = period(2025, { "cashFlow.operating": 1000, "cashFlow.investing": -900 });
    expect(byId(computeRatios("Industriels", { period: withoutCapex, sharesOutstanding: null, price: null }), "fcf").value).toBe(100);
  });

  it("computes bank ratios from the grid fields", () => {
    const bank = period(2025, {
      "income.revenue": 50_000,
      "sector.operatingExpenses": 25_000,
      "sector.costOfRisk": -2_000,
      "sector.loans": 400_000,
      "sector.customerDeposits": 500_000,
      "sector.nonPerformingLoans": 40_000,
      "sector.solvencyRatio": 12.5,
    });
    const ratios = computeRatios("Services Financiers", { period: bank, sharesOutstanding: null, price: null });
    expect(byId(ratios, "costIncome").value).toBe(50);
    expect(byId(ratios, "costOfRiskRatio").value).toBe(0.5);
    expect(byId(ratios, "loansToDeposits").value).toBe(80);
    expect(byId(ratios, "nplRatio").value).toBe(10);
    expect(byId(ratios, "solvencyRatio").value).toBe(12.5);
  });

  it("handles growth and CAGR limits", () => {
    expect(growthRate(0, 10)).toBeNull();
    expect(growthRate(-5, 10)).toBeNull();
    expect(growthRate(100, null)).toBeNull();
    expect(growthRate(100, 80)).toBe(-20);
    expect(cagr([{ year: 2021, value: -1 }, { year: 2025, value: 10 }]).note).toMatch(/non significatif/);
    expect(cagr([{ year: 2021, value: 100 }, { year: 2023, value: null }, { year: 2025, value: 100 }]).value).toBe(0);
  });

  it("lists every grid with its own highlighted ratios first", () => {
    expect(gridRatioIds("Services Publics").slice(0, 3)).toEqual(["ebitdaMargin", "fcf", "collectionPeriod"]);
    expect(gridRatioIds("Énergie")).toContain("payout");
    expect(new Set(gridRatioIds("Industriels")).size).toBe(gridRatioIds("Industriels").length);
  });
});

describe("5-year history", () => {
  it("computes a yearly growth only between consecutive fiscal years, the CAGR on the real span", () => {
    const history = buildHistory([period(2021, { "income.revenue": 100 }), period(2023, { "income.revenue": 121 }), period(2024, { "income.revenue": 133.1 })], null);
    const revenue = history.find((l) => l.id === "revenue");
    expect(revenue?.growth).toEqual([
      { year: 2023, value: null },
      { year: 2024, value: 10 },
    ]);
    expect(revenue?.cagr.value).toBeCloseTo(10, 1);
  });

  it("uses the same EPS as the snapshot: stored first, else net income / shares", () => {
    const history = buildHistory([period(2024, { "income.netIncome": 500 }), period(2025, { "income.netIncome": 600, "perShare.eps": 700 })], 1_000_000);
    expect(history.find((l) => l.id === "eps")?.values).toEqual([
      { year: 2024, value: 500 },
      { year: 2025, value: 700 },
    ]);
  });
});
