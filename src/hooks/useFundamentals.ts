import { useCallback, useEffect, useState } from "react";
import type { FundamentalsResponse } from "@/lib/brvm/types";
import { apiErrorMessage } from "../utils/api";
import { isAbortError } from "../utils/abort";

/**
 * Loads GET /api/brvm30/fundamentals/:symbol (null symbol: nothing loaded). A new symbol or
 * an unmount aborts the request in flight; `reload` fetches the same symbol again.
 */
export function useFundamentals(symbol: string | null) {
  const [data, setData] = useState<FundamentalsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!symbol) {
      setData(null);
      setError(null);
      setIsLoading(false);
      return;
    }
    const controller = new AbortController();
    setIsLoading(true);
    setError(null);
    (async () => {
      try {
        const res = await fetch(`/api/brvm30/fundamentals/${encodeURIComponent(symbol)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const body = await res.json();
        if (!res.ok || !body.success) throw new Error(apiErrorMessage(body, "Chargement de l'analyse impossible."));
        setData(body as FundamentalsResponse);
      } catch (e) {
        if (isAbortError(e)) return;
        setData(null);
        setError(e instanceof Error ? e.message : "Chargement de l'analyse impossible.");
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    })();
    return () => controller.abort();
  }, [symbol, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, isLoading, reload };
}
