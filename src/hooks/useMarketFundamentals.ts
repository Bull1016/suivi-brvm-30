import { useMemo, useState } from "react";
import type { MarketFundamentals, MarketFundamentalsResponse } from "@/lib/brvm/types";
import { useApiResource } from "./useApiResource";

/**
 * Ratios and dividend events of the 30 stocks, loaded the first time they are `needed` (a
 * ratio filter or the dividend calendar), then kept.
 */
export function useMarketFundamentals(needed: boolean) {
  const [wasNeeded, setWasNeeded] = useState(needed);
  if (needed && !wasNeeded) setWasNeeded(true);
  const { data, error, isLoading, retry } = useApiResource<MarketFundamentalsResponse>(
    needed || wasNeeded ? "/api/brvm30/fundamentals/ALL?view=market" : null,
    "Chargement des ratios et des dividendes impossible."
  );
  const bySymbol = useMemo(
    () => (data ? Object.fromEntries(data.stocks.map((s) => [s.symbol, s])) as Record<string, MarketFundamentals> : null),
    [data]
  );
  return { bySymbol, error, isLoading, retry };
}
