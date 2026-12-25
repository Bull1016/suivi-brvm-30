import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, waitFor } from "@testing-library/react";
import type { StockData } from "../lib/brvm/types";
import { COMPARISON_STORAGE_KEY, MAX_COMPARED, useComparison } from "../src/hooks/useComparison";
import { ComparisonPanel } from "../src/components/ComparisonPanel";
import { ComparisonBar } from "../src/components/ComparisonBar";
import { StockDetailDrawer } from "../src/components/StockDetailDrawer";

/** Quoted stock with the given overrides. */
function stock(symbol: string, overrides: Partial<StockData> = {}): StockData {
  return {
    symbol,
    name: `Entreprise ${symbol}`,
    country: "ci",
    sector: "Services Financiers",
    currentPrice: 1000,
    high: 1010,
    low: 990,
    variation: 1.5,
    dividends: [],
    streak: 3,
    dividendStatus: "a_jour",
    latestDividend: 50,
    lastUpdated: "2026-12-01T01:00:00.000Z",
    source: "scraped",
    ...overrides,
  };
}

const STOCKS = ["SNTS", "ORAC", "SGBC", "BOAB"].map((s) => stock(s));

beforeEach(() => {
  window.sessionStorage.clear();
  // The panel reads each stock's PER; no network in tests.
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 503 })));
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useComparison (FEAT-11)", () => {
  it("adds, removes, ignores duplicates and caps the selection at 3", () => {
    const { result } = renderHook(() => useComparison(STOCKS));
    act(() => result.current.add("SNTS"));
    act(() => result.current.add("SNTS"));
    expect(result.current.compared.map((s) => s.symbol)).toEqual(["SNTS"]);
    expect(result.current.canCompare).toBe(false);

    act(() => result.current.add("ORAC"));
    expect(result.current.canCompare).toBe(true);
    act(() => result.current.add("SGBC"));
    act(() => result.current.add("BOAB"));
    expect(result.current.compared).toHaveLength(MAX_COMPARED);
    expect(result.current.isFull).toBe(true);
    expect(result.current.isCompared("BOAB")).toBe(false);

    act(() => result.current.remove("ORAC"));
    expect(result.current.compared.map((s) => s.symbol)).toEqual(["SNTS", "SGBC"]);
    act(() => result.current.clear());
    expect(result.current.compared).toEqual([]);
  });

  it("keeps the selection for the tab, so it follows the visitor to a stock page", () => {
    const first = renderHook(() => useComparison(STOCKS));
    act(() => first.result.current.add("SNTS"));
    act(() => first.result.current.add("ORAC"));
    expect(JSON.parse(window.sessionStorage.getItem(COMPARISON_STORAGE_KEY)!)).toEqual(["SNTS", "ORAC"]);
    first.unmount();

    // Another page: the list arrives later, the selection is already there.
    const { result, rerender } = renderHook(({ stocks }) => useComparison(stocks), { initialProps: { stocks: [] as StockData[] } });
    expect(result.current.compared).toEqual([]);
    rerender({ stocks: STOCKS });
    expect(result.current.compared.map((s) => s.symbol)).toEqual(["SNTS", "ORAC"]);

    window.sessionStorage.setItem(COMPARISON_STORAGE_KEY, "not json");
    expect(renderHook(() => useComparison(STOCKS)).result.current.compared).toEqual([]);
  });

  it("follows the latest stock data and drops a stock that left the list", () => {
    const { result, rerender } = renderHook(({ stocks }) => useComparison(stocks), { initialProps: { stocks: STOCKS } });
    act(() => result.current.add("SNTS"));
    act(() => result.current.add("ORAC"));

    rerender({ stocks: [stock("SNTS", { currentPrice: 2000 }), ...STOCKS.slice(2)] });
    expect(result.current.compared.map((s) => [s.symbol, s.currentPrice])).toEqual([["SNTS", 2000]]);
  });
});

describe("Comparator UI (FEAT-11)", () => {
  it("drawer button toggles the stock and is disabled when 3 other stocks are compared", () => {
    const onToggleCompare = vi.fn();
    const props = {
      selectedStock: STOCKS[0],
      onClose: () => undefined,
      companyDescription: null,
      companyDescriptionSources: [],
      isFetchingDescription: false,
      isUpdatingDividends: false,
      dividendUpdateMsg: null,
      onSyncDividends: () => undefined,
      lastYear: 2025,
      onToggleCompare,
      isFavorite: false,
      onToggleFavorite: vi.fn(),
    };
    const { getByRole, getByText, rerender } = render(<StockDetailDrawer {...props} isCompared={false} isComparisonFull={false} />);
    fireEvent.click(getByRole("button", { name: "Ajouter au comparateur" }));
    expect(onToggleCompare).toHaveBeenCalledWith("SNTS");

    rerender(<StockDetailDrawer {...props} isCompared={true} isComparisonFull={true} />);
    expect((getByRole("button", { name: "Retirer du comparateur" }) as HTMLButtonElement).disabled).toBe(false);

    rerender(<StockDetailDrawer {...props} isCompared={false} isComparisonFull={true} />);
    expect((getByRole("button", { name: "Ajouter au comparateur" }) as HTMLButtonElement).disabled).toBe(true);
    expect(getByText(/contient déjà 3 titres/)).toBeTruthy();
  });

  it("bar lists the selection and enables 'Comparer' from 2 stocks", () => {
    const onRemove = vi.fn();
    const onOpen = vi.fn();
    const { getByRole, rerender, container } = render(
      <ComparisonBar compared={[STOCKS[0]]} canCompare={false} onRemove={onRemove} onClear={vi.fn()} onOpen={onOpen} />
    );
    expect((getByRole("button", { name: "Comparer" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(getByRole("button", { name: "Retirer SNTS du comparateur" }));
    expect(onRemove).toHaveBeenCalledWith("SNTS");

    rerender(<ComparisonBar compared={STOCKS.slice(0, 2)} canCompare={true} onRemove={onRemove} onClear={vi.fn()} onOpen={onOpen} />);
    fireEvent.click(getByRole("button", { name: "Comparer" }));
    expect(onOpen).toHaveBeenCalled();

    rerender(<ComparisonBar compared={[]} canCompare={false} onRemove={onRemove} onClear={vi.fn()} onOpen={onOpen} />);
    expect(container.innerHTML).toBe("");
  });

  it("panel shows the stocks in columns, '—' for unknown values, and closes on Escape", () => {
    const onClose = vi.fn();
    const pending = stock("BICB", { currentPrice: null, high: null, low: null, variation: null, latestDividend: null, dividendStatus: "aucun", streak: 0, country: "bj", source: "pending" });
    const { getByRole, getAllByRole } = render(<ComparisonPanel isOpen compared={[STOCKS[0], pending]} onClose={onClose} />);

    const table = getByRole("table");
    const headers = Array.from(table.querySelectorAll("thead th")).map((th) => th.textContent);
    expect(headers.slice(1)).toEqual(["SNTSEntreprise SNTS", "BICBEntreprise BICB"]);
    const rowOf = (label: string) =>
      Array.from(getAllByRole("row").find((r) => r.querySelector("th")?.textContent === label)!.querySelectorAll("td")).map((td) => td.textContent);
    expect(rowOf("Cours")).toEqual(["1 000 FCFA", "—"]);
    expect(rowOf("Variation")).toEqual(["+1.50%", "—"]);
    expect(rowOf("Pays")).toEqual(["Côte d'Ivoire", "Bénin"]);
    expect(rowOf("Statut dividende")).toEqual(["À jour", "Aucun"]);
    expect(rowOf("Série")).toEqual(["3 ans", "0 an"]);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("panel shows each stock's PER from its fundamentals, 'non significatif' or '—' otherwise", async () => {
    const perOf: Record<string, { value: number | null; note?: string } | null> = {
      SNTS: { value: 12.345 },
      ORAC: { value: null, note: "non significatif (résultat net)" },
      SGBC: null,
    };
    const fetchMock = vi.fn(async (url: string) => {
      const symbol = url.split("/").pop()!;
      const per = perOf[symbol];
      if (!per) return new Response(JSON.stringify({ success: false }), { status: 500 });
      return new Response(
        JSON.stringify({ success: true, analysis: { latest: [{ id: "per", label: "PER", unit: "x", missing: [], ...per }] } }),
        { status: 200 }
      );
    });
    vi.stubGlobal("fetch", fetchMock);
    const { getAllByRole } = render(<ComparisonPanel isOpen compared={STOCKS.slice(0, 3)} onClose={vi.fn()} />);
    const rowOf = (label: string) =>
      Array.from(getAllByRole("row").find((r) => r.querySelector("th")?.textContent === label)!.querySelectorAll("td")).map((td) => td.textContent);

    expect(rowOf("PER")).toEqual(["chargement…", "chargement…", "chargement…"]);
    await waitFor(() => expect(rowOf("PER")).toEqual(["12,35 x", "non significatif", "—"]));
    expect(fetchMock.mock.calls.map(([url]) => url).filter((url) => !url.includes("view=history"))).toEqual([
      "/api/brvm30/fundamentals/SNTS",
      "/api/brvm30/fundamentals/ORAC",
      "/api/brvm30/fundamentals/SGBC",
    ]);
  });
});
