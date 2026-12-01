import { useCallback, useMemo, useState } from "react";
import type { StockData } from "@/lib/brvm/types";

/** Maximum number of stocks compared side by side (FEAT-11). */
export const MAX_COMPARED = 3;
/** Minimum number of stocks needed to open the comparison. */
export const MIN_TO_COMPARE = 2;

/**
 * Stocks selected for comparison. The selection lives in memory only (lost on reload)
 * and keeps the latest data of each stock; a stock that left `stocks` is dropped.
 */
export function useComparison(stocks: StockData[]) {
  const [symbols, setSymbols] = useState<string[]>([]);

  const compared = useMemo(
    () =>
      symbols
        .map((symbol) => stocks.find((s) => s.symbol === symbol))
        .filter((s): s is StockData => s !== undefined),
    [symbols, stocks]
  );

  const add = useCallback((symbol: string) => {
    setSymbols((current) =>
      current.includes(symbol) || current.length >= MAX_COMPARED ? current : [...current, symbol]
    );
  }, []);

  const remove = useCallback((symbol: string) => {
    setSymbols((current) => current.filter((s) => s !== symbol));
  }, []);

  const clear = useCallback(() => setSymbols([]), []);

  const isCompared = useCallback((symbol: string) => compared.some((s) => s.symbol === symbol), [compared]);

  return {
    compared,
    add,
    remove,
    clear,
    isCompared,
    isFull: compared.length >= MAX_COMPARED,
    canCompare: compared.length >= MIN_TO_COMPARE,
  };
}
