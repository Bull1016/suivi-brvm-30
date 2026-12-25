import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import type { StockData } from "../lib/brvm/types";
import { CSV_BOM, csvFileName, stocksToCsv } from "../src/utils/csv";
import { useStockFilters } from "../src/hooks/useStockFilters";
import { StockFilters } from "../src/components/StockFilters";

/** Stock with the given overrides on top of a quoted, regular payer. */
function stock(overrides: Partial<StockData>): StockData {
  return {
    symbol: "SNTS",
    name: "Sonatel",
    country: "sn",
    sector: "Télécommunications",
    currentPrice: 25000,
    high: 25100,
    low: 24900.5,
    variation: 1.25,
    dividends: [],
    streak: 5,
    dividendStatus: "a_jour",
    latestDividend: 1655,
    dividendYield: 6.62,
    performances: { w1: null, m1: null, ytd: 12.5, y1: null, y5: null },
    lastUpdated: "2026-12-01T01:00:00.000Z",
    source: "scraped",
    ...overrides,
  };
}

/** Data rows of a CSV export (BOM and header removed). */
function rows(csv: string): string[] {
  return csv.slice(CSV_BOM.length).split("\r\n").slice(1, -1);
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("stocksToCsv (FEAT-11)", () => {
  it("starts with a UTF-8 BOM and a ';' separated header, with CRLF line endings", () => {
    const csv = stocksToCsv([stock({})]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv.slice(1).split("\r\n")[0]).toBe(
      "Symbole;Entreprise;Pays;Secteur;Cours (FCFA);Plus haut (FCFA);Plus bas (FCFA);Variation (%);Dernier dividende (FCFA);Rendement net (%);Performance 1 semaine (%);Performance 1 mois (%);Performance année en cours (%);Performance 1 an (%);Performance 5 ans (%);Statut dividende;Série (années);Dernière mise à jour"
    );
    expect(csv.endsWith("\r\n")).toBe(true);
  });

  it("writes French decimals, country names and status labels", () => {
    expect(rows(stocksToCsv([stock({})]))).toEqual([
      "SNTS;Sonatel;Sénégal;Télécommunications;25000;25100;24900,5;1,25;1655;6,62;;;12,5;;;À jour;5;2026-12-01T01:00:00.000Z",
    ]);
  });

  it("leaves empty cells for a pending stock without market data", () => {
    const pending = stock({ symbol: "BICB", name: "BICI Bénin", country: "bj", currentPrice: null, high: null, low: null, variation: null, latestDividend: null, dividendYield: null, performances: undefined, dividendStatus: "aucun", streak: 0, lastUpdated: "", source: "pending" });
    expect(rows(stocksToCsv([pending]))).toEqual(["BICB;BICI Bénin;Bénin;Télécommunications;;;;;;;;;;;;Aucun;0;"]);
  });

  it("quotes values containing ';' or '\"'", () => {
    const [row] = rows(stocksToCsv([stock({ name: 'Société "A"; B' })]));
    expect(row).toContain('"Société ""A""; B"');
  });

  it("names the file after the local day", () => {
    expect(csvFileName(new Date(2026, 11, 1, 23, 30))).toBe("brvm30_2026-12-01.csv");
  });
});

describe("CSV export of the displayed stocks (FEAT-11)", () => {
  it("exports exactly the filtered and sorted stocks", () => {
    const stocks = [
      stock({ symbol: "SNTS", name: "Sonatel", variation: 1 }),
      stock({ symbol: "ORAC", name: "Orange Côte d'Ivoire", country: "ci", variation: 3 }),
      stock({ symbol: "SGBC", name: "Société Générale CI", country: "ci", sector: "Services Financiers", variation: 2 }),
    ];
    const { result } = renderHook(() => useStockFilters(stocks));
    act(() => result.current.setSelectedCountry("ci"));

    const exported = rows(stocksToCsv(result.current.filteredAndSortedStocks)).map((r) => r.split(";")[0]);
    // Default sort: variation descending.
    expect(exported).toEqual(["ORAC", "SGBC"]);
  });

  it("offers a CSV button, disabled when nothing is displayed", () => {
    const onExportCsv = vi.fn();
    const props = {
      searchTerm: "",
      setSearchTerm: vi.fn(),
      dividendFilter: "ALL" as const,
      setDividendFilter: vi.fn(),
      selectedSector: "ALL",
      setSelectedSector: vi.fn(),
      minPrice: "",
      setMinPrice: vi.fn(),
      maxPrice: "",
      setMaxPrice: vi.fn(),
      pricePreset: "ALL",
      setPricePreset: vi.fn(),
      selectedCountry: "ALL",
      setSelectedCountry: vi.fn(),
      stocksFilteredByOthers: [],
      applyPricePreset: vi.fn(),
      favoritesOnly: false,
      setFavoritesOnly: vi.fn(),
      favoriteCount: 0,
      performancePeriod: "ytd" as const,
      setPerformancePeriod: vi.fn(),
      onExportCsv,
    };
    const { getByRole, rerender } = render(<StockFilters {...props} exportCount={2} />);
    const button = getByRole("button", { name: "Exporter en CSV les 2 titres affichés" });
    fireEvent.click(button);
    expect(onExportCsv).toHaveBeenCalledTimes(1);

    rerender(<StockFilters {...props} exportCount={0} />);
    expect((getByRole("button", { name: /Exporter en CSV/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
