import { useCallback, useEffect, useRef, useState } from "react";
import type { BRVMResponse, MarketIndex, PendingComposition, StockData } from "@/lib/brvm/types";
import { apiErrorMessage } from "../utils/api";
import type { ShowStatus } from "./useStatusMessage";

/** Delay between two polls while a quotation synchronization is running. */
export const SYNC_POLL_INTERVAL_MS = 3000;

/** How long the dividend resynchronization message stays visible. */
const DIVIDEND_MESSAGE_MS = 4000;

/** Dividend resynchronization state of one stock. */
export type DividendUpdate = { updating: boolean; message: string | null };

/** Reads a JSON body, or null when the response is not JSON. */
async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Stocks served by /api/brvm30/stocks, the "Actualiser" synchronization and the
 * per-stock dividend resynchronization. Responses that arrive after a newer request
 * are ignored (request sequence number).
 */
export function useStocks(showStatus: ShowStatus) {
  const [stocks, setStocks] = useState<StockData[]>([]);
  const [isLoadingStocks, setIsLoadingStocks] = useState(true);
  const [lastSync, setLastSync] = useState("");
  const [isSyncing, setIsSyncing] = useState(false);
  const [brvm30Url, setBrvm30Url] = useState("");
  const [compositionVersion, setCompositionVersion] = useState("");
  const [compositionUpdate, setCompositionUpdate] = useState<PendingComposition | null>(null);
  const [indices, setIndices] = useState<MarketIndex[]>([]);
  const [sessionDate, setSessionDate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Dividend resynchronizations, kept per symbol so each drawer only shows its own. */
  const [dividendUpdates, setDividendUpdates] = useState<Record<string, DividendUpdate>>({});

  const requestSequenceRef = useRef(0);
  /** True while the "Actualiser" POST is pending: a GET must not end the busy state. */
  const localSyncRef = useRef(false);
  /** False once unmounted: pending operations must not start follow-up work. */
  const mountedRef = useRef(true);
  const dividendTimeoutsRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const dividendInFlightRef = useRef(new Set<string>());

  const fetchStocks = useCallback(async () => {
    const requestSequence = ++requestSequenceRef.current;
    try {
      setError(null);
      // Cache buster: bypasses stale proxy caches while polling (NEW-11, see audit M-09).
      const res = await fetch(`/api/brvm30/stocks?t=${Date.now()}`);
      const data = (await readJson(res)) as (BRVMResponse & { errorId?: string }) | null;
      if (requestSequence !== requestSequenceRef.current) return;
      if (!data) {
        setError("Impossible de contacter le serveur. Assurez-vous que l'application a démarré.");
      } else if (res.ok && data.success) {
        setStocks(data.stocks);
        setLastSync(data.lastSync);
        setIsSyncing(localSyncRef.current || data.isSyncing);
        if (data.brvm30Url) setBrvm30Url(data.brvm30Url);
        setCompositionVersion(data.compositionVersion ?? "");
        setCompositionUpdate(data.compositionUpdate ?? null);
        setIndices(data.indices ?? []);
        setSessionDate(data.sessionDate ?? null);
      } else {
        // Keep the server message and its errorId (audit M-03).
        setError(apiErrorMessage(data, "Une erreur est survenue"));
      }
    } catch (err) {
      if (requestSequence !== requestSequenceRef.current) return;
      console.error(err);
      setError("Impossible de contacter le serveur. Assurez-vous que l'application a démarré.");
    } finally {
      if (requestSequence === requestSequenceRef.current) {
        setIsLoadingStocks(false);
      }
    }
  }, []);

  const triggerSync = useCallback(async () => {
    if (isSyncing) return;
    // Any stocks response still in flight is now outdated.
    requestSequenceRef.current += 1;
    localSyncRef.current = true;
    setIsSyncing(true);
    showStatus("Synchronisation des cotations avec Sika Finance…", "info");

    try {
      const res = await fetch("/api/brvm30/sync", { method: "POST" });
      const data = await res.json();
      requestSequenceRef.current += 1;
      localSyncRef.current = false;
      if (data.success) {
        if (Array.isArray(data.stocks)) setStocks(data.stocks);
        if (data.lastSync) setLastSync(data.lastSync);
        if (Array.isArray(data.indices)) setIndices(data.indices);
        if (data.sessionDate !== undefined) setSessionDate(data.sessionDate);
        if (typeof data.compositionVersion === "string") setCompositionVersion(data.compositionVersion);
        if (data.compositionUpdate !== undefined) {
          setCompositionUpdate(data.compositionUpdate ?? null);
        }
        setIsSyncing(false);
        showStatus("Mise à jour des cotations terminée avec succès !", "success");
      } else if (res.status === 409) {
        // Another synchronization holds the lock: the server state decides whether polling continues.
        showStatus(apiErrorMessage(data, "La synchronisation est déjà en cours."), "info");
        if (mountedRef.current) await fetchStocks();
      } else {
        setIsSyncing(false);
        showStatus(apiErrorMessage(data, "Échec de la synchronisation"), "error");
      }
    } catch {
      requestSequenceRef.current += 1;
      localSyncRef.current = false;
      setIsSyncing(false);
      showStatus("Erreur lors de la tentative de synchronisation", "error");
    }
  }, [isSyncing, showStatus, fetchStocks]);

  const syncStockDividends = useCallback(
    async (symbol: string) => {
      if (dividendInFlightRef.current.has(symbol)) return;
      dividendInFlightRef.current.add(symbol);
      const setUpdate = (update: DividendUpdate) => setDividendUpdates((prev) => ({ ...prev, [symbol]: update }));
      setUpdate({ updating: true, message: "Récupération en direct de l'historique des dividendes…" });
      const pendingTimeout = dividendTimeoutsRef.current.get(symbol);
      if (pendingTimeout) clearTimeout(pendingTimeout);

      let message: string;
      try {
        const res = await fetch(`/api/brvm30/sync-dividends/${symbol}`, { method: "POST" });
        const data = await res.json();
        if (data.success) {
          message = "Historique des dividendes mis à jour avec succès !";
          const updated: StockData | undefined = data.stock;
          if (updated) {
            setStocks((prev) => prev.map((s) => (s.symbol === updated.symbol ? updated : s)));
          }
          if (mountedRef.current) await fetchStocks();
        } else {
          message = `Échec : ${apiErrorMessage(data, "erreur inconnue")}`;
        }
      } catch {
        message = "Erreur réseau lors de la mise à jour.";
      }

      dividendInFlightRef.current.delete(symbol);
      if (!mountedRef.current) return;
      setUpdate({ updating: false, message });
      dividendTimeoutsRef.current.set(
        symbol,
        setTimeout(() => {
          dividendTimeoutsRef.current.delete(symbol);
          setDividendUpdates((prev) => {
            const next = { ...prev };
            delete next[symbol];
            return next;
          });
        }, DIVIDEND_MESSAGE_MS)
      );
    },
    [fetchStocks]
  );

  // Initial load; on unmount, pending responses are ignored and timers cleared.
  useEffect(() => {
    mountedRef.current = true;
    void fetchStocks();
    const sequence = requestSequenceRef;
    const timeouts = dividendTimeoutsRef.current;
    return () => {
      mountedRef.current = false;
      sequence.current += 1;
      for (const timeout of timeouts.values()) clearTimeout(timeout);
      timeouts.clear();
    };
  }, [fetchStocks]);

  // Poll while a synchronization is running (started here or by another visitor). The next
  // poll is scheduled only once the previous request settled, so requests never overlap.
  useEffect(() => {
    if (!isSyncing) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await fetchStocks();
      if (!cancelled) timer = setTimeout(poll, SYNC_POLL_INTERVAL_MS);
    };
    timer = setTimeout(poll, SYNC_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isSyncing, fetchStocks]);

  return {
    stocks,
    isLoadingStocks,
    lastSync,
    isSyncing,
    brvm30Url,
    compositionVersion,
    compositionUpdate,
    indices,
    sessionDate,
    error,
    dividendUpdates,
    fetchStocks,
    triggerSync,
    syncStockDividends,
  };
}
