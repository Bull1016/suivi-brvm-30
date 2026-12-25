import { COUNTRIES_MAP, SECTOR_CONFIG } from "../constants/brvmData";
import type { StockData } from "@/lib/brvm/types";
import { TABLE_PERIODS, type TablePeriod } from "./performance";

/** Shareable state of the stocks table: filters and sort, as shown by the toolbar. */
export interface TableFilters {
  searchTerm: string;
  selectedCountry: string;
  selectedSector: string;
  dividendFilter: "ALL" | "ELIGIBLE" | "INELIGIBLE";
  minPrice: string;
  maxPrice: string;
  sortField: keyof StockData | "";
  sortDirection: "asc" | "desc";
  performancePeriod: TablePeriod;
}

/** Table without any filter, in its default order: gives an empty query string. */
export const DEFAULT_TABLE_FILTERS: TableFilters = {
  searchTerm: "",
  selectedCountry: "ALL",
  selectedSector: "ALL",
  dividendFilter: "ALL",
  minPrice: "",
  maxPrice: "",
  sortField: "variation",
  sortDirection: "desc",
  performancePeriod: "ytd",
};

/** Sort names used in the URL, for the sortable columns only. */
const SORT_PARAMS: Partial<Record<keyof StockData, string>> = {
  symbol: "symbole",
  name: "nom",
  sector: "secteur",
  currentPrice: "prix",
  variation: "variation",
  dividendYield: "rendement",
  performance: "performance",
  streak: "regularite",
};

const FILTER_PARAMS = ["q", "pays", "secteur", "dividende", "min", "max", "tri", "ordre", "perf"] as const;
const PRICE_PATTERN = /^\d{1,9}$/;

/** Reads the filters of a query string; an unknown or malformed value is ignored. */
export function parseTableFilters(search: string): TableFilters {
  const params = new URLSearchParams(search);
  const country = (params.get("pays") ?? "").toLowerCase();
  const sector = params.get("secteur") ?? "";
  const dividend = params.get("dividende");
  const price = (name: string) => {
    const value = params.get(name) ?? "";
    return PRICE_PATTERN.test(value) ? value : "";
  };
  const sort = Object.entries(SORT_PARAMS).find(([, name]) => name === params.get("tri"))?.[0] as keyof StockData | undefined;
  return {
    searchTerm: (params.get("q") ?? "").slice(0, 100),
    selectedCountry: Object.hasOwn(COUNTRIES_MAP, country) ? country.toUpperCase() : "ALL",
    selectedSector: Object.hasOwn(SECTOR_CONFIG, sector) ? sector : "ALL",
    dividendFilter: dividend === "regulier" ? "ELIGIBLE" : dividend === "irregulier" ? "INELIGIBLE" : "ALL",
    minPrice: price("min"),
    maxPrice: price("max"),
    sortField: sort ?? DEFAULT_TABLE_FILTERS.sortField,
    sortDirection: params.get("ordre") === "asc" ? "asc" : "desc",
    performancePeriod: TABLE_PERIODS.find((p) => p.param === params.get("perf"))?.id ?? DEFAULT_TABLE_FILTERS.performancePeriod,
  };
}

/** Writes the filters into a query string, keeping its other parameters; "" when nothing is left. */
export function serializeTableFilters(filters: TableFilters, search = ""): string {
  const params = new URLSearchParams(search);
  for (const name of FILTER_PARAMS) params.delete(name);
  if (filters.searchTerm.trim()) params.set("q", filters.searchTerm.trim());
  if (filters.selectedCountry !== "ALL") params.set("pays", filters.selectedCountry.toLowerCase());
  if (filters.selectedSector !== "ALL") params.set("secteur", filters.selectedSector);
  if (filters.dividendFilter !== "ALL") params.set("dividende", filters.dividendFilter === "ELIGIBLE" ? "regulier" : "irregulier");
  if (filters.minPrice) params.set("min", filters.minPrice);
  if (filters.maxPrice) params.set("max", filters.maxPrice);
  const sort = filters.sortField ? SORT_PARAMS[filters.sortField] : undefined;
  if (sort && filters.sortField !== DEFAULT_TABLE_FILTERS.sortField) params.set("tri", sort);
  if (filters.sortDirection !== DEFAULT_TABLE_FILTERS.sortDirection) params.set("ordre", filters.sortDirection);
  if (filters.performancePeriod !== DEFAULT_TABLE_FILTERS.performancePeriod) {
    params.set("perf", TABLE_PERIODS.find((p) => p.id === filters.performancePeriod)!.param);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}
