/**
 * Financial ratios, 5-year history and completeness indicator (docs/PLAN_ANALYSE_FONDAMENTALE.md,
 * phase 4; docs/Analyse_Fondamentale.md §4, §5, §7 and §10). Pure functions shared by the
 * server and the front; nothing here is stored.
 *
 * Conventions:
 * - Amounts in MFCFA, per-share amounts in FCFA on the current share base (served periods).
 * - A missing input gives a null ratio with the list of missing fields, never 0.
 * - CAPEX, cost of sales and cost of risk are read as positive amounts (absolute value).
 * - FCF = operating cash flow − CAPEX, or operating + investing cash flow without CAPEX.
 */
import type {
  CompletenessItem,
  CompletenessStatus,
  FundamentalAnalysis,
  HistoryLine,
  MarketProfile,
  PeriodRatios,
  QualitativeProfile,
  RatioUnit,
  RatioValue,
  ServedFinancialPeriod,
} from "../types.js";
import { readPeriodField } from "./manual.js";
import { defaultAssumptions, gridMethods, simulateValuation } from "./valuation.js";

/** Inputs of one ratio computation: an annual period and the market data of the stock. */
export type RatioContext = {
  period: ServedFinancialPeriod;
  sharesOutstanding: number | null;
  /** Current price; only market ratios use it. */
  price: number | null;
};

/** Reads the inputs of one ratio and records the names of those that are missing. */
class Inputs {
  readonly missing: string[] = [];
  constructor(private readonly ctx: RatioContext) {}

  /** Reads a period field without recording it when missing. */
  optional(path: string): number | null {
    const value = readPeriodField(this.ctx.period, path);
    return value !== null && Number.isFinite(value) ? value : null;
  }

  /** Reads a required period field ("income.netIncome"), recording it when missing. */
  field(path: string): number | null {
    const value = this.optional(path);
    if (value === null) this.missing.push(path);
    return value;
  }

  /** Reads a required market input (positive), recording it when missing. */
  market(name: "sharesOutstanding" | "price"): number | null {
    const value = name === "price" ? this.ctx.price : this.ctx.sharesOutstanding;
    if (value === null || !Number.isFinite(value) || value <= 0) {
      this.missing.push(name === "price" ? "currentPrice" : "market.sharesOutstanding");
      return null;
    }
    return value;
  }
}

/** Result of a formula: a value (null when inputs are missing) or why it is not meaningful. */
type Computed = number | null | { note: string };

/** Definition of one ratio. */
type RatioDefinition = {
  id: string;
  label: string;
  unit: RatioUnit;
  /** Uses the current price: computed for the latest period only. */
  market?: boolean;
  compute: (inputs: Inputs) => Computed;
};

/** a / b × scale; null when an input is missing or the divisor is 0. */
function ratio(a: number | null, b: number | null, scale = 1): number | null {
  if (a === null || b === null || b === 0) return null;
  return (a / b) * scale;
}

/** Absolute value of a nullable amount. */
function abs(value: number | null): number | null {
  return value === null ? null : Math.abs(value);
}

/** EPS of the period: stored (current base), else net income / shares outstanding. */
function epsOf(i: Inputs): number | null {
  const stored = i.optional("perShare.eps");
  if (stored !== null) return stored;
  return ratio(i.field("income.netIncome"), i.market("sharesOutstanding"), 1_000_000);
}

/** Note returned when a divisor that must be positive is not. */
const notMeaningful = (what: string) => ({ note: `non significatif (${what} ≤ 0)` });

/** Every ratio, common base first, then grid-specific ones (plan §3). */
export const RATIO_DEFINITIONS: readonly RatioDefinition[] = [
  { id: "netMargin", label: "Marge nette", unit: "%", compute: (i) => ratio(i.field("income.netIncome"), i.field("income.revenue"), 100) },
  {
    id: "operatingMargin",
    label: "Marge opérationnelle",
    unit: "%",
    compute: (i) => ratio(i.field("income.operatingIncome"), i.field("income.revenue"), 100),
  },
  {
    id: "grossMargin",
    label: "Marge brute",
    unit: "%",
    compute: (i) => {
      const revenue = i.field("income.revenue");
      const cost = abs(i.field("income.costOfSales"));
      return revenue === null || cost === null ? null : ratio(revenue - cost, revenue, 100);
    },
  },
  { id: "ebitdaMargin", label: "Marge d'EBITDA", unit: "%", compute: (i) => ratio(i.field("income.ebitda"), i.field("income.revenue"), 100) },
  {
    id: "roe",
    label: "ROE",
    unit: "%",
    compute: (i) => {
      const netIncome = i.field("income.netIncome");
      const equity = i.field("balance.equity");
      return equity !== null && equity <= 0 ? notMeaningful("capitaux propres") : ratio(netIncome, equity, 100);
    },
  },
  { id: "roa", label: "ROA", unit: "%", compute: (i) => ratio(i.field("income.netIncome"), i.field("balance.totalAssets"), 100) },
  {
    id: "gearing",
    label: "Endettement (dettes financières / capitaux propres)",
    unit: "x",
    compute: (i) => {
      const debt = i.field("balance.financialDebt");
      const equity = i.field("balance.equity");
      return equity !== null && equity <= 0 ? notMeaningful("capitaux propres") : ratio(debt, equity);
    },
  },
  {
    id: "netDebtToEbitda",
    label: "Dette nette / EBITDA",
    unit: "x",
    compute: (i) => {
      const debt = i.field("balance.financialDebt");
      const cash = i.field("balance.cash");
      const ebitda = i.field("income.ebitda");
      if (ebitda !== null && ebitda <= 0) return notMeaningful("EBITDA");
      return debt === null || cash === null ? null : ratio(debt - cash, ebitda);
    },
  },
  {
    id: "currentRatio",
    label: "Liquidité générale",
    unit: "x",
    compute: (i) => ratio(i.field("balance.currentAssets"), i.field("balance.currentLiabilities")),
  },
  { id: "eps", label: "BPA", unit: "FCFA", compute: (i) => epsOf(i) },
  {
    id: "fcf",
    label: "Free cash flow",
    unit: "MFCFA",
    compute: (i) => {
      const operating = i.field("cashFlow.operating");
      const capex = i.optional("cashFlow.capex");
      if (capex !== null) return operating === null ? null : operating - Math.abs(capex);
      const investing = i.field("cashFlow.investing");
      return operating === null || investing === null ? null : operating + investing;
    },
  },
  {
    id: "capexToRevenue",
    label: "CAPEX / CA",
    unit: "%",
    compute: (i) => ratio(abs(i.field("cashFlow.capex")), i.field("income.revenue"), 100),
  },
  {
    id: "payout",
    label: "Taux de distribution",
    unit: "%",
    compute: (i) => {
      const dps = i.field("perShare.dps");
      const eps = epsOf(i);
      return eps !== null && eps <= 0 ? notMeaningful("bénéfice") : ratio(dps, eps, 100);
    },
  },
  {
    id: "retainedEarnings",
    label: "Bénéfices non distribués",
    unit: "MFCFA",
    compute: (i) => {
      const netIncome = i.field("income.netIncome");
      const dps = i.field("perShare.dps");
      const shares = i.market("sharesOutstanding");
      return netIncome === null || dps === null || shares === null ? null : netIncome - (dps * shares) / 1_000_000;
    },
  },
  {
    id: "per",
    label: "PER",
    unit: "x",
    market: true,
    compute: (i) => {
      const netIncome = i.optional("income.netIncome");
      const eps = epsOf(i);
      const price = i.market("price");
      if ((netIncome !== null && netIncome <= 0) || (eps !== null && eps <= 0)) return notMeaningful("résultat net");
      return ratio(price, eps);
    },
  },
  {
    id: "pb",
    label: "P/B (cours / actif net par action)",
    unit: "x",
    market: true,
    compute: (i) => {
      const equity = i.field("balance.equity");
      const shares = i.market("sharesOutstanding");
      const price = i.market("price");
      if (equity !== null && equity <= 0) return notMeaningful("capitaux propres");
      return ratio(price, ratio(equity, shares, 1_000_000));
    },
  },
  {
    id: "dividendYield",
    label: "Rendement du dividende",
    unit: "%",
    market: true,
    compute: (i) => ratio(i.field("perShare.dps"), i.market("price"), 100),
  },
  // Services Financiers
  {
    id: "costIncome",
    label: "Coefficient d'exploitation",
    unit: "%",
    compute: (i) => ratio(i.field("sector.operatingExpenses"), i.field("income.revenue"), 100),
  },
  {
    id: "costOfRiskRatio",
    label: "Coût du risque / encours de crédits",
    unit: "%",
    compute: (i) => ratio(abs(i.field("sector.costOfRisk")), i.field("sector.loans"), 100),
  },
  { id: "loansToDeposits", label: "Crédits / dépôts", unit: "%", compute: (i) => ratio(i.field("sector.loans"), i.field("sector.customerDeposits"), 100) },
  {
    id: "nplRatio",
    label: "Taux de créances en souffrance",
    unit: "%",
    compute: (i) => ratio(i.field("sector.nonPerformingLoans"), i.field("sector.loans"), 100),
  },
  { id: "solvencyRatio", label: "Ratio de solvabilité", unit: "%", compute: (i) => i.field("sector.solvencyRatio") },
  // Other grids
  {
    id: "collectionPeriod",
    label: "Délai de recouvrement",
    unit: "jours",
    compute: (i) => ratio(i.field("balance.receivables"), i.field("income.revenue"), 365),
  },
  {
    id: "stateReceivablesDays",
    label: "Créances sur l'État (jours de CA)",
    unit: "jours",
    compute: (i) => ratio(i.field("sector.stateReceivables"), i.field("income.revenue"), 365),
  },
  {
    id: "inventoryTurnover",
    label: "Rotation des stocks",
    unit: "x",
    compute: (i) => ratio(abs(i.field("income.costOfSales")), i.field("balance.inventories")),
  },
  {
    id: "workingCapitalDays",
    label: "BFR en jours de CA",
    unit: "jours",
    compute: (i) => ratio(i.field("sector.workingCapital"), i.field("income.revenue"), 365),
  },
];

/** Common ratios shown for every non-bank grid, after the grid's highlighted ones. */
const COMMON_RATIOS = [
  "netMargin",
  "operatingMargin",
  "grossMargin",
  "ebitdaMargin",
  "roe",
  "roa",
  "gearing",
  "netDebtToEbitda",
  "currentRatio",
  "eps",
  "per",
  "pb",
  "fcf",
  "capexToRevenue",
  "dividendYield",
  "payout",
  "retainedEarnings",
];

/**
 * Ratios of each grid, highlighted ones first (plan §3, D19). Ratios that are not meaningful
 * for a grid are left out (industrial margins, current ratio, gearing and FCF for a bank).
 */
const GRID_RATIOS: Record<string, string[]> = {
  "Services Financiers": [
    "roe",
    "costIncome",
    "costOfRiskRatio",
    "loansToDeposits",
    "nplRatio",
    "solvencyRatio",
    "netMargin",
    "roa",
    "eps",
    "per",
    "pb",
    "dividendYield",
    "payout",
    "retainedEarnings",
  ],
  Télécommunications: ["ebitdaMargin", "capexToRevenue", "fcf", "netDebtToEbitda"],
  "Services Publics": ["ebitdaMargin", "fcf", "collectionPeriod", "stateReceivablesDays", "gearing"],
  "Consommation de Base": ["grossMargin", "operatingMargin", "inventoryTurnover", "fcf", "workingCapitalDays"],
  "Consommation Discrétionnaire": ["grossMargin", "operatingMargin", "netMargin", "workingCapitalDays", "currentRatio"],
  Industriels: ["ebitdaMargin", "gearing", "fcf", "workingCapitalDays"],
  Énergie: ["grossMargin", "inventoryTurnover", "fcf", "dividendYield", "workingCapitalDays"],
};

/** Ratio ids of a grid, in display order (banks: their own list only). */
export function gridRatioIds(grid: string): string[] {
  const own = GRID_RATIOS[grid] ?? [];
  if (grid === "Services Financiers") return own;
  return [...own, ...COMMON_RATIOS.filter((id) => !own.includes(id))];
}

/** Rounds a ratio for display stability (2 decimals; amounts in MFCFA to the unit). */
function roundRatio(value: number, unit: RatioUnit): number {
  const factor = unit === "MFCFA" ? 1 : 100;
  return Math.round(value * factor) / factor;
}

/** Computes one ratio. */
function computeRatio(definition: RatioDefinition, ctx: RatioContext): RatioValue {
  const inputs = new Inputs(ctx);
  const result = definition.compute(inputs);
  const base = { id: definition.id, label: definition.label, unit: definition.unit };
  if (result !== null && typeof result === "object") return { ...base, value: null, missing: [], note: result.note };
  if (result === null || !Number.isFinite(result)) {
    const missing = [...new Set(inputs.missing)];
    return missing.length > 0 ? { ...base, value: null, missing } : { ...base, value: null, missing: [], note: "non calculable (diviseur nul)" };
  }
  return { ...base, value: roundRatio(result, definition.unit), missing: [] };
}

/** Ratios of one period for a grid; market ratios only when `withMarket` is set. */
export function computeRatios(grid: string, ctx: RatioContext, { withMarket = true }: { withMarket?: boolean } = {}): RatioValue[] {
  const byId = new Map(RATIO_DEFINITIONS.map((d) => [d.id, d]));
  return gridRatioIds(grid)
    .map((id) => byId.get(id))
    .filter((d): d is RatioDefinition => d !== undefined && (withMarket || !d.market))
    .map((d) => computeRatio(d, ctx));
}

/** Annual periods holding at least one value, newest first. */
function annualPeriods(financials: readonly ServedFinancialPeriod[]): ServedFinancialPeriod[] {
  return financials
    .filter((p) => p.period === "FY" && Object.keys(p.fieldSources).length > 0)
    .sort((a, b) => b.year - a.year);
}

/** Lines of the 5-year history (§5). */
const HISTORY_LINES: { id: string; label: string; unit: RatioUnit; path?: string; ratio?: string }[] = [
  { id: "revenue", label: "Chiffre d'affaires", unit: "MFCFA", path: "income.revenue" },
  { id: "operatingIncome", label: "Résultat d'exploitation", unit: "MFCFA", path: "income.operatingIncome" },
  { id: "netIncome", label: "Résultat net", unit: "MFCFA", path: "income.netIncome" },
  { id: "equity", label: "Capitaux propres", unit: "MFCFA", path: "balance.equity" },
  { id: "financialDebt", label: "Dettes financières", unit: "MFCFA", path: "balance.financialDebt" },
  { id: "cash", label: "Trésorerie", unit: "MFCFA", path: "balance.cash" },
  // Same definition as the snapshot: stored EPS first, else net income / shares outstanding.
  { id: "eps", label: "BPA", unit: "FCFA", ratio: "eps" },
  { id: "dps", label: "Dividende par action", unit: "FCFA", path: "perShare.dps" },
  { id: "roe", label: "ROE", unit: "%", ratio: "roe" },
];

/** Growth in % between two values; null when the base is not positive or a value is missing. */
export function growthRate(previous: number | null, current: number | null): number | null {
  if (previous === null || current === null || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 10_000) / 100;
}

/**
 * Compound annual growth rate in % between the oldest and the newest value of a series
 * (consecutive years or not). Not meaningful when the first value is not positive or the
 * last one is negative.
 */
export function cagr(values: readonly { year: number; value: number | null }[]): RatioValue {
  const base = { id: "cagr", label: "TCAM", unit: "%" as RatioUnit };
  const known = values.filter((v): v is { year: number; value: number } => v.value !== null).sort((a, b) => a.year - b.year);
  if (known.length < 2) return { ...base, value: null, missing: ["au moins deux exercices"] };
  const first = known[0];
  const last = known[known.length - 1];
  const years = last.year - first.year;
  if (first.value <= 0 || last.value < 0) return { ...base, value: null, missing: [], note: "non significatif (valeur de départ ≤ 0 ou valeur finale < 0)" };
  const rate = (Math.pow(last.value / first.value, 1 / years) - 1) * 100;
  return { ...base, label: `TCAM ${first.year}–${last.year}`, value: Math.round(rate * 100) / 100, missing: [] };
}

/** Builds the 5-year history of the annual periods (oldest first). */
export function buildHistory(periods: readonly ServedFinancialPeriod[], sharesOutstanding: number | null): HistoryLine[] {
  const years = [...periods].sort((a, b) => a.year - b.year).slice(-5);
  return HISTORY_LINES.map((line) => {
    const values = years.map((period) => {
      if (line.path) return { year: period.year, value: readPeriodField(period, line.path) };
      const definition = RATIO_DEFINITIONS.find((d) => d.id === line.ratio);
      return { year: period.year, value: definition ? computeRatio(definition, { period, sharesOutstanding, price: null }).value : null };
    });
    // Year-on-year growth only between consecutive fiscal years; the CAGR keeps the real span.
    const growth = values
      .slice(1)
      .map((v, index) => ({ year: v.year, value: v.year - values[index].year === 1 ? growthRate(values[index].value, v.value) : null }));
    return { id: line.id, label: line.label, unit: line.unit, values, growth, cagr: cagr(values) };
  });
}

/** Status from a count of years with data, out of 5. */
function yearsStatus(count: number): CompletenessStatus {
  return count >= 5 ? "complete" : count > 0 ? "partial" : "missing";
}

/** Status from a list of conditions: all, some or none met. */
function allSome(conditions: boolean[]): CompletenessStatus {
  const met = conditions.filter(Boolean).length;
  return met === conditions.length ? "complete" : met > 0 ? "partial" : "missing";
}

/** Inputs of the completeness indicator. */
export type CompletenessInput = {
  grid: string;
  price: number | null;
  marketCap: number | null;
  market: MarketProfile | null;
  annual: readonly ServedFinancialPeriod[];
  latestRatios: readonly RatioValue[];
  qualitative: QualitativeProfile | null;
};

/** Completeness of the §10 checklist (15 items), from the data actually available. */
export function buildCompleteness(input: CompletenessInput): { items: CompletenessItem[]; score: number } {
  const { annual, market, qualitative } = input;
  const countYears = (...paths: string[]) => annual.slice(0, 5).filter((p) => paths.every((path) => readPeriodField(p, path) !== null)).length;
  const latest = annual[0];
  const ratioKnown = (id: string) => input.latestRatios.some((r) => r.id === id && r.value !== null);
  const text = (value: string | null | undefined) => typeof value === "string" && value.trim().length > 0;

  const items: CompletenessItem[] = [
    {
      id: 1,
      label: "Présentation et activités de l'entreprise",
      priority: "indispensable",
      status: text(qualitative?.identity.activities) ? "complete" : "missing",
      detail: "Profil qualitatif validé (phase 6).",
    },
    {
      id: 2,
      label: "Secteur et principaux concurrents",
      priority: "indispensable",
      status: text(qualitative?.identity.competitors) ? "complete" : "partial",
      detail: `Secteur : ${input.grid} ; concurrents : profil qualitatif validé.`,
    },
    {
      id: 3,
      label: "Actionnaires et gouvernance",
      priority: "importante",
      status: allSome([(market?.shareholders.length ?? 0) > 0, text(market?.executives)]),
      detail: "Fiche Société Sika : actionnaires et dirigeants.",
    },
    {
      id: 4,
      label: "Cours actuel et capitalisation boursière",
      priority: "indispensable",
      status: allSome([input.price !== null, input.marketCap !== null]),
      detail: "Cours Sika × nombre de titres.",
    },
    {
      id: 5,
      label: "Nombre d'actions et flottant",
      priority: "indispensable",
      status: allSome([market?.sharesOutstanding != null, market?.floatPct != null]),
      detail: "Fiche Société Sika.",
    },
    {
      id: 6,
      label: "Chiffre d'affaires sur 5 ans",
      priority: "indispensable",
      status: yearsStatus(countYears("income.revenue")),
      detail: `${countYears("income.revenue")} exercice(s) sur 5.`,
    },
    {
      id: 7,
      label: "Résultat net sur 5 ans",
      priority: "indispensable",
      status: yearsStatus(countYears("income.netIncome")),
      detail: `${countYears("income.netIncome")} exercice(s) sur 5.`,
    },
    {
      id: 8,
      label: "Bilan sur 5 ans",
      priority: "indispensable",
      status: yearsStatus(countYears("balance.totalAssets", "balance.equity")),
      detail: `${countYears("balance.totalAssets", "balance.equity")} exercice(s) sur 5 avec total actif et capitaux propres.`,
    },
    {
      id: 9,
      label: "Tableau des flux de trésorerie",
      priority: "indispensable",
      status: yearsStatus(countYears("cashFlow.operating")),
      detail: `${countYears("cashFlow.operating")} exercice(s) sur 5 avec le flux d'exploitation.`,
    },
    {
      id: 10,
      label: "Dettes et trésorerie",
      priority: "indispensable",
      status: latest ? allSome([readPeriodField(latest, "balance.financialDebt") !== null, readPeriodField(latest, "balance.cash") !== null]) : "missing",
      detail: latest ? `Dernier exercice (${latest.year}).` : "Aucun exercice.",
    },
    {
      id: 11,
      label: "Historique des dividendes",
      priority: "importante",
      status: yearsStatus(countYears("perShare.dps")),
      detail: `${countYears("perShare.dps")} exercice(s) sur 5.`,
    },
    {
      id: 12,
      label: "BPA, ROE, ROA et marges",
      priority: "indispensable",
      status: allSome(["eps", "roe", "roa", "netMargin"].map(ratioKnown)),
      detail: "Ratios du dernier exercice.",
    },
    {
      id: 13,
      label: "Investissements et perspectives",
      priority: "importante",
      status: text(qualitative?.strategy.investments) ? "complete" : "missing",
      detail: "Profil qualitatif validé (phase 6).",
    },
    {
      id: 14,
      label: "Risques économiques et sectoriels",
      priority: "indispensable",
      status: text(qualitative?.strategy.risks) ? "complete" : "missing",
      detail: "Profil qualitatif validé (phase 6).",
    },
    valuationItem(input),
  ];
  const counted = items.filter((item) => item.status !== "later");
  const points = counted.reduce((sum, item) => sum + (item.status === "complete" ? 1 : item.status === "partial" ? 0.5 : 0), 0);
  const score = counted.length === 0 ? 0 : Math.round((points / counted.length) * 100);
  return { items, score };
}

/** Checklist item 15: methods of the grid computable with the default assumptions (phase 7). */
function valuationItem(input: CompletenessInput): CompletenessItem {
  const methods = gridMethods(input.grid);
  const { results } = simulateValuation(
    { price: input.price, sharesOutstanding: input.market?.sharesOutstanding ?? null, period: input.annual[0] ?? null },
    defaultAssumptions(input.grid),
    methods
  );
  const computed = results.filter((r) => r.value !== null && r.value > 0).length;
  return {
    id: 15,
    label: "Valorisation de l'action",
    priority: "indispensable",
    status: computed === methods.length ? "complete" : computed > 0 ? "partial" : "missing",
    detail: `${computed} méthode(s) de la grille calculable(s) sur ${methods.length} (simulateur).`,
  };
}

/** Inputs of the analysis of one stock. */
export type AnalysisInput = {
  grid: string;
  price: number | null;
  marketCap: number | null;
  market: MarketProfile | null;
  financials: readonly ServedFinancialPeriod[];
  qualitative: QualitativeProfile | null;
};

/** Ratios of every annual period, history and completeness of one stock. */
export function analyzeFundamentals(input: AnalysisInput): FundamentalAnalysis {
  const shares = input.market?.sharesOutstanding ?? null;
  const annual = annualPeriods(input.financials);
  const latestPeriod = annual[0];
  const latest = latestPeriod ? computeRatios(input.grid, { period: latestPeriod, sharesOutstanding: shares, price: input.price }) : [];
  const byYear: PeriodRatios[] = annual.map((period) => ({
    year: period.year,
    ratios: computeRatios(input.grid, { period, sharesOutstanding: shares, price: null }, { withMarket: false }),
  }));
  return {
    latestYear: latestPeriod?.year ?? null,
    latest,
    byYear,
    history: buildHistory(annual, shares),
    completeness: buildCompleteness({
      grid: input.grid,
      price: input.price,
      marketCap: input.marketCap,
      market: input.market,
      annual,
      latestRatios: latest,
      qualitative: input.qualitative,
    }),
  };
}
