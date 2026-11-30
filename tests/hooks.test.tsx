import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BulletinItem, StockData } from "../lib/brvm/types";
import { useStocks, SYNC_POLL_INTERVAL_MS } from "../src/hooks/useStocks";
import { useCompanyDescription } from "../src/hooks/useCompanyDescription";
import { useBulletins } from "../src/hooks/useBulletins";
import { compareStocks, useStockFilters } from "../src/hooks/useStockFilters";

/** Builds a stock with sensible defaults. */
function stock(overrides: Partial<StockData>): StockData {
  return {
    name: "Société",
    symbol: "XXXX",
    country: "ci",
    sector: "Services Financiers",
    currentPrice: 1000,
    high: 1000,
    low: 1000,
    variation: 0,
    dividends: [],
    streak: 0,
    latestDividend: 0,
    lastUpdated: "",
    source: "scraped",
    ...overrides,
  };
}

/** JSON response helper. */
function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

/** A fetch answer released by the test, rejected like a real fetch when its signal aborts. */
function deferredResponse(signal?: AbortSignal | null) {
  let resolve!: (res: Response) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")));
  });
  return { promise, resolve };
}

const stocksBody = (stocks: StockData[], extra: Record<string, unknown> = {}) => ({
  success: true,
  stocks,
  lastSync: "2026-11-30T01:00:00.000Z",
  isSyncing: false,
  brvm30Url: "https://www.brvm.org/avis.pdf",
  compositionVersion: "289-2026",
  compositionUpdate: null,
  ...extra,
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("useStocks (audit M-08)", () => {
  it("loads the stocks and their metadata on mount", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(stocksBody([stock({ symbol: "SNTS" })]))));
    const { result } = renderHook(() => useStocks(vi.fn()));
    expect(result.current.isLoadingStocks).toBe(true);
    await waitFor(() => expect(result.current.isLoadingStocks).toBe(false));
    expect(result.current.stocks.map((s) => s.symbol)).toEqual(["SNTS"]);
    expect(result.current.compositionVersion).toBe("289-2026");
    expect(result.current.brvm30Url).toBe("https://www.brvm.org/avis.pdf");
  });

  it("ignores a stocks response that arrives after a newer one", async () => {
    const first = deferredResponse();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(async () => json(stocksBody([stock({ symbol: "NEW" })])));
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useStocks(vi.fn()));
    await act(() => result.current.fetchStocks());
    expect(result.current.stocks.map((s) => s.symbol)).toEqual(["NEW"]);

    await act(async () => first.resolve(json(stocksBody([stock({ symbol: "OLD" })]))));
    expect(result.current.stocks.map((s) => s.symbol)).toEqual(["NEW"]);
  });

  it("reports a successful and a refused synchronization", async () => {
    const showStatus = vi.fn();
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/brvm30/stocks")) return json(stocksBody([stock({ symbol: "SNTS" })]));
      return json({ success: true, stocks: [stock({ symbol: "SNTS", currentPrice: 2000 })], lastSync: "2026-11-30T02:00:00.000Z" });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useStocks(showStatus));
    await waitFor(() => expect(result.current.isLoadingStocks).toBe(false));

    await act(() => result.current.triggerSync());
    expect(result.current.stocks[0].currentPrice).toBe(2000);
    expect(result.current.lastSync).toBe("2026-11-30T02:00:00.000Z");
    expect(showStatus).toHaveBeenLastCalledWith("Mise à jour des cotations terminée avec succès !", "success");

    fetchMock.mockImplementationOnce(async () =>
      json({ success: false, message: "Veuillez patienter 90 seconde(s) avant la prochaine synchronisation." }, 429)
    );
    await act(() => result.current.triggerSync());
    expect(result.current.isSyncing).toBe(false);
    expect(showStatus).toHaveBeenLastCalledWith(
      "Veuillez patienter 90 seconde(s) avant la prochaine synchronisation.",
      "error"
    );
  });

  it("polls while a synchronization is running and stops afterwards", async () => {
    vi.useFakeTimers();
    let syncing = true;
    const fetchMock = vi.fn(async () => json(stocksBody([stock({ symbol: "SNTS" })], { isSyncing: syncing })));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useStocks(vi.fn()));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.isSyncing).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(SYNC_POLL_INTERVAL_MS));
    expect(fetchMock).toHaveBeenCalledTimes(2);

    syncing = false;
    await act(() => vi.advanceTimersByTimeAsync(SYNC_POLL_INTERVAL_MS));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.isSyncing).toBe(false);

    await act(() => vi.advanceTimersByTimeAsync(SYNC_POLL_INTERVAL_MS * 3));
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("applies the stock returned by a dividend resynchronization", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.startsWith("/api/brvm30/sync-dividends/")) {
        return json({ success: true, stock: stock({ symbol: "SNTS", streak: 5 }) });
      }
      return json(stocksBody([stock({ symbol: "SNTS", streak: fetchMock.mock.calls.length > 1 ? 5 : 0 })]));
    });
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useStocks(vi.fn()));
    await waitFor(() => expect(result.current.isLoadingStocks).toBe(false));

    await act(() => result.current.syncStockDividends("SNTS"));
    expect(result.current.stocks[0].streak).toBe(5);
    expect(result.current.dividendUpdateMsg).toBe("Historique des dividendes mis à jour avec succès !");
  });
});

describe("useCompanyDescription (audit M-08)", () => {
  it("aborts the previous request when the stock changes and shows only the latest answer", async () => {
    const signals: AbortSignal[] = [];
    const answers: ReturnType<typeof deferredResponse>[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        signals.push(init!.signal!);
        const answer = deferredResponse(init?.signal);
        answers.push(answer);
        return answer.promise;
      })
    );

    const { result, rerender } = renderHook(({ symbol }) => useCompanyDescription(symbol, "sn"), {
      initialProps: { symbol: "SNTS" as string | null },
    });
    expect(result.current.isFetching).toBe(true);

    rerender({ symbol: "BOAS" });
    expect(signals[0].aborted).toBe(true);

    await act(async () => answers[1].resolve(json({ success: true, description: "BOA Sénégal", source: "cache" })));
    expect(result.current.description).toBe("BOA Sénégal");
    expect(result.current.source).toBe("cache");
    expect(result.current.isFetching).toBe(false);
  });

  it("reuses the session cache and clears when no stock is selected", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      json({ success: true, description: `Description ${url.split("/").at(-2)}`, source: "ai-generation" })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result, rerender } = renderHook(({ symbol }) => useCompanyDescription(symbol, symbol ? "sn" : null), {
      initialProps: { symbol: "SNTS" as string | null },
    });
    await waitFor(() => expect(result.current.description).toBe("Description SNTS"));

    rerender({ symbol: null });
    expect(result.current.description).toBeNull();

    rerender({ symbol: "SNTS" });
    expect(result.current.description).toBe("Description SNTS");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("useBulletins (audit M-08)", () => {
  const LIST: BulletinItem[] = [
    { dateCode: "20261127", dateStr: "27/11/2026", url: "https://www.brvm.org/boc_20261127.pdf" },
    { dateCode: "20261126", dateStr: "26/11/2026", url: "https://www.brvm.org/boc_20261126.pdf" },
  ];

  it("loads the list only once the tab is shown, and selects the latest bulletin", async () => {
    const fetchMock = vi.fn(async () => json({ success: true, bulletins: LIST }));
    vi.stubGlobal("fetch", fetchMock);
    const { result, rerender } = renderHook(({ active }) => useBulletins(active, vi.fn()), {
      initialProps: { active: false },
    });
    expect(fetchMock).not.toHaveBeenCalled();

    rerender({ active: true });
    await waitFor(() => expect(result.current.bulletins).toEqual(LIST));
    expect(result.current.selectedBulletin).toEqual(LIST[0]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("drops an analysis when another bulletin is selected, and reuses the cached one", async () => {
    const answers = new Map<string, ReturnType<typeof deferredResponse>>();
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url === "/api/brvm/bulletins") return Promise.resolve(json({ success: true, bulletins: LIST }));
        const answer = deferredResponse(init?.signal);
        answers.set(url.split("?")[0].split("/").at(-1)!, answer);
        return answer.promise;
      })
    );
    const { result } = renderHook(() => useBulletins(true, vi.fn()));
    await waitFor(() => expect(result.current.selectedBulletin).toEqual(LIST[0]));

    // Analysis of the first bulletin, then switch before it answers: its result is dropped.
    act(() => void result.current.runBulletinAnalysis(LIST[0]));
    expect(result.current.isAnalyzing).toBe(true);
    act(() => result.current.setSelectedBulletin(LIST[1]));
    await act(async () => answers.get("20261127")!.resolve(json({ success: true, analysis: "# 27", sources: [] })));
    expect(result.current.analysis).toBeNull();
    expect(result.current.isAnalyzing).toBe(false);

    // Analysis of the second bulletin succeeds and is cached.
    act(() => void result.current.runBulletinAnalysis(LIST[1]));
    await act(async () =>
      answers.get("20261126")!.resolve(json({ success: true, analysis: "# 26", sources: [{ title: "BRVM", uri: "u" }] }))
    );
    expect(result.current.analysis).toBe("# 26");

    act(() => result.current.setSelectedBulletin(LIST[0]));
    expect(result.current.analysis).toBeNull();
    act(() => result.current.setSelectedBulletin(LIST[1]));
    expect(result.current.analysis).toBe("# 26");
    expect(result.current.sources).toEqual([{ title: "BRVM", uri: "u" }]);
  });

  it("shows the server message and reference when the analysis fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/brvm/bulletins"
          ? json({ success: true, bulletins: LIST })
          : json({ success: false, message: "Erreur lors de la génération de l'analyse.", errorId: "abcdef12-0000-4000-8000-000000000000" }, 500)
      )
    );
    const { result } = renderHook(() => useBulletins(true, vi.fn()));
    await waitFor(() => expect(result.current.selectedBulletin).not.toBeNull());
    await act(() => result.current.runBulletinAnalysis(LIST[0]));
    expect(result.current.analysisError).toBe("Erreur lors de la génération de l'analyse. (réf. abcdef12)");
  });
});

describe("useStockFilters (audit M-08, M-11)", () => {
  const STOCKS = [
    stock({ symbol: "SNTS", name: "Sonatel", country: "sn", sector: "Télécommunications", currentPrice: 25000, variation: 1, streak: 5 }),
    stock({ symbol: "ORAC", name: "Orange CI", country: "ci", sector: "Télécommunications", currentPrice: 14000, variation: -2, streak: 4 }),
    stock({ symbol: "BOAB", name: "BOA Bénin", country: "bj", sector: "Services Financiers", currentPrice: 2000, variation: 3, streak: 1 }),
    stock({ symbol: "NEWC", name: "Entrant", country: "ci", sector: "", currentPrice: null, high: null, low: null, variation: null, source: "pending" }),
  ];
  const symbols = (list: StockData[]) => list.map((s) => s.symbol);

  it("computes stats over quoted stocks only", () => {
    const { result } = renderHook(() => useStockFilters(STOCKS));
    expect(result.current.stats.count).toBe(4);
    expect(result.current.stats.averageVariation).toBeCloseTo((1 - 2 + 3) / 3);
    expect(result.current.stats.dividendEligibleCount).toBe(2);
  });

  it("sorts by variation descending by default, unknown values last", () => {
    const { result } = renderHook(() => useStockFilters(STOCKS));
    expect(symbols(result.current.filteredAndSortedStocks)).toEqual(["BOAB", "SNTS", "ORAC", "NEWC"]);
  });

  it("keeps stocks without a price last in both directions", () => {
    const { result } = renderHook(() => useStockFilters(STOCKS));
    act(() => result.current.handleSort("currentPrice"));
    expect(symbols(result.current.filteredAndSortedStocks)).toEqual(["SNTS", "ORAC", "BOAB", "NEWC"]);
    act(() => result.current.handleSort("currentPrice"));
    expect(result.current.sortDirection).toBe("asc");
    expect(symbols(result.current.filteredAndSortedStocks)).toEqual(["BOAB", "ORAC", "SNTS", "NEWC"]);
  });

  it("filters by search, dividend eligibility, country and sector", () => {
    const { result } = renderHook(() => useStockFilters(STOCKS));
    act(() => result.current.setSearchTerm("orange"));
    expect(symbols(result.current.filteredAndSortedStocks)).toEqual(["ORAC"]);

    act(() => result.current.setSearchTerm(""));
    act(() => result.current.setDividendFilter("ELIGIBLE"));
    expect(symbols(result.current.filteredAndSortedStocks).sort()).toEqual(["ORAC", "SNTS"]);

    act(() => result.current.setDividendFilter("ALL"));
    act(() => result.current.setSelectedCountry("CI"));
    expect(symbols(result.current.filteredAndSortedStocks).sort()).toEqual(["NEWC", "ORAC"]);
    // Sector counts follow the selected country.
    expect(symbols(result.current.stocksForSectorCounts).sort()).toEqual(["NEWC", "ORAC"]);

    act(() => result.current.setSelectedSector("Télécommunications"));
    expect(symbols(result.current.filteredAndSortedStocks)).toEqual(["ORAC"]);
    // Country counts follow the selected sector.
    expect(symbols(result.current.stocksForCountryCounts).sort()).toEqual(["ORAC", "SNTS"]);
  });

  it("applies price presets and never matches a stock without price", () => {
    const { result } = renderHook(() => useStockFilters(STOCKS));
    act(() => result.current.applyPricePreset("UNDER_2500"));
    expect(result.current.maxPrice).toBe("2499");
    expect(symbols(result.current.filteredAndSortedStocks)).toEqual(["BOAB"]);

    act(() => result.current.applyPricePreset("2500_10000"));
    expect(symbols(result.current.filteredAndSortedStocks)).toEqual([]);

    act(() => result.current.applyPricePreset("OVER_10000"));
    expect(symbols(result.current.filteredAndSortedStocks)).toEqual(["SNTS", "ORAC"]);

    act(() => result.current.applyPricePreset("ALL"));
    expect(result.current.filteredAndSortedStocks).toHaveLength(4);
  });

  it("labels a stock without sector as unclassified when no fallback exists", () => {
    const { result } = renderHook(() => useStockFilters(STOCKS));
    expect(result.current.processedStocks.find((s) => s.symbol === "NEWC")?.sector).toBe("Non classé");
  });

  it("compareStocks treats two unknown values as equal", () => {
    const a = stock({ currentPrice: null });
    const b = stock({ currentPrice: null });
    expect(compareStocks(a, b, "currentPrice", "asc")).toBe(0);
    expect(compareStocks(a, stock({ currentPrice: 1 }), "currentPrice", "desc")).toBe(1);
  });
});
