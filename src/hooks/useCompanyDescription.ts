import { useEffect, useRef, useState } from "react";
import type { BulletinSource, CompanyDescriptionOrigin } from "@/lib/brvm/types";
import { isAbortError } from "../utils/abort";

/** Session cache entry; `description` is null when no sourced description exists (audit M-06). */
type CachedDescription = { description: string | null; sources: BulletinSource[]; source: string; origin: CompanyDescriptionOrigin };

/** Keeps only well-formed web sources from an API answer. */
function parseSources(value: unknown): BulletinSource[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (s): s is BulletinSource => typeof s?.uri === "string" && typeof s?.title === "string"
  );
}

/**
 * Sourced description of the selected company (audit M-06), from Sika Finance or an AI (`origin`). Each answer is cached for the session; changing
 * the selected stock aborts the request still in flight, so a late answer never shows
 * under another stock.
 */
export function useCompanyDescription(symbol: string | null, country: string | null) {
  const [description, setDescription] = useState<string | null>(null);
  const [sources, setSources] = useState<BulletinSource[]>([]);
  const [source, setSource] = useState<string | null>(null);
  const [origin, setOrigin] = useState<CompanyDescriptionOrigin>("ai");
  const [isFetching, setIsFetching] = useState(false);
  const cacheRef = useRef(new Map<string, CachedDescription>());

  useEffect(() => {
    if (!symbol || !country) {
      setDescription(null);
      setSources([]);
      setSource(null);
      setIsFetching(false);
      return;
    }

    const cacheKey = `${symbol}.${country}`;
    const cached = cacheRef.current.get(cacheKey);
    if (cached) {
      setDescription(cached.description);
      setSources(cached.sources);
      setSource(cached.source);
      setOrigin(cached.origin);
      setIsFetching(false);
      return;
    }

    const controller = new AbortController();
    setIsFetching(true);
    setDescription(null);
    setSources([]);
    setSource(null);

    (async () => {
      try {
        const res = await fetch(`/api/brvm30/company-description/${symbol}/${country}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (data.success) {
          const entry: CachedDescription = {
            description: typeof data.description === "string" && data.description ? data.description : null,
            sources: parseSources(data.sources),
            source: typeof data.source === "string" ? data.source : "none",
            origin: data.origin === "sika" ? "sika" : "ai",
          };
          cacheRef.current.set(cacheKey, entry);
          setDescription(entry.description);
          setSources(entry.sources);
          setSource(entry.source);
          setOrigin(entry.origin);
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

  return { description, sources, source, origin, isFetching };
}
