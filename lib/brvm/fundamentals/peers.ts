import type { SectorAggregates, SectorPeer } from "../types.js";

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
