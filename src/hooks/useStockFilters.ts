import { useCallback, useMemo, useState } from "react";
import type { StockData } from "@/lib/brvm/types";
import { DEFAULT_SYMBOL_SECTOR_FALLBACK } from "../constants/brvmData";

export type DividendFilter = "ALL" | "ELIGIBLE" | "INELIGIBLE";
export type SortField = keyof StockData | "";
export type SortDirection = "asc" | "desc";

/** Minimum streak of a "regular payer" (dividend paid at least 3 years in a row). */
export const REGULAR_PAYER_STREAK = 3;

/** Price bounds of each preset of the filter toolbar. */
const PRICE_PRESETS: Record<string, { min: string; max: string }> = {
  ALL: { min: "", max: "" },
  UNDER_2500: { min: "", max: "2499" },
  "2500_10000": { min: "2500", max: "10000" },
  OVER_10000: { min: "10001", max: "" },
};

/**
 * Compares two stocks on one field. Unknown values (null, e.g. a pending stock's price)
 * always go last, whatever the direction.
 */
export function compareStocks(a: StockData, b: StockData, field: keyof StockData, direction: SortDirection): number {
  const valA = a[field];
  const valB = b[field];
  const missingA = valA === undefined || valA === null;
  const missingB = valB === undefined || valB === null;
  if (missingA || missingB) return missingA === missingB ? 0 : missingA ? 1 : -1;

  if (typeof valA === "string" && typeof valB === "string") {
    return direction === "asc" ? valA.localeCompare(valB) : valB.localeCompare(valA);
  }
  if (typeof valA === "number" && typeof valB === "number") {
    return direction === "asc" ? valA - valB : valB - valA;
  }
  return 0;
}

/** Search, sector, country, dividend and price filters of the stocks table, and its sort. */
export function useStockFilters(stocks: StockData[]) {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCountry, setSelectedCountry] = useState("ALL");
  const [dividendFilter, setDividendFilter] = useState<DividendFilter>("ALL");
  const [selectedSector, setSelectedSector] = useState("ALL");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [pricePreset, setPricePreset] = useState("ALL");
  const [sortField, setSortField] = useState<SortField>("variation");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  const applyPricePreset = useCallback((preset: string) => {
    setPricePreset(preset);
    const bounds = PRICE_PRESETS[preset];
    if (!bounds) return;
    setMinPrice(bounds.min);
    setMaxPrice(bounds.max);
  }, []);

  const handleSort = useCallback(
    (field: keyof StockData) => {
      if (sortField === field) {
        setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      } else {
        setSortField(field);
        setSortDirection("desc");
      }
    },
    [sortField]
  );

  // Normalize sector using fallback map, falling back to "Non classé" if unknown (NEW-11)
  const processedStocks = useMemo(
    () =>
      stocks.map((s) => ({
        ...s,
        sector: s.sector || DEFAULT_SYMBOL_SECTOR_FALLBACK[s.symbol] || "Non classé",
      })),
    [stocks]
  );

  // Summary stats for the bento cards
  const stats = useMemo(() => {
    if (processedStocks.length === 0) {
      return { count: 0, averageVariation: 0, dividendEligibleCount: 0 };
    }
    // Average over quoted stocks only: a pending stock has no variation (null), not 0 %.
    const variations = processedStocks.map((s) => s.variation).filter((v): v is number => v !== null);
    const averageVariation = variations.length ? variations.reduce((sum, v) => sum + v, 0) / variations.length : 0;
    const dividendEligibleCount = processedStocks.filter((s) => s.streak >= REGULAR_PAYER_STREAK).length;
    return { count: processedStocks.length, averageVariation, dividendEligibleCount };
  }, [processedStocks]);

  // Filters other than sector and country (search, dividend, price range)
  const baseFilteredStocks = useMemo(() => {
    let result = processedStocks;

    if (searchTerm.trim() !== "") {
      const lowerSearch = searchTerm.toLowerCase();
      result = result.filter(
        (s) =>
          s.symbol.toLowerCase().includes(lowerSearch) ||
          s.name.toLowerCase().includes(lowerSearch) ||
          (s.sector && s.sector.toLowerCase().includes(lowerSearch))
      );
    }

    if (dividendFilter === "ELIGIBLE") {
      result = result.filter((s) => s.streak >= REGULAR_PAYER_STREAK);
    } else if (dividendFilter === "INELIGIBLE") {
      result = result.filter((s) => s.streak < REGULAR_PAYER_STREAK);
    }

    // A stock without a price never matches a price bound.
    if (minPrice !== "" && !isNaN(Number(minPrice))) {
      result = result.filter((s) => s.currentPrice !== null && s.currentPrice >= Number(minPrice));
    }
    if (maxPrice !== "" && !isNaN(Number(maxPrice))) {
      result = result.filter((s) => s.currentPrice !== null && s.currentPrice <= Number(maxPrice));
    }

    return result;
  }, [processedStocks, searchTerm, dividendFilter, minPrice, maxPrice]);

  // Stocks used for the sector badge counts (respects the selected country)
  const stocksForSectorCounts = useMemo(() => {
    if (selectedCountry === "ALL") return baseFilteredStocks;
    return baseFilteredStocks.filter((s) => s.country === selectedCountry.toLowerCase());
  }, [baseFilteredStocks, selectedCountry]);

  // Stocks used for the country badge counts (respects the selected sector)
  const stocksForCountryCounts = useMemo(() => {
    if (selectedSector === "ALL") return baseFilteredStocks;
    return baseFilteredStocks.filter((s) => s.sector === selectedSector);
  }, [baseFilteredStocks, selectedSector]);

  // Fully filtered and sorted list for the table
  const filteredAndSortedStocks = useMemo(() => {
    let result = baseFilteredStocks;
    if (selectedCountry !== "ALL") {
      result = result.filter((s) => s.country === selectedCountry.toLowerCase());
    }
    if (selectedSector !== "ALL") {
      result = result.filter((s) => s.sector === selectedSector);
    }
    if (sortField !== "") {
      result = [...result].sort((a, b) => compareStocks(a, b, sortField, sortDirection));
    }
    return result;
  }, [baseFilteredStocks, selectedCountry, selectedSector, sortField, sortDirection]);

  return {
    searchTerm,
    setSearchTerm,
    selectedCountry,
    setSelectedCountry,
    dividendFilter,
    setDividendFilter,
    selectedSector,
    setSelectedSector,
    minPrice,
    setMinPrice,
    maxPrice,
    setMaxPrice,
    pricePreset,
    setPricePreset,
    applyPricePreset,
    sortField,
    sortDirection,
    handleSort,
    processedStocks,
    stats,
    stocksForSectorCounts,
    stocksForCountryCounts,
    filteredAndSortedStocks,
  };
}
