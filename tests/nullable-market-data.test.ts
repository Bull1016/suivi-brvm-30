import { describe, it, expect } from "vitest";
import { formatPrice, formatVariation, MISSING_VALUE } from "../src/utils/formatters";
import { mergeScrapedQuotes } from "../lib/brvm/scrape";
import { processStockDividends } from "../lib/brvm/process";
import { DEFAULT_BRVM_30_STOCKS, DEFAULT_SYMBOL_SECTOR_MAP } from "../lib/brvm/constants";

// Audit M-11: market data is nullable for a stock that was never quoted.
describe("Nullable market data (audit M-11)", () => {
  it("formatPrice shows a placeholder for an unknown value, never 0 FCFA", () => {
    expect(formatPrice(null)).toBe(MISSING_VALUE);
    expect(formatPrice(undefined)).toBe(MISSING_VALUE);
    expect(formatPrice(NaN)).toBe(MISSING_VALUE);
    expect(formatPrice(Infinity)).toBe(MISSING_VALUE);
    expect(formatPrice(0)).toBe("0 FCFA");
    expect(formatPrice(1250)).toMatch(/^1\s?250 FCFA$/);
  });

  it("formatVariation signs the value and shows a placeholder when unknown", () => {
    expect(formatVariation(1.256)).toBe("+1.26%");
    expect(formatVariation(-0.4)).toBe("-0.40%");
    expect(formatVariation(0)).toBe("0.00%");
    expect(formatVariation(null)).toBe(MISSING_VALUE);
    expect(formatVariation(NaN)).toBe(MISSING_VALUE);
  });

  it("the seed has null market data for every stock", () => {
    const seed = DEFAULT_BRVM_30_STOCKS.map((s) => processStockDividends(s));
    for (const stock of seed) {
      expect(stock.currentPrice).toBeNull();
      expect(stock.high).toBeNull();
      expect(stock.low).toBeNull();
      expect(stock.variation).toBeNull();
      expect(stock.source).toBe("pending");
    }
  });

  it("mergeScrapedQuotes keeps null for a pending stock that was not matched", () => {
    const seed = DEFAULT_BRVM_30_STOCKS.map((s) => processStockDividends(s));
    const [matched, unmatched] = seed;
    const merged = mergeScrapedQuotes(
      seed,
      [{ symbol: matched.symbol, country: matched.country, currentPrice: 1000, high: 1010, low: 990, variation: 1.5 }],
      DEFAULT_SYMBOL_SECTOR_MAP,
      "2026-11-30T10:00:00.000Z"
    );

    const mergedMatched = merged.find((s) => s.symbol === matched.symbol)!;
    expect(mergedMatched.currentPrice).toBe(1000);
    expect(mergedMatched.variation).toBe(1.5);
    expect(mergedMatched.source).toBe("scraped");

    const mergedUnmatched = merged.find((s) => s.symbol === unmatched.symbol)!;
    expect(mergedUnmatched.currentPrice).toBeNull();
    expect(mergedUnmatched.high).toBeNull();
    expect(mergedUnmatched.low).toBeNull();
    expect(mergedUnmatched.variation).toBeNull();
    expect(mergedUnmatched.source).toBe("pending");
    expect(mergedUnmatched.lastUpdated).toBe("");
  });
});
