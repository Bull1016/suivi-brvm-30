import { useMemo } from "react";
import { continuousSessions } from "@/lib/brvm/history";
import type { PricePoint } from "@/lib/brvm/types";
import { useMarketFundamentals } from "./useMarketFundamentals";
import { usePriceHistories } from "./usePriceHistories";

/** Index the simulated plan is compared with. */
const REFERENCE = "BRVM30";

/** Closes and dividend events needed to simulate `symbols`, loaded as stocks are chosen. */
export function useSimulatorData(symbols: string[]) {
  const states = usePriceHistories([...symbols, REFERENCE], symbols.length > 0);
  const market = useMarketFundamentals(symbols.length > 0);
  const key = symbols.join(",");
  const histories = useMemo<Record<string, readonly PricePoint[]>>(
    () =>
      Object.fromEntries(
        (key ? key.split(",") : []).map((symbol) => {
          const state = states[symbol];
          return [symbol, state?.status === "ready" ? continuousSessions(state.data.points) : []];
        })
      ),
    [key, states]
  );
  const reference = states[REFERENCE];
  return {
    histories,
    index: useMemo<readonly PricePoint[]>(() => (reference?.status === "ready" ? reference.data.points : []), [reference]),
    events: market.bySymbol,
    isLoading: symbols.length > 0 && (market.isLoading || [...symbols, REFERENCE].some((code) => !states[code] || states[code].status === "loading")),
    /** Stocks whose closes could not be read. */
    failed: symbols.filter((symbol) => states[symbol]?.status === "error"),
    dividendsError: market.error,
    retryDividends: market.retry,
  };
}
