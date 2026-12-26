import type { StockData } from "@/lib/brvm/types";

/** Change of one sector over the last session, among the followed stocks. */
export interface SectorVariation {
  sector: string;
  /** Change in %, weighted by market capitalization; null when no stock has the inputs. */
  variation: number | null;
  /** Stocks behind `variation` (both a session change and a capitalization known). */
  used: number;
  /** Stocks of the sector. */
  total: number;
  up: number;
  down: number;
}

/**
 * Session change of each sector, best first, unknown last. Each stock weighs its capitalization
 * at the previous close (current one ÷ (1 + change)), so the result is the change of the sector's
 * total value. A stock without a change or a capitalization is left out, never counted as 0.
 */
export function sectorVariations(stocks: StockData[]): SectorVariation[] {
  const bySector = new Map<string, StockData[]>();
  for (const stock of stocks) {
    if (stock.sector) bySector.set(stock.sector, [...(bySector.get(stock.sector) ?? []), stock]);
  }
  return [...bySector]
    .map(([sector, members]): SectorVariation => {
      let before = 0;
      let now = 0;
      let used = 0;
      for (const { variation, marketCap } of members) {
        if (variation === null || variation <= -100 || !marketCap) continue;
        before += marketCap / (1 + variation / 100);
        now += marketCap;
        used += 1;
      }
      return {
        sector,
        variation: before > 0 ? (now / before - 1) * 100 : null,
        used,
        total: members.length,
        up: members.filter((s) => (s.variation ?? 0) > 0).length,
        down: members.filter((s) => (s.variation ?? 0) < 0).length,
      };
    })
    .sort((a, b) => (b.variation ?? -Infinity) - (a.variation ?? -Infinity) || a.sector.localeCompare(b.sector, "fr"));
}
