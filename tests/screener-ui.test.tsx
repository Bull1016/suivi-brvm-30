import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import type { FundamentalsResponse, MarketFundamentals, SectorPeersResponse, StockData } from "../lib/brvm/types";
import { DividendCalendar } from "../src/components/DividendCalendar";
import { MethodologyPage } from "../src/components/MethodologyPage";
import { NavigationTabs } from "../src/components/NavigationTabs";
import { RatioFilters } from "../src/components/RatioFilters";
import { SectorPositionSection } from "../src/components/stock/SectorPositionSection";
import { useMarketFundamentals } from "../src/hooks/useMarketFundamentals";
import { useRatioFilters } from "../src/hooks/useRatioFilters";
import { useStockFilters } from "../src/hooks/useStockFilters";
import { ratioCoverage } from "../src/utils/ratioFilters";
import { resolveRoute } from "../src/utils/route";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const stock = (symbol: string, sector = "Énergie") =>
  ({ symbol, name: symbol, country: "ci", sector, currentPrice: 1000, streak: 0, variation: 0, dividends: [] }) as unknown as StockData;
const figures = (symbol: string, per: number | null): MarketFundamentals => ({
  symbol, latestYear: 2025, completeness: 50, ratios: { per }, dividendEvents: [{ exDate: "2020-05-20", netAdjustedAmount: 80 }],
});

describe("Ratio filters in the table", () => {
  const stocks = [stock("A"), stock("B"), stock("C")];
  const bySymbol = { A: figures("A", 8), B: figures("B", 20), C: figures("C", null) };

  it("filters the table and names the stocks without the figure", () => {
    const bounds = { per: { min: "", max: "10" } };
    const { result } = renderHook(() => useStockFilters(stocks, [], bounds, bySymbol));
    expect(result.current.filteredAndSortedStocks.map((s) => s.symbol)).toEqual(["A"]);
    expect(result.current.excludedForMissingRatio).toEqual(["C"]);
  });

  it("filters nothing until the figures are loaded", () => {
    const { result } = renderHook(() => useStockFilters(stocks, [], { per: { min: "", max: "10" } }, null));
    expect(result.current.filteredAndSortedStocks).toHaveLength(3);
  });

  it("mirrors the bounds in the URL", () => {
    window.history.replaceState(null, "", "/?per=..10&q=x");
    const { result } = renderHook(() => useRatioFilters());
    expect(result.current.bounds.per).toEqual({ min: "", max: "10" });
    act(() => result.current.setBound("roe", { min: "15" }));
    expect(window.location.search).toBe("?per=..10&q=x&roe=15..".replace("per=..10&q=x", "q=x&per=..10"));
    act(() => result.current.clear());
    expect(window.location.search).toBe("?q=x");
  });

  it("tells when the filters cannot apply", () => {
    const onRetry = vi.fn();
    const { getByRole, getByText } = render(
      <RatioFilters bounds={{ per: { min: "", max: "10" } }} onChange={vi.fn()} onClear={vi.fn()} onOpen={vi.fn()} coverage={null} total={30} isLoading={false} error="Erreur." onRetry={onRetry} excluded={[]} />
    );
    expect(getByText(/ne sont pas appliqués/)).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Réessayer" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("says how many stocks have each figure", () => {
    const onOpen = vi.fn();
    const coverage = ratioCoverage(stocks, bySymbol);
    expect(coverage).toMatchObject({ per: 2, roe: 0, completeness: 3 });
    const { getByRole, getByText, getAllByText } = render(
      <RatioFilters bounds={{}} onChange={vi.fn()} onClear={vi.fn()} onOpen={onOpen} coverage={coverage} total={3} isLoading={false} error={null} onRetry={vi.fn()} excluded={[]} />
    );
    fireEvent.click(getByRole("button", { name: /Filtres par ratio/ }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(getByText("Connu pour 2 titres sur 3")).toBeTruthy();
    expect(getAllByText("Connu pour aucun titre à ce jour").length).toBeGreaterThan(0);
  });

  it("loads the figures only when needed, once", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true, stocks: [figures("A", 8)] })));
    vi.stubGlobal("fetch", fetchMock);
    const { result, rerender } = renderHook(({ needed }) => useMarketFundamentals(needed), { initialProps: { needed: false } });
    expect(fetchMock).not.toHaveBeenCalled();
    rerender({ needed: true });
    await waitFor(() => expect(result.current.bySymbol?.A.ratios.per).toBe(8));
    rerender({ needed: false });
    rerender({ needed: true });
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("Dividend calendar", () => {
  it("shows the past by year and says when nothing is upcoming", () => {
    const { getByText, getByRole } = render(
      <DividendCalendar stocks={[stock("A")]} bySymbol={{ A: figures("A", 8) }} isLoading={false} error={null} onRetry={vi.fn()} />
    );
    expect(getByText(/Aucun détachement à venir/)).toBeTruthy();
    expect(getByRole("table", { name: "Dividendes détachés en 2020" }).textContent).toContain("20/05/2020");
  });

  it("is reached with the arrow keys", () => {
    const onTabChange = vi.fn();
    const { getByRole } = render(<NavigationTabs activeTab="STOCKS" onTabChange={onTabChange} />);
    fireEvent.keyDown(getByRole("tab", { name: /Cotations/ }), { key: "ArrowRight" });
    expect(onTabChange).toHaveBeenLastCalledWith("DIVIDENDS");
    fireEvent.keyDown(getByRole("tab", { name: /Cotations/ }), { key: "ArrowLeft" });
    expect(onTabChange).toHaveBeenLastCalledWith("BULLETINS");
  });
});

describe("Sector position", () => {
  const data = { symbol: "A", grid: "Énergie", analysis: { latest: [{ id: "per", label: "PER", unit: "x", value: 8 }] } } as unknown as FundamentalsResponse;
  const peers = (positions: SectorPeersResponse["positions"]) => ({ sector: "Énergie", positions }) as SectorPeersResponse;

  it("shows the median and the number of companies", () => {
    const { getByRole } = render(
      <SectorPositionSection data={data} peers={peers({ per: { value: 8, median: 10, count: 4, side: "better" } })} isLoading={false} error={null} />
    );
    expect(getByRole("table").textContent).toMatch(/8 x10 x4 sociétés▲ mieux placé/);
  });

  it("explains a sector that is too small", () => {
    const { getByText } = render(<SectorPositionSection data={data} peers={peers({})} isLoading={false} error={null} />);
    expect(getByText(/moins de 3 valeurs/)).toBeTruthy();
  });
});

describe("Methodology page", () => {
  it("has its own address", () => {
    expect(resolveRoute("/methodologie/")).toEqual({ page: "methodology" });
    const { getByRole } = render(<MethodologyPage />);
    expect(getByRole("heading", { level: 1, name: "Méthodologie" })).toBeTruthy();
  });
});
