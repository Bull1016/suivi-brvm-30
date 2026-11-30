import type { DividendHistory } from "./types.js";
import composition from "../../data/brvm30-composition.json" with { type: "json" };

/**
 * Seed entry for one BRVM 30 constituent. Derived from the official composition only:
 * market data is never shipped with the repository (no invented price or dividend).
 */
export type SeedStock = {
  name: string;
  symbol: string;
  country: string;
  sector: string;
  currentPrice: null;
  high: null;
  low: null;
  variation: null;
  dividends: DividendHistory[];
  source: "pending";
};

/** HTTP headers sent by every scraper (Sika Finance, BRVM). */
export const SCRAPE_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
};

export const BRVM_SECTORS: Record<number, string> = {
  194: "Consommation de Base",
  195: "Consommation Discrétionnaire",
  196: "Énergie",
  197: "Industriels",
  198: "Services Financiers",
  199: "Services Publics",
  200: "Télécommunications"
};

/** Version of the BRVM 30 composition shipped with the repository (avis n°289-2026). */
export const REPOSITORY_COMPOSITION_VERSION = "289-2026";

/** Sectors accepted when validating a composition extracted from an official avis. */
export const BRVM_30_SECTOR_NAMES: string[] = Object.values(BRVM_SECTORS);

/** Country codes accepted when validating a composition extracted from an official avis. */
export const BRVM_COUNTRY_CODES: string[] = ["ci", "sn", "bf", "tg", "bj", "ml", "ne"];

/** Expected number of constituents of the BRVM 30 index. */
export const BRVM_30_SIZE = 30;

/** Legacy Sika symbols mapped to their current BRVM tickers. */
export const SYMBOL_ALIASES: Record<string, string> = {
  CBIB: "CBIBF",
  ONTB: "ONTBF",
  SDVC: "SDSC",
};

export const BRVM_30_COMPOSITION = composition;

export const DEFAULT_SYMBOL_SECTOR_MAP: Record<string, string> = Object.fromEntries(
  composition.stocks.map((s) => [s.symbol, s.sector])
);

/**
 * Seed of the BRVM 30 stocks, derived from data/brvm30-composition.json.
 * Every stock starts "pending" with no market data; real values come from
 * data/stocks_cache.json or from a synchronization.
 */
export const DEFAULT_BRVM_30_STOCKS: SeedStock[] = composition.stocks.map((s) => ({
  name: s.name,
  symbol: s.symbol,
  country: s.country,
  sector: s.sector,
  currentPrice: null,
  high: null,
  low: null,
  variation: null,
  dividends: [],
  source: "pending",
}));
