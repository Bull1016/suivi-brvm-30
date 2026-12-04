/**
 * Valuation simulator (docs/PLAN_ANALYSE_FONDAMENTALE.md, phase 7; D5, D6, D7). Pure functions
 * run in the visitor's browser: assumptions are prefilled per grid, editable, never stored.
 *
 * Methods (values per share, in FCFA, on the current share base):
 * - PER: target PER × EPS;
 * - P/B: target P/B × book value per share (equity / shares);
 * - DDM (Gordon): DPS × (1 + g) / (k − g);
 * - DCF: FCF grown at g over the horizon, plus a terminal value FCF_N × (1 + g) / (k − g),
 *   discounted at k (cost of equity: no WACC in V1), minus net debt. With a single growth
 *   rate the result does not depend on the horizon (it equals FCF × (1 + g) / (k − g)), so
 *   the horizon is a fixed default, not an assumption offered to the visitor;
 * - EV/EBITDA and EV/EBIT: target multiple × EBITDA (or operating income), minus net debt.
 * Net debt = financial debt − cash. EV (market) = market cap + financial debt − cash.
 */
import type { ServedFinancialPeriod } from "../types.js";
import { readPeriodField } from "./manual.js";

/** Valuation methods. */
export type ValuationMethod = "per" | "pb" | "ddm" | "dcf" | "evEbitda" | "evEbit";

/** Labels of the methods. */
export const METHOD_LABELS: Record<ValuationMethod, string> = {
  per: "PER cible",
  pb: "P/B cible",
  ddm: "Actualisation des dividendes (Gordon)",
  dcf: "DCF (flux de trésorerie actualisés)",
  evEbitda: "EV/EBITDA cible",
  evEbit: "EV/EBIT cible",
};

/** Assumptions of the simulator; rates in %, horizon in years, multiples in x. */
export type ValuationAssumptions = {
  costOfEquity: number;
  growth: number;
  horizon: number;
  targetPer: number;
  targetPb: number;
  targetEvEbitda: number;
  targetEvEbit: number;
};

/** Methods proposed for each grid (plan §3, D19). */
export const GRID_METHODS: Record<string, ValuationMethod[]> = {
  "Services Financiers": ["pb", "per", "ddm"],
  Télécommunications: ["evEbitda", "dcf", "ddm", "per"],
  "Services Publics": ["ddm", "dcf", "per"],
  "Consommation de Base": ["per", "evEbit", "dcf"],
  "Consommation Discrétionnaire": ["per", "evEbit", "ddm"],
  Industriels: ["evEbitda", "evEbit", "per"],
  Énergie: ["per", "ddm", "evEbit"],
};

/**
 * Default assumptions per grid, validated on 03/12/2026 (plan §10.5, D6). Multiples not used
 * by a grid keep a neutral value, shown only if the visitor picks that method.
 */
export const VALUATION_DEFAULTS: Record<string, ValuationAssumptions> = {
  "Services Financiers": { costOfEquity: 13, growth: 3, horizon: 5, targetPer: 9, targetPb: 1.5, targetEvEbitda: 5, targetEvEbit: 7 },
  Télécommunications: { costOfEquity: 12, growth: 3, horizon: 5, targetPer: 11, targetPb: 1.5, targetEvEbitda: 5, targetEvEbit: 7 },
  "Services Publics": { costOfEquity: 12, growth: 2.5, horizon: 5, targetPer: 10, targetPb: 1.5, targetEvEbitda: 5, targetEvEbit: 7 },
  "Consommation de Base": { costOfEquity: 13, growth: 3, horizon: 5, targetPer: 11, targetPb: 1.5, targetEvEbitda: 5, targetEvEbit: 8 },
  "Consommation Discrétionnaire": { costOfEquity: 14, growth: 3, horizon: 5, targetPer: 10, targetPb: 1.5, targetEvEbitda: 5, targetEvEbit: 7 },
  Industriels: { costOfEquity: 14, growth: 3, horizon: 5, targetPer: 10, targetPb: 1.5, targetEvEbitda: 5, targetEvEbit: 7 },
  Énergie: { costOfEquity: 13, growth: 2, horizon: 5, targetPer: 10, targetPb: 1.5, targetEvEbitda: 5, targetEvEbit: 7 },
};

/** Assumptions of a grid (an unknown sector gets the most prudent defaults). */
export function defaultAssumptions(grid: string): ValuationAssumptions {
  return { ...(VALUATION_DEFAULTS[grid] ?? VALUATION_DEFAULTS.Industriels) };
}

/** Methods of a grid (an unknown sector gets PER only). */
export function gridMethods(grid: string): ValuationMethod[] {
  return GRID_METHODS[grid] ?? ["per"];
}

/** Verdict thresholds (D7): ±10 % around the current price. */
export const VERDICT_THRESHOLD_PCT = 10;

/** Verdict of an estimated value against the price. */
export type Verdict = "undervalued" | "fair" | "overvalued";

/** French labels of the verdicts. */
export const VERDICT_LABELS: Record<Verdict, string> = {
  undervalued: "Sous-évaluée",
  fair: "Correctement valorisée",
  overvalued: "Surévaluée",
};

/** Result of one method. */
export type MethodResult = {
  method: ValuationMethod;
  label: string;
  /** Estimated value per share in FCFA; null when not computable. */
  value: number | null;
  /** Gap with the current price, in %. */
  gapPct: number | null;
  verdict: Verdict | null;
  missing: string[];
  note?: string;
};

/** Data of the stock used by the simulator. */
export type ValuationInput = {
  price: number | null;
  sharesOutstanding: number | null;
  /** Latest annual period (served, per-share amounts on the current base). */
  period: ServedFinancialPeriod | null;
};

/** Gap in % and verdict of a value against the price (D7). */
export function verdictFor(value: number, price: number): { gapPct: number; verdict: Verdict } {
  const gapPct = ((value - price) / price) * 100;
  const verdict: Verdict =
    gapPct > VERDICT_THRESHOLD_PCT ? "undervalued" : gapPct < -VERDICT_THRESHOLD_PCT ? "overvalued" : "fair";
  return { gapPct: Math.round(gapPct * 10) / 10, verdict };
}

/** Rounds a value per share to the FCFA. */
function roundValue(value: number): number {
  return Math.round(value);
}

/**
 * Gordon value of a flow growing at g, received next year: flow × (1 + g) / (k − g).
 * Returns a note instead when k ≤ g (the formula has no meaning).
 */
export function gordon(flow: number, costOfEquityPct: number, growthPct: number): number | { note: string } {
  const k = costOfEquityPct / 100;
  const g = growthPct / 100;
  if (k <= g) return { note: "taux d'actualisation inférieur ou égal à la croissance : pas de calcul" };
  return (flow * (1 + g)) / (k - g);
}

/**
 * Present value of a positive FCF (MFCFA) grown at g over `horizon` years, plus the terminal
 * value at the end of the horizon, discounted at k. Note when k ≤ g.
 */
export function discountedCashFlows(fcf: number, costOfEquityPct: number, growthPct: number, horizon: number): number | { note: string } {
  const k = costOfEquityPct / 100;
  const g = growthPct / 100;
  if (k <= g) return { note: "taux d'actualisation inférieur ou égal à la croissance : pas de calcul" };
  const years = Math.max(1, Math.round(horizon));
  let present = 0;
  let flow = fcf;
  for (let t = 1; t <= years; t++) {
    flow *= 1 + g;
    present += flow / Math.pow(1 + k, t);
  }
  const terminal = (flow * (1 + g)) / (k - g);
  return present + terminal / Math.pow(1 + k, years);
}

/** Runs one method. */
export function valueWith(method: ValuationMethod, input: ValuationInput, a: ValuationAssumptions): MethodResult {
  const base = { method, label: METHOD_LABELS[method] };
  const missing: string[] = [];
  const period = input.period;
  const read = (path: string, label: string): number | null => {
    const value = period ? readPeriodField(period, path) : null;
    if (value === null) missing.push(label);
    return value;
  };
  const shares = input.sharesOutstanding !== null && input.sharesOutstanding > 0 ? input.sharesOutstanding : null;
  const needShares = () => {
    if (shares === null) missing.push("nombre de titres");
    return shares;
  };
  /** Equity value (MFCFA) per share from an enterprise value, minus net debt. */
  const perShareFromEv = (ev: number | null): number | null => {
    const debt = read("balance.financialDebt", "dettes financières");
    const cash = read("balance.cash", "trésorerie");
    const count = needShares();
    if (ev === null || debt === null || cash === null || count === null) return null;
    return ((ev - debt + cash) * 1_000_000) / count;
  };

  let outcome: number | null | { note: string } = null;
  switch (method) {
    case "per": {
      const stored = period ? readPeriodField(period, "perShare.eps") : null;
      const netIncome = period ? readPeriodField(period, "income.netIncome") : null;
      const eps = stored ?? (netIncome !== null && shares !== null ? (netIncome * 1_000_000) / shares : null);
      if (eps === null) missing.push("BPA");
      // Same eligibility as the market PER ratio: a loss makes the PER not meaningful, even
      // when a positive EPS is stored alongside it.
      const loss = (netIncome !== null && netIncome <= 0) || (eps !== null && eps <= 0);
      outcome = loss ? { note: "non significatif (résultat net ou BPA ≤ 0)" } : eps === null ? null : a.targetPer * eps;
      break;
    }
    case "pb": {
      const equity = read("balance.equity", "capitaux propres");
      const count = needShares();
      if (equity !== null && equity <= 0) outcome = { note: "non significatif (capitaux propres ≤ 0)" };
      else if (equity !== null && count !== null) outcome = (a.targetPb * equity * 1_000_000) / count;
      break;
    }
    case "ddm": {
      const dps = read("perShare.dps", "dividende par action");
      outcome = dps === null ? null : dps <= 0 ? { note: "non significatif (pas de dividende)" } : gordon(dps, a.costOfEquity, a.growth);
      break;
    }
    case "dcf": {
      const operating = read("cashFlow.operating", "flux d'exploitation");
      const capex = period ? readPeriodField(period, "cashFlow.capex") : null;
      const investing = capex === null ? read("cashFlow.investing", "CAPEX ou flux d'investissement") : null;
      const fcf = operating === null ? null : capex !== null ? operating - Math.abs(capex) : investing !== null ? operating + investing : null;
      if (fcf !== null && fcf <= 0) {
        outcome = { note: "non significatif (free cash flow ≤ 0)" };
      } else if (fcf !== null) {
        const value = discountedCashFlows(fcf, a.costOfEquity, a.growth, a.horizon);
        outcome = typeof value === "number" ? perShareFromEv(value) : value;
      }
      break;
    }
    case "evEbitda":
    case "evEbit": {
      const [path, label, multiple] =
        method === "evEbitda" ? ["income.ebitda", "EBITDA", a.targetEvEbitda] : ["income.operatingIncome", "résultat d'exploitation", a.targetEvEbit];
      const metric = read(path, label);
      outcome = metric === null ? perShareFromEv(null) : metric <= 0 ? { note: `non significatif (${label} ≤ 0)` } : perShareFromEv(multiple * metric);
      break;
    }
  }

  if (outcome !== null && typeof outcome === "object") return { ...base, value: null, gapPct: null, verdict: null, missing: [], note: outcome.note };
  if (outcome === null || !Number.isFinite(outcome)) {
    return { ...base, value: null, gapPct: null, verdict: null, missing: [...new Set(missing)] };
  }
  const value = roundValue(outcome);
  if (value <= 0) {
    // Only an EV-based value turns negative through the debt adjustment; a nil value of the
    // other methods comes from a nil assumption (target multiple at 0).
    const fromDebt = value < 0 && (method === "dcf" || method === "evEbitda" || method === "evEbit");
    const note = fromDebt ? "valeur négative : dette nette supérieure à la valeur d'entreprise" : "non significatif (valeur estimée nulle)";
    return { ...base, value, gapPct: null, verdict: null, missing: [], note };
  }
  const verdict = input.price !== null && input.price > 0 ? verdictFor(value, input.price) : null;
  return { ...base, value, gapPct: verdict?.gapPct ?? null, verdict: verdict?.verdict ?? null, missing: input.price === null ? ["cours"] : [] };
}

/** Results of the grid's methods and their synthesis (mean of the computed values). */
export type ValuationResult = {
  results: MethodResult[];
  /** Mean value per share of the methods that could be computed. */
  synthesis: { value: number; gapPct: number | null; verdict: Verdict | null; count: number } | null;
  /** Assumption problems blocking every discounted method. */
  warnings: string[];
};

/** Runs the given methods (the grid's by default) with the visitor's assumptions. */
export function simulateValuation(input: ValuationInput, assumptions: ValuationAssumptions, methods: ValuationMethod[]): ValuationResult {
  const warnings: string[] = [];
  if (assumptions.costOfEquity <= assumptions.growth && methods.some((m) => m === "ddm" || m === "dcf")) {
    warnings.push("Le taux d'actualisation doit être supérieur à la croissance : DDM et DCF ne sont pas calculés.");
  }
  const results = methods.map((method) => valueWith(method, input, assumptions));
  const values = results.map((r) => r.value).filter((v): v is number => v !== null && v > 0);
  if (values.length === 0) return { results, synthesis: null, warnings };
  const mean = roundValue(values.reduce((a, b) => a + b, 0) / values.length);
  const verdict = input.price !== null && input.price > 0 ? verdictFor(mean, input.price) : null;
  return { results, synthesis: { value: mean, gapPct: verdict?.gapPct ?? null, verdict: verdict?.verdict ?? null, count: values.length }, warnings };
}

/** Enterprise value at the current price (MFCFA): market cap + financial debt − cash; null when unknown. */
export function marketEnterpriseValue(marketCap: number | null, period: ServedFinancialPeriod | null): number | null {
  if (marketCap === null || !period) return null;
  const debt = readPeriodField(period, "balance.financialDebt");
  const cash = readPeriodField(period, "balance.cash");
  return debt === null || cash === null ? null : marketCap + debt - cash;
}
