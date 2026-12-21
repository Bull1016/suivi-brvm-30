import { useCallback, useEffect, useMemo, useState } from "react";
import type { StockData } from "@/lib/brvm/types";

/** Maximum number of stocks compared side by side (FEAT-11). */
export const MAX_COMPARED = 3;
/** Minimum number of stocks needed to open the comparison. */
export const MIN_TO_COMPARE = 2;

/** sessionStorage key of the selection: it follows the visitor from the table to a stock page. */
export const COMPARISON_STORAGE_KEY = "brvm:comparison";

/** Reads the stored selection; anything unreadable gives an empty selection. */
function readStoredSymbols(): string[] {
  try {
    const raw = window.sessionStorage.getItem(COMPARISON_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((s): s is string => typeof s === "string").slice(0, MAX_COMPARED)
      : [];
  } catch {
    return [];
  }
}

/**
 * Stocks selected for comparison. The selection is kept for the browser tab (sessionStorage),
 * so it survives the page change between the table and /action/<SYMB>, and keeps the latest
 * data of each stock; a stock missing from `stocks` is not shown.
 */
export function useComparison(stocks: StockData[]) {
  const [symbols, setSymbols] = useState<string[]>(readStoredSymbols);

  useEffect(() => {
    try {
      window.sessionStorage.setItem(COMPARISON_STORAGE_KEY, JSON.stringify(symbols));
    } catch {
      // Storage unavailable (private mode, quota): the selection stays in memory.
    }
  }, [symbols]);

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
