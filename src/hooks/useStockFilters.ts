import { useCallback, useEffect, useMemo, useState } from "react";
import type { MarketFundamentals, StockData } from "@/lib/brvm/types";
import { DEFAULT_SYMBOL_SECTOR_FALLBACK } from "../constants/brvmData";
import { activeRatioFilters, matchRatios, type RatioBounds } from "../utils/ratioFilters";
import { parseTableFilters, serializeTableFilters } from "../utils/filterUrl";

export type DividendFilter = "ALL" | "ELIGIBLE" | "INELIGIBLE";
export type SortField = keyof StockData | "";
export type SortDirection = "asc" | "desc";

/** Minimum streak of a "regular payer" (dividend paid at least 3 years in a row). */
export const REGULAR_PAYER_STREAK = 3;

/** Stable default, so that the memoized lists do not change on every render. */
const NO_FAVORITES: readonly string[] = [];
const NO_BOUNDS: RatioBounds = {};

/** Price bounds of each preset of the filter toolbar. */
const PRICE_PRESETS: Record<string, { min: string; max: string }> = {
  ALL: { min: "", max: "" },
  UNDER_2500: { min: "", max: "2499" },
  "2500_10000": { min: "2500", max: "10000" },
  OVER_10000: { min: "10001", max: "" },
};

/** Preset matching two price bounds, "CUSTOM" for any other pair. */
function presetForBounds(min: string, max: string): string {
  return Object.keys(PRICE_PRESETS).find((key) => PRICE_PRESETS[key].min === min && PRICE_PRESETS[key].max === max) ?? "CUSTOM";
}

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

/**
 * Search, sector, country, dividend, price and favorites filters of the stocks table, and its
 * sort. Filters and sort are mirrored in the URL (FEAT-04), so a view can be shared and the
 * back button returns to the previous one. Favorites are personal: they stay out of the URL.
 * The ratio filters (useRatioFilters) apply once `fundamentals` is loaded.
 */
export function useStockFilters(
  stocks: StockData[],
  favorites: readonly string[] = NO_FAVORITES,
  ratioBounds: RatioBounds = NO_BOUNDS,
  fundamentals: Record<string, MarketFundamentals> | null = null
) {
  const [initial] = useState(() => parseTableFilters(window.location.search));
  const [searchTerm, setSearchTerm] = useState(initial.searchTerm);
  const [selectedCountry, setSelectedCountry] = useState(initial.selectedCountry);
  const [dividendFilter, setDividendFilter] = useState<DividendFilter>(initial.dividendFilter);
  const [selectedSector, setSelectedSector] = useState(initial.selectedSector);
  const [minPrice, setMinPrice] = useState(initial.minPrice);
  const [maxPrice, setMaxPrice] = useState(initial.maxPrice);
  const [pricePreset, setPricePreset] = useState(() => presetForBounds(initial.minPrice, initial.maxPrice));
  const [sortField, setSortField] = useState<SortField>(initial.sortField);
  const [sortDirection, setSortDirection] = useState<SortDirection>(initial.sortDirection);
  const [performancePeriod, setPerformancePeriod] = useState(initial.performancePeriod);
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  useEffect(() => {
    const { search, pathname, hash } = window.location;
    const current = parseTableFilters(search);
    const next = { searchTerm, selectedCountry, selectedSector, dividendFilter, minPrice, maxPrice, sortField, sortDirection, performancePeriod };
    if (serializeTableFilters(next) === serializeTableFilters(current)) return;
    const url = `${pathname}${serializeTableFilters(next, search)}${hash}`;
    // Typing a search refines the same view: one history entry per letter would break "back".
    const onlySearchChanged = serializeTableFilters({ ...next, searchTerm: "" }) === serializeTableFilters({ ...current, searchTerm: "" });
    if (onlySearchChanged) window.history.replaceState(window.history.state, "", url);
    else window.history.pushState(null, "", url);
  }, [searchTerm, selectedCountry, selectedSector, dividendFilter, minPrice, maxPrice, sortField, sortDirection, performancePeriod]);

  useEffect(() => {
    const onPopState = () => {
      const filters = parseTableFilters(window.location.search);
      setSearchTerm(filters.searchTerm);
      setSelectedCountry(filters.selectedCountry);
      setSelectedSector(filters.selectedSector);
      setDividendFilter(filters.dividendFilter);
      setMinPrice(filters.minPrice);
      setMaxPrice(filters.maxPrice);
      setPricePreset(presetForBounds(filters.minPrice, filters.maxPrice));
      setSortField(filters.sortField);
      setSortDirection(filters.sortDirection);
      setPerformancePeriod(filters.performancePeriod);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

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
        performance: s.performances?.[performancePeriod] ?? null,
      })),
    [stocks, performancePeriod]
  );

  // Summary stats for the bento cards
  const stats = useMemo(() => {
    const dividendEligibleCount = processedStocks.filter((s) => s.streak >= REGULAR_PAYER_STREAK).length;
    return { count: processedStocks.length, dividendEligibleCount };
  }, [processedStocks]);

  // Filters other than sector and country (favorites, search, dividend, price range)
  const nonRatioStocks = useMemo(() => {
    let result = favoritesOnly ? processedStocks.filter((s) => favorites.includes(s.symbol)) : processedStocks;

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
  }, [processedStocks, favoritesOnly, favorites, searchTerm, dividendFilter, minPrice, maxPrice]);

  // Ratio filters: a stock without the figure is left out, and named by the toolbar.
  const { baseFilteredStocks, withoutRatio } = useMemo(() => {
    if (!fundamentals || activeRatioFilters(ratioBounds).length === 0) return { baseFilteredStocks: nonRatioStocks, withoutRatio: [] };
    const matches = nonRatioStocks.map((stock) => ({ stock, match: matchRatios(stock, fundamentals[stock.symbol], ratioBounds) }));
    return {
      baseFilteredStocks: matches.filter((m) => m.match === "pass").map((m) => m.stock),
      withoutRatio: matches.filter((m) => m.match === "missing").map((m) => m.stock),
    };
  }, [nonRatioStocks, ratioBounds, fundamentals]);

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

  const excludedForMissingRatio = withoutRatio
    .filter((s) => (selectedCountry === "ALL" || s.country === selectedCountry.toLowerCase()) && (selectedSector === "ALL" || s.sector === selectedSector))
    .map((s) => s.symbol);

  return {
    excludedForMissingRatio,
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
    favoritesOnly,
    setFavoritesOnly,
    performancePeriod,
    setPerformancePeriod,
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
