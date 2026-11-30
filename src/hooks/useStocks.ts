import { useCallback, useEffect, useRef, useState } from "react";
import type { BRVMResponse, PendingComposition, StockData } from "@/lib/brvm/types";
import { apiErrorMessage } from "../utils/api";
import type { ShowStatus } from "./useStatusMessage";

/** Polling interval while a quotation synchronization is running. */
export const SYNC_POLL_INTERVAL_MS = 3000;

/** How long the dividend resynchronization message stays visible. */
const DIVIDEND_MESSAGE_MS = 4000;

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
  const [error, setError] = useState<string | null>(null);
  const [isUpdatingDividends, setIsUpdatingDividends] = useState(false);
  const [dividendUpdateMsg, setDividendUpdateMsg] = useState<string | null>(null);

  const requestSequenceRef = useRef(0);
  const dividendTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchStocks = useCallback(async () => {
    const requestSequence = ++requestSequenceRef.current;
    try {
      setError(null);
      // Cache buster: bypasses stale proxy caches while polling (NEW-11, see audit M-09).
      const res = await fetch(`/api/brvm30/stocks?t=${Date.now()}`);
      if (!res.ok) throw new Error("Erreur de récupération des données");
      const data: BRVMResponse = await res.json();
      if (requestSequence !== requestSequenceRef.current) return;
      if (data.success) {
        setStocks(data.stocks);
        setLastSync(data.lastSync);
        setIsSyncing(data.isSyncing);
        if (data.brvm30Url) setBrvm30Url(data.brvm30Url);
        setCompositionVersion(data.compositionVersion ?? "");
        setCompositionUpdate(data.compositionUpdate ?? null);
      } else {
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
    setIsSyncing(true);
    showStatus("Synchronisation des cotations avec Sika Finance…", "info");

    try {
      const res = await fetch("/api/brvm30/sync", { method: "POST" });
      const data = await res.json();
      requestSequenceRef.current += 1;
      if (data.success) {
        if (Array.isArray(data.stocks)) setStocks(data.stocks);
        if (data.lastSync) setLastSync(data.lastSync);
        if (data.compositionUpdate !== undefined) {
          setCompositionUpdate(data.compositionUpdate ?? null);
        }
        setIsSyncing(false);
        showStatus("Mise à jour des cotations terminée avec succès !", "success");
      } else {
        setIsSyncing(false);
        showStatus(apiErrorMessage(data, "Échec de la synchronisation"), "error");
      }
    } catch {
      requestSequenceRef.current += 1;
      setIsSyncing(false);
      showStatus("Erreur lors de la tentative de synchronisation", "error");
    }
  }, [isSyncing, showStatus]);

  const syncStockDividends = useCallback(
    async (symbol: string) => {
      if (isUpdatingDividends) return;
      setIsUpdatingDividends(true);
      setDividendUpdateMsg("Récupération en direct de l'historique des dividendes…");
      if (dividendTimeoutRef.current) clearTimeout(dividendTimeoutRef.current);

      try {
        const res = await fetch(`/api/brvm30/sync-dividends/${symbol}`, { method: "POST" });
        const data = await res.json();
        if (data.success) {
          setDividendUpdateMsg("Historique des dividendes mis à jour avec succès !");
          const updated: StockData | undefined = data.stock;
          if (updated) {
            setStocks((prev) => prev.map((s) => (s.symbol === updated.symbol ? updated : s)));
          }
          await fetchStocks();
        } else {
          setDividendUpdateMsg(`Échec : ${apiErrorMessage(data, "erreur inconnue")}`);
        }
      } catch {
        setDividendUpdateMsg("Erreur réseau lors de la mise à jour.");
      } finally {
        setIsUpdatingDividends(false);
        dividendTimeoutRef.current = setTimeout(() => setDividendUpdateMsg(null), DIVIDEND_MESSAGE_MS);
      }
    },
    [isUpdatingDividends, fetchStocks]
  );

  // Initial load; on unmount, pending responses are ignored and timers cleared.
  useEffect(() => {
    void fetchStocks();
    const sequence = requestSequenceRef;
    const dividendTimeout = dividendTimeoutRef;
    return () => {
      sequence.current += 1;
      if (dividendTimeout.current) clearTimeout(dividendTimeout.current);
    };
  }, [fetchStocks]);

  // Poll while a synchronization is running (started here or by another visitor).
  useEffect(() => {
    if (!isSyncing) return;
    const interval = setInterval(() => void fetchStocks(), SYNC_POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [isSyncing, fetchStocks]);

  return {
    stocks,
    isLoadingStocks,
    lastSync,
    isSyncing,
    brvm30Url,
    compositionVersion,
    compositionUpdate,
    error,
    isUpdatingDividends,
    dividendUpdateMsg,
    fetchStocks,
    triggerSync,
    syncStockDividends,
  };
}
