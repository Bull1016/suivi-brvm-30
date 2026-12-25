import type { MarketFundamentals, StockData } from "@/lib/brvm/types";
import { formatNumber, parseAmountInput } from "./fundamentalsFormat";

/** Bounds of one ratio, as typed; an empty string means no bound. */
export type Bounds = { min: string; max: string };

/** Figures the stocks can be filtered on (FEAT-02). */
export type RatioFilterId = "marketCap" | "per" | "pb" | "roe" | "netMargin" | "yield" | "completeness";

/** Active bounds by ratio. */
export type RatioBounds = Partial<Record<RatioFilterId, Bounds>>;

interface RatioFilter {
  id: RatioFilterId;
  label: string;
  unit: string;
  /** Name in the URL, holding "min..max". */
  param: string;
  glossary?: string;
  value: (stock: StockData, fundamentals: MarketFundamentals | undefined) => number | null;
}

/** Available filters, in display order. */
export const RATIO_FILTERS: readonly RatioFilter[] = [
  { id: "marketCap", label: "Capitalisation", unit: "Mds FCFA", param: "capi", glossary: "marketCap", value: (s) => (s.marketCap == null ? null : s.marketCap / 1000) },
  { id: "per", label: "PER", unit: "x", param: "per", glossary: "per", value: (_, f) => f?.ratios.per ?? null },
  { id: "pb", label: "P/B", unit: "x", param: "pb", glossary: "pb", value: (_, f) => f?.ratios.pb ?? null },
  { id: "roe", label: "ROE", unit: "%", param: "roe", glossary: "roe", value: (_, f) => f?.ratios.roe ?? null },
  { id: "netMargin", label: "Marge nette", unit: "%", param: "marge", glossary: "netMargin", value: (_, f) => f?.ratios.netMargin ?? null },
  { id: "yield", label: "Rendement net", unit: "%", param: "rdt", glossary: "dividendYield", value: (s) => s.dividendYield ?? null },
  { id: "completeness", label: "Complétude", unit: "%", param: "compl", glossary: "completeness", value: (_, f) => f?.completeness ?? null },
];

/** Numeric bound, or null when it is empty or not a number yet ("-"). */
function bound(text: string): number | null {
  const value = parseAmountInput(text);
  return value === null || Number.isNaN(value) ? null : value;
}

/** True when a typed bound is not a number. */
export const isInvalidBound = (text: string): boolean => Number.isNaN(parseAmountInput(text));

/** Filters with at least one usable bound. */
export function activeRatioFilters(bounds: RatioBounds): readonly RatioFilter[] {
  return RATIO_FILTERS.filter(({ id }) => {
    const b = bounds[id];
    return b !== undefined && (bound(b.min) !== null || bound(b.max) !== null);
  });
}

/** Number of stocks for which each figure is known, shown next to its bounds. */
export function ratioCoverage(stocks: readonly StockData[], bySymbol: Record<string, MarketFundamentals>): Record<RatioFilterId, number> {
  return Object.fromEntries(
    RATIO_FILTERS.map((f) => [f.id, stocks.filter((s) => f.value(s, bySymbol[s.symbol]) !== null).length])
  ) as Record<RatioFilterId, number>;
}

/**
 * Checks a stock against the active filters. A missing value is never read as 0: the stock is
 * reported "missing", unless one of its known values already rejects it.
 */
export function matchRatios(stock: StockData, fundamentals: MarketFundamentals | undefined, bounds: RatioBounds): "pass" | "fail" | "missing" {
  let isMissing = false;
  for (const filter of activeRatioFilters(bounds)) {
    const value = filter.value(stock, fundamentals);
    if (value === null) {
      isMissing = true;
      continue;
    }
    const min = bound(bounds[filter.id]!.min);
    const max = bound(bounds[filter.id]!.max);
    if ((min !== null && value < min) || (max !== null && value > max)) return "fail";
  }
  return isMissing ? "missing" : "pass";
}

/** Values of the active filters for one stock ("PER 9,67 x · ROE 24 %"); "" without filter. */
export function ratioNote(stock: StockData, fundamentals: MarketFundamentals | undefined, bounds: RatioBounds): string {
  return activeRatioFilters(bounds)
    .map((f) => {
      const value = f.value(stock, fundamentals);
      return `${f.label} ${value === null ? "—" : `${formatNumber(value)} ${f.unit}`}`;
    })
    .join(" · ");
}

const RANGE_PATTERN = /^(-?\d{1,9}(?:\.\d{1,4})?)?\.\.(-?\d{1,9}(?:\.\d{1,4})?)?$/;

/** Reads the ratio bounds of a query string; a malformed range is ignored. */
export function parseRatioBounds(search: string): RatioBounds {
  const params = new URLSearchParams(search);
  const bounds: RatioBounds = {};
  for (const { id, param } of RATIO_FILTERS) {
    const match = (params.get(param) ?? "").match(RANGE_PATTERN);
    if (match && (match[1] || match[2])) bounds[id] = { min: (match[1] ?? "").replace(".", ","), max: (match[2] ?? "").replace(".", ",") };
  }
  return bounds;
}

/** Writes the ratio bounds into a query string, keeping its other parameters. */
export function serializeRatioBounds(bounds: RatioBounds, search = ""): string {
  const params = new URLSearchParams(search);
  for (const { param } of RATIO_FILTERS) params.delete(param);
  for (const { id, param } of activeRatioFilters(bounds)) {
    params.set(param, `${bound(bounds[id]!.min) ?? ""}..${bound(bounds[id]!.max) ?? ""}`);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}
