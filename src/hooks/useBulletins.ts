import { useCallback, useEffect, useRef, useState } from "react";
import type { BulletinAnalysis, BulletinItem, BulletinSource } from "@/lib/brvm/types";
import { isAbortError } from "../utils/abort";
import { apiErrorMessage } from "../utils/api";
import type { ShowStatus } from "./useStatusMessage";

/** Delay between two steps of the analysis progress indicator. */
export const ANALYSIS_STEP_MS = 3500;
/** Last step of the analysis progress indicator. */
const LAST_ANALYSIS_STEP = 4;

/**
 * Official bulletins (BOC): list loaded when the tab is first opened, selection, and AI
 * analysis cached for the session. Selecting another bulletin cancels a running analysis.
 */
export function useBulletins(isTabActive: boolean, showStatus: ShowStatus) {
  const [bulletins, setBulletins] = useState<BulletinItem[]>([]);
  const [isLoadingBulletins, setIsLoadingBulletins] = useState(false);
  const [selectedBulletin, setSelectedBulletin] = useState<BulletinItem | null>(null);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [sources, setSources] = useState<BulletinSource[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [loadingStep, setLoadingStep] = useState(0);

  const cacheRef = useRef(new Map<string, BulletinAnalysis>());
  const abortRef = useRef<AbortController | null>(null);
  const stepIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** True while the list is loading: a second call (re-render, refresh click) is ignored. */
  const listLoadingRef = useRef(false);

  const stopProgress = useCallback(() => {
    if (stepIntervalRef.current) {
      clearInterval(stepIntervalRef.current);
      stepIntervalRef.current = null;
    }
  }, []);

  const cancelAnalysis = useCallback(() => {
    stopProgress();
    abortRef.current?.abort();
    abortRef.current = null;
  }, [stopProgress]);

  const fetchBulletins = useCallback(async () => {
    if (listLoadingRef.current) return;
    listLoadingRef.current = true;
    setIsLoadingBulletins(true);
    try {
      const res = await fetch("/api/brvm/bulletins");
      const data = await res.json();
      if (data.success) {
        const list: BulletinItem[] = data.bulletins;
        setBulletins(list);
        if (list.length > 0) setSelectedBulletin((current) => current ?? list[0]);
      } else {
        showStatus(apiErrorMessage(data, "Impossible de charger les bulletins de la cote."), "error");
      }
    } catch (error) {
      console.error(error);
      showStatus("Erreur lors de la récupération des bulletins.", "error");
    } finally {
      listLoadingRef.current = false;
      setIsLoadingBulletins(false);
    }
  }, [showStatus]);

  const runBulletinAnalysis = useCallback(
    async (bulletin: BulletinItem) => {
      if (isAnalyzing) return;
      cancelAnalysis();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsAnalyzing(true);
      setAnalysis(null);
      setSources([]);
      setAnalysisError(null);
      setLoadingStep(0);
      stepIntervalRef.current = setInterval(() => {
        setLoadingStep((step) => (step < LAST_ANALYSIS_STEP ? step + 1 : step));
      }, ANALYSIS_STEP_MS);

      try {
        const res = await fetch(
          `/api/brvm/analyze-bulletin/${bulletin.dateCode}?url=${encodeURIComponent(bulletin.url)}`,
          { signal: controller.signal }
        );
        const data = await res.json();
        if (controller.signal.aborted) return;
        stopProgress();
        if (data.success) {
          const payload: BulletinAnalysis = { analysis: data.analysis, sources: data.sources || [] };
          cacheRef.current.set(bulletin.dateCode, payload);
          setAnalysis(payload.analysis);
          setSources(payload.sources);
        } else {
          setAnalysisError(apiErrorMessage(data, "Erreur lors de la génération de l'analyse."));
        }
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted) return;
        stopProgress();
        console.error(error);
        setAnalysisError("Erreur de communication avec le serveur d'analyse.");
      } finally {
        if (!controller.signal.aborted) setIsAnalyzing(false);
      }
    },
    [isAnalyzing, cancelAnalysis, stopProgress]
  );

  // Load the list when the tab is shown and the list is still empty (first visit, or after a failure).
  useEffect(() => {
    if (isTabActive && bulletins.length === 0) void fetchBulletins();
  }, [isTabActive, bulletins.length, fetchBulletins]);

  // A new selection cancels the running analysis and shows the cached one, if any.
  const selectedDateCode = selectedBulletin?.dateCode ?? null;
  useEffect(() => {
    cancelAnalysis();
    setIsAnalyzing(false);
    if (!selectedDateCode) return;
    const cached = cacheRef.current.get(selectedDateCode);
    setAnalysis(cached?.analysis ?? null);
    setSources(cached?.sources ?? []);
    setAnalysisError(null);
  }, [selectedDateCode, cancelAnalysis]);

  useEffect(() => cancelAnalysis, [cancelAnalysis]);

  return {
    bulletins,
    isLoadingBulletins,
    selectedBulletin,
    setSelectedBulletin,
    analysis,
    sources,
    isAnalyzing,
    analysisError,
    loadingStep,
    fetchBulletins,
    runBulletinAnalysis,
  };
}
