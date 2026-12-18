import { useEffect, useState } from "react";
import type { SectorPeersResponse } from "@/lib/brvm/types";
import { apiErrorMessage } from "../utils/api";
import { isAbortError } from "../utils/abort";

/**
 * Loads GET /api/brvm30/fundamentals/:symbol?view=peers once `enabled` (the first time a comparator opens),
 * then keeps the result for that symbol. A new symbol or an unmount aborts the request in flight.
 */
export function useSectorPeers(symbol: string, enabled: boolean) {
  const [data, setData] = useState<SectorPeersResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const loaded = data?.symbol === symbol.toUpperCase();
  useEffect(() => {
    if (!enabled || loaded) return;
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/brvm30/fundamentals/${encodeURIComponent(symbol)}?view=peers`, { signal: controller.signal });
        const body = await res.json();
        if (!res.ok || !body.success) throw new Error(apiErrorMessage(body, "Chargement de la comparaison impossible."));
        setData(body as SectorPeersResponse);
      } catch (e) {
        if (isAbortError(e)) return;
        setError(e instanceof Error ? e.message : "Chargement de la comparaison impossible.");
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    })();
    return () => controller.abort();
  }, [symbol, enabled, loaded]);

  // Data of a previous symbol is never shown.
  return { data: loaded ? data : null, error, isLoading };
}
