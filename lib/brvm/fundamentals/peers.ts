import type { FundamentalAnalysis, RatioPosition, SectorAggregates, SectorPeer } from "../types.js";
import { RATIO_DIRECTION } from "./snapshot.js";

/** Known values needed in a sector before a stock is compared with its median. */
export const MIN_SECTOR_VALUES = 3;

/** Median of a list of numbers; null when empty. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Rounds to 2 decimals, like the served ratios. */
function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Sector aggregates of the PER and beta comparators. The sector PER is Σ cap / Σ (cap ÷ PER),
 * i.e. total market cap over total earnings implied by each PER; peers without a market cap or
 * a meaningful PER are left out, never counted as 0.
 */
export function sectorAggregates(peers: SectorPeer[]): SectorAggregates {
  const withPer = peers.filter((p): p is SectorPeer & { per: number } => p.per !== null && p.per > 0);
  const perWeighted = withPer.filter((p): p is SectorPeer & { per: number; marketCap: number } => p.marketCap !== null && p.marketCap > 0);
  const totalCap = perWeighted.reduce((sum, p) => sum + p.marketCap, 0);
  const totalEarnings = perWeighted.reduce((sum, p) => sum + p.marketCap / p.per, 0);

  const withBeta = peers.filter((p): p is SectorPeer & { beta1y: number } => p.beta1y !== null);
  const betaWeighted = withBeta.filter((p): p is SectorPeer & { beta1y: number; marketCap: number } => p.marketCap !== null && p.marketCap > 0);
  const betaCap = betaWeighted.reduce((sum, p) => sum + p.marketCap, 0);

  const medianPer = median(withPer.map((p) => p.per));
  const medianBeta = median(withBeta.map((p) => p.beta1y));
  return {
    per: totalEarnings > 0 ? round2(totalCap / totalEarnings) : null,
    perCount: perWeighted.length,
    medianPer: medianPer === null ? null : round2(medianPer),
    medianBeta: medianBeta === null ? null : round2(medianBeta),
    weightedBeta: betaCap > 0 ? round2(betaWeighted.reduce((sum, p) => sum + p.beta1y * p.marketCap, 0) / betaCap) : null,
    betaCount: withBeta.length,
  };
}

/** Growth rates compared across a sector, next to the ratios (higher is better). */
const GROWTH_RATIOS: Record<string, string> = { revenueCagr: "revenue", netIncomeCagr: "netIncome" };

/** Comparable figures of one stock: ratios of the latest accounts and growth over the history; amounts left out. */
export function comparableRatios(analysis: FundamentalAnalysis): Record<string, number | null> {
  const ratios: Record<string, number | null> = {};
  for (const r of analysis.latest) if (r.unit !== "FCFA" && r.unit !== "MFCFA") ratios[r.id] = r.value;
  for (const [id, line] of Object.entries(GROWTH_RATIOS)) ratios[id] = analysis.history.find((l) => l.id === line)?.cagr.value ?? null;
  return ratios;
}

/**
 * Position of a stock against the median of its sector, ratio by ratio. A ratio known for
 * fewer than MIN_SECTOR_VALUES stocks is left out: its median would say nothing.
 */
export function ratioPositions(own: Record<string, number | null>, sector: readonly Record<string, number | null>[]): Record<string, RatioPosition> {
  const positions: Record<string, RatioPosition> = {};
  for (const [id, value] of Object.entries(own)) {
    if (value === null) continue;
    const known = sector.map((ratios) => ratios[id]).filter((v): v is number => v !== null && v !== undefined);
    if (known.length < MIN_SECTOR_VALUES) continue;
    const middle = round2(median(known)!);
    const direction = id in GROWTH_RATIOS ? 1 : (RATIO_DIRECTION[id] ?? null);
    const side = direction === null ? null : value === middle ? "equal" : (value - middle) * direction > 0 ? "better" : "worse";
    positions[id] = { value, median: middle, count: known.length, side };
  }
  return positions;
}
