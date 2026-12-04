/**
 * Fundamental snapshot (docs/PLAN_ANALYSE_FONDAMENTALE.md, phase 8): the input of the future
 * opportunity score. One flat, versioned record per stock, built from the served data, and a
 * per-grid normalization of the ratios. No score is computed nor displayed in V1.
 */
import type { CompletenessStatus, FundamentalsResponse } from "../types.js";
import { defaultAssumptions, gridMethods, simulateValuation } from "./valuation.js";

/** Version of the snapshot format; bump it when a field changes meaning. */
export const SNAPSHOT_VERSION = 1;

/**
 * Direction of each comparable ratio: 1 = higher is better, -1 = lower is better. Amounts
 * (EPS, FCF, retained earnings) are left out: they cannot be compared between companies;
 * the FCF yield replaces FCF. Ratios without a clear direction (payout, CAPEX / revenue,
 * loans / deposits) are kept raw but not normalized.
 */
export const RATIO_DIRECTION: Readonly<Record<string, 1 | -1>> = {
  netMargin: 1,
  operatingMargin: 1,
  grossMargin: 1,
  ebitdaMargin: 1,
  roe: 1,
  roa: 1,
  gearing: -1,
  netDebtToEbitda: -1,
  currentRatio: 1,
  per: -1,
  pb: -1,
  dividendYield: 1,
  fcfYield: 1,
  costIncome: -1,
  costOfRiskRatio: -1,
  nplRatio: -1,
  solvencyRatio: 1,
  collectionPeriod: -1,
  stateReceivablesDays: -1,
  inventoryTurnover: 1,
  workingCapitalDays: -1,
};

/** Trend of one history line over the latest 5 years. */
export type SnapshotTrend = {
  cagr: number | null;
  lastGrowth: number | null;
  /** Years with growth > 0 and < 0, among the computable year-on-year changes. */
  upYears: number;
  downYears: number;
};

/** Snapshot of one stock. */
export type FundamentalSnapshot = {
  version: number;
  symbol: string;
  grid: string;
  asOf: string;
  latestYear: number | null;
  price: number | null;
  marketCap: number | null;
  /** Ratios of the latest year in their display unit (%, x, days); null when not available. */
  ratios: Record<string, number | null>;
  trends: Record<"revenue" | "netIncome" | "eps" | "dps" | "equity", SnapshotTrend>;
  dividends: { paidYears: number; observedYears: number };
  valuation: { methodsComputed: number; methodsTotal: number; synthesisGapPct: number | null };
  completeness: { score: number; statuses: Record<number, CompletenessStatus>; missingEssentials: number[] };
  dataQuality: { unverifiedDividendEvents: number; sikaDiscrepancies: number; unknownScopes: number; hasValidatedProfile: boolean };
  /** Ratios ranked within the grid (see normalizeSnapshots); set when all stocks are built together. */
  normalized?: Record<string, number | null>;
};

const TREND_LINES = ["revenue", "netIncome", "eps", "dps", "equity"] as const;

/** Builds the snapshot of one stock from its served fundamentals (default valuation assumptions). */
export function buildFundamentalSnapshot(data: FundamentalsResponse, asOf: string): FundamentalSnapshot {
  const { analysis } = data;
  const ratios: Record<string, number | null> = {};
  for (const r of analysis.latest) ratios[r.id] = r.value;
  const fcf = ratios.fcf ?? null;
  ratios.fcfYield = fcf !== null && data.marketCap !== null && data.marketCap > 0 ? Math.round((fcf / data.marketCap) * 10_000) / 100 : null;

  const trends = Object.fromEntries(
    TREND_LINES.map((id) => {
      const line = analysis.history.find((l) => l.id === id);
      const growth = (line?.growth ?? []).map((g) => g.value).filter((v): v is number => v !== null);
      const trend: SnapshotTrend = {
        cagr: line?.cagr.value ?? null,
        lastGrowth: line?.growth.at(-1)?.value ?? null,
        upYears: growth.filter((v) => v > 0).length,
        downYears: growth.filter((v) => v < 0).length,
      };
      return [id, trend];
    })
  ) as FundamentalSnapshot["trends"];

  const dps = analysis.history.find((l) => l.id === "dps")?.values ?? [];
  const observed = dps.filter((v) => v.value !== null);

  const latestPeriod = data.financials.find((p) => p.period === "FY" && p.year === analysis.latestYear) ?? null;
  const methods = gridMethods(data.grid);
  const simulation = simulateValuation(
    { price: data.currentPrice, sharesOutstanding: data.market?.sharesOutstanding ?? null, period: latestPeriod },
    defaultAssumptions(data.grid),
    methods
  );

  const items = analysis.completeness.items;
  return {
    version: SNAPSHOT_VERSION,
    symbol: data.symbol,
    grid: data.grid,
    asOf,
    latestYear: analysis.latestYear,
    price: data.currentPrice,
    marketCap: data.marketCap,
    ratios,
    trends,
    dividends: { paidYears: observed.filter((v) => (v.value ?? 0) > 0).length, observedYears: observed.length },
    valuation: {
      methodsComputed: simulation.results.filter((r) => r.value !== null && r.value > 0).length,
      methodsTotal: methods.length,
      synthesisGapPct: simulation.synthesis?.gapPct ?? null,
    },
    completeness: {
      score: analysis.completeness.score,
      statuses: Object.fromEntries(items.map((i) => [i.id, i.status])),
      missingEssentials: items.filter((i) => i.priority === "indispensable" && i.status === "missing").map((i) => i.id),
    },
    dataQuality: {
      unverifiedDividendEvents: data.dividendEvents.filter((e) => e.basisUnverified).length,
      sikaDiscrepancies: data.financials.reduce((n, p) => n + Object.keys(p.discrepancies ?? {}).length, 0),
      unknownScopes: data.financials.filter((p) => p.scope === "unknown").length,
      hasValidatedProfile: data.qualitative !== null,
    },
  };
}

/**
 * Normalizes the directed ratios within each grid: percentile rank in [0, 1], 1 being the best
 * value of the grid (ties share their mean rank, a single value gets 0.5, a missing one null).
 * Returns, per symbol, the normalized ratios.
 */
export function normalizeSnapshots(snapshots: readonly FundamentalSnapshot[]): Map<string, Record<string, number | null>> {
  const result = new Map<string, Record<string, number | null>>(snapshots.map((s) => [s.symbol, {}]));
  const grids = new Map<string, FundamentalSnapshot[]>();
  for (const s of snapshots) grids.set(s.grid, [...(grids.get(s.grid) ?? []), s]);

  for (const members of grids.values()) {
    for (const [ratio, direction] of Object.entries(RATIO_DIRECTION)) {
      const known = members
        .map((s) => ({ symbol: s.symbol, value: s.ratios[ratio] ?? null }))
        .filter((x): x is { symbol: string; value: number } => x.value !== null && Number.isFinite(x.value));
      for (const s of members) result.get(s.symbol)![ratio] = null;
      if (known.length === 0) continue;
      if (known.length === 1) {
        result.get(known[0].symbol)![ratio] = 0.5;
        continue;
      }
      const sorted = [...known].sort((a, b) => direction * (a.value - b.value));
      for (const item of known) {
        const positions = sorted.map((x, i) => (x.value === item.value ? i : -1)).filter((i) => i >= 0);
        const meanPosition = positions.reduce((a, b) => a + b, 0) / positions.length;
        result.get(item.symbol)![ratio] = Math.round((meanPosition / (sorted.length - 1)) * 1000) / 1000;
      }
    }
  }
  return result;
}
