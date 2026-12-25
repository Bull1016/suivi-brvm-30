import type { MarketFundamentals, StockData } from "@/lib/brvm/types";

/** One detachment of the calendar. */
export interface CalendarRow {
  stock: StockData;
  exDate: string;
  paymentDate: string | null;
  /** Net amount per share, on the current share base; null when unknown. */
  amount: number | null;
  isUnverified: boolean;
  /** Net amount over the current price, for the last 12 months and the upcoming ones only. */
  yieldPct: number | null;
}

/** Dividend calendar of the index at a given date. */
export interface DividendCalendar {
  /** Not detached yet, or detached and waiting for its payment; next first. */
  upcoming: CalendarRow[];
  /** Detachments of the past, latest first. */
  past: CalendarRow[];
  /** Stocks without any known detachment. */
  unknown: StockData[];
}

/** Builds the calendar from the events of each stock; `today` is an ISO date. */
export function buildDividendCalendar(stocks: readonly StockData[], bySymbol: Record<string, MarketFundamentals>, today: string): DividendCalendar {
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  const rows = stocks.flatMap((stock) =>
    (bySymbol[stock.symbol]?.dividendEvents ?? []).map((e): CalendarRow => {
      const isRecent = e.exDate > yearAgo;
      return {
        stock,
        exDate: e.exDate,
        paymentDate: e.paymentDate ?? null,
        amount: e.netAdjustedAmount,
        isUnverified: e.basisUnverified === true,
        yieldPct: isRecent && e.netAdjustedAmount !== null && stock.currentPrice ? (e.netAdjustedAmount / stock.currentPrice) * 100 : null,
      };
    })
  );
  const isUpcoming = (row: CalendarRow) => row.exDate >= today || (row.paymentDate !== null && row.paymentDate >= today);
  return {
    upcoming: rows.filter(isUpcoming).sort((a, b) => a.exDate.localeCompare(b.exDate)),
    past: rows.filter((row) => !isUpcoming(row)).sort((a, b) => b.exDate.localeCompare(a.exDate)),
    unknown: stocks.filter((s) => !bySymbol[s.symbol]?.dividendEvents.length),
  };
}
