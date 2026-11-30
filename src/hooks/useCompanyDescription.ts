import { useEffect, useRef, useState } from "react";
import { isAbortError } from "../utils/abort";

type CachedDescription = { description: string; source: string };

/**
 * Description of the selected company. Each answer is cached for the session; changing
 * the selected stock aborts the request still in flight, so a late answer never shows
 * under another stock.
 */
export function useCompanyDescription(symbol: string | null, country: string | null) {
  const [description, setDescription] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const cacheRef = useRef(new Map<string, CachedDescription>());

  useEffect(() => {
    if (!symbol || !country) {
      setDescription(null);
      setSource(null);
      setIsFetching(false);
      return;
    }

    const cacheKey = `${symbol}.${country}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setDescription(cached.description);
      setSource(cached.source);
      setIsFetching(false);
      return;
    }

    const controller = new AbortController();
    setIsFetching(true);
    setDescription(null);
    setSource(null);

    (async () => {
      try {
        const res = await fetch(`/api/brvm30/company-description/${symbol}/${country}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (data.success) {
          const entry = {
            description: String(data.description),
            source: typeof data.source === "string" ? data.source : "fallback",
          };
          cacheRef.current.set(cacheKey, entry);
          setDescription(entry.description);
          setSource(entry.source);
        } else {
          setDescription("Impossible de charger la description de l'entreprise.");
          setSource(null);
        }
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted) return;
        console.error(error);
        setDescription("Erreur réseau lors de la récupération de la description.");
        setSource(null);
      } finally {
        if (!controller.signal.aborted) setIsFetching(false);
      }
    })();

    return () => controller.abort();
  }, [symbol, country]);

  return { description, source, isFetching };
}
