/**
 * Sika import of the fundamental pages (docs/PLAN_ANALYSE_FONDAMENTALE.md, phase 2): block
 * checks, merge with manual entries (D11) and tax basis of the dividend events (D20).
 * Pure functions: the service reads the record, calls them, and writes the result.
 */
import type {
  CorporateAction,
  DividendEvent,
  DividendHistory,
  FinancialPeriod,
  MarketProfile,
} from "../types.js";
import type { ScrapedFundamentals, SikaCompanyPage, SikaCompanyYear, SikaDividendEvent } from "../scrape.js";
import { DIVIDEND_TAX_RATES, periodEndDate, shareBaseFactor } from "./adjust.js";

/** Relative gap accepted between EPS and net income / shares (rounding of the Sika figures). */
export const EPS_TOLERANCE = 0.02;
/** Relative gap above which a Sika value differing from a manual one is reported (D11). */
export const DISCREPANCY_THRESHOLD = 0.01;
/** Relative gap accepted when matching a dividend event with the quote page dividend. */
const DIVIDEND_MATCH_TOLERANCE = 0.01;

/** Relative difference of two amounts (0 when both are 0). */
function relativeGap(a: number, b: number): number {
  const scale = Math.max(Math.abs(a), Math.abs(b));
  return scale === 0 ? 0 : Math.abs(a - b) / scale;
}

/**
 * Checks the key figures of the company page: consecutive years, and EPS ≈ net income /
 * shares outstanding (both on the current share base). Returns the reason of a rejection,
 * or null when the block can be imported.
 */
export function checkCompanyYears(company: SikaCompanyPage): string | null {
  const years = company.years.map((y) => y.year);
  for (let i = 1; i < years.length; i++) {
    if (years[i] !== years[i - 1] + 1) return `années non consécutives (${years.join(", ")})`;
  }
  const shares = company.sharesOutstanding;
  if (shares === null || shares <= 0) return null;
  for (const y of company.years) {
    if (y.eps === null || y.netIncome === null || y.netIncome === 0) continue;
    const expected = (y.netIncome * 1_000_000) / shares;
    if (relativeGap(y.eps, expected) > EPS_TOLERANCE) {
      return `BNPA ${y.year} incohérent (${y.eps} pour ${expected.toFixed(2)} attendu)`;
    }
  }
  return null;
}

/** Checks the 52-week range against the current price: low ≤ price ≤ high. */
export function check52WeekRange(high: number | null, low: number | null, price: number | null): string | null {
  if (high === null || low === null) return null;
  if (low > high) return `plus bas 1 an (${low}) supérieur au plus haut (${high})`;
  if (price !== null && (price < low || price > high)) {
    return `cours ${price} hors de la fourchette 1 an [${low} ; ${high}]`;
  }
  return null;
}

/**
 * Builds the market profile from the parsed blocks; a block that is missing or rejected
 * keeps the previous values. Returns null when there is nothing to store.
 */
export function buildMarketProfile(
  previous: MarketProfile | undefined,
  scraped: Pick<ScrapedFundamentals, "company" | "quote" | "history">,
  rangeOk: boolean,
  now: string
): MarketProfile | null {
  const { company, quote, history } = scraped;
  if (!previous && !company && !quote && !history) return null;
  const base: MarketProfile = previous ?? {
    sharesOutstanding: null,
    floatPct: null,
    shareholders: [],
    executives: null,
    high52w: null,
    low52w: null,
    avgVolume: null,
    avgVolumeSessions: 0,
    beta1y: null,
    fetchedAt: now,
  };
  const next: MarketProfile = { ...base, fetchedAt: now };
  if (company) {
    next.sharesOutstanding = company.sharesOutstanding;
    next.floatPct = company.floatPct;
    next.shareholders = company.shareholders;
    next.executives = company.executives;
  }
  if (quote) {
    next.beta1y = quote.beta1y;
    if (rangeOk) {
      next.high52w = quote.high52w;
      next.low52w = quote.low52w;
    }
  }
  if (history) {
    next.avgVolume = history.avgVolume;
    next.avgVolumeSessions = history.sessions;
  }
  return next;
}

/** Field paths of a period filled by the company page, with their reader. */
const SIKA_FIELDS: { path: string; read: (y: SikaCompanyYear) => number | null }[] = [
  { path: "income.revenue", read: (y) => y.revenue },
  { path: "income.netIncome", read: (y) => y.netIncome },
  { path: "perShare.eps", read: (y) => y.eps },
  { path: "perShare.dps", read: (y) => y.dps },
];

/** Reads a numeric field of a period by its path ("income.revenue"). */
function readField(period: FinancialPeriod, path: string): number | null {
  const [group, key] = path.split(".");
  const container = (period as unknown as Record<string, Record<string, number | null> | undefined>)[group];
  return container?.[key] ?? null;
}

/** Writes a numeric field of a period by its path. */
function writeField(period: FinancialPeriod, path: string, value: number): void {
  const [group, key] = path.split(".");
  const target = period as unknown as Record<string, Record<string, number | null>>;
  target[group] = { ...target[group], [key]: value };
}

/** Empty annual period created by the import (perimeter unknown until set in /admin). */
function emptyAnnualPeriod(year: number, now: string): FinancialPeriod {
  return {
    year,
    period: "FY",
    scope: "unknown",
    income: {
      revenue: null,
      costOfSales: null,
      operatingIncome: null,
      financialResult: null,
      preTaxIncome: null,
      netIncome: null,
      netIncomeGroupShare: null,
      ebitda: null,
      depreciation: null,
    },
    perShare: { eps: null, dps: null },
    fieldSources: {},
    updatedAt: now,
  };
}

/**
 * Merges the company page years into the stored periods (D11): a manual field is never
 * overwritten; a Sika value differing from it by more than 1 % is kept in `discrepancies`
 * (manual per-share amounts compared on the current share base). Other periods are kept.
 */
export function mergeSikaFinancials(
  existing: readonly FinancialPeriod[],
  years: readonly SikaCompanyYear[],
  symbol: string,
  actions: readonly CorporateAction[],
  now: string
): FinancialPeriod[] {
  const periods = existing.map((p) => structuredClone(p));
  for (const year of years) {
    let period = periods.find((p) => p.year === year.year && p.period === "FY");
    const created = !period;
    period ??= emptyAnnualPeriod(year.year, now);
    let changed = false;
    const factor = shareBaseFactor(symbol, periodEndDate(year.year, "FY"), actions);

    for (const { path, read } of SIKA_FIELDS) {
      const sika = read(year);
      if (sika === null) continue;
      const current = readField(period, path);
      if (period.fieldSources[path] === "manual" && current !== null) {
        const manual = path.startsWith("perShare.") ? current / factor : current;
        const discrepancies = { ...period.discrepancies };
        if (relativeGap(sika, manual) > DISCREPANCY_THRESHOLD) {
          if (discrepancies[path]?.sika !== sika || discrepancies[path]?.manual !== current) {
            discrepancies[path] = { sika, manual: current, detectedAt: now };
            changed = true;
          }
        } else if (discrepancies[path]) {
          delete discrepancies[path];
          changed = true;
        }
        period.discrepancies = discrepancies;
        continue;
      }
      if (current !== sika || period.fieldSources[path] !== "sika") {
        writeField(period, path, sika);
        period.fieldSources = { ...period.fieldSources, [path]: "sika" };
        changed = true;
      }
    }

    if (period.discrepancies && Object.keys(period.discrepancies).length === 0) delete period.discrepancies;
    if (changed) period.updatedAt = now;
    if (created) periods.push(period);
  }
  return periods.sort((a, b) => a.year - b.year || a.period.localeCompare(b.period));
}

/**
 * Gives each Sika dividend event its tax basis (D20) by matching it, on the current share
 * base, with the quote page dividend of the previous fiscal year (already net and adjusted,
 * phase 0 §10.4): equal → net; equal once taxed → gross; otherwise assumed net and flagged.
 */
export function classifyDividendEvents(
  events: readonly SikaDividendEvent[],
  quoteDividends: readonly DividendHistory[],
  symbol: string,
  country: string,
  actions: readonly CorporateAction[]
): DividendEvent[] {
  const rate = DIVIDEND_TAX_RATES[country.toLowerCase()];
  return events.map((event) => {
    const fiscalYear = Number(event.exDate.slice(0, 4)) - 1;
    const reference = quoteDividends.find((d) => d.year === fiscalYear && d.amount > 0)?.amount;
    const adjusted = event.amount / shareBaseFactor(symbol, event.exDate, actions);
    if (reference !== undefined && relativeGap(adjusted, reference) <= DIVIDEND_MATCH_TOLERANCE) {
      return { ...event, basis: "net" };
    }
    if (
      reference !== undefined &&
      rate !== undefined &&
      relativeGap(adjusted * (1 - rate), reference) <= DIVIDEND_MATCH_TOLERANCE
    ) {
      return { ...event, basis: "gross" };
    }
    return { ...event, basis: "net", basisUnverified: true };
  });
}

/** Fields to write after an import, and the blocks rejected by the checks. */
export type FundamentalsImport = {
  update: { market?: MarketProfile; financials?: FinancialPeriod[]; dividendEvents?: DividendEvent[] };
  rejected: string[];
};

/**
 * Turns the parsed pages of one stock into the fields to write, given its stored record:
 * each block is checked on its own, and a rejected block leaves the stored values in place.
 */
export function buildFundamentalsImport(
  record: { market?: MarketProfile; financials?: FinancialPeriod[] },
  scraped: ScrapedFundamentals,
  stock: { symbol: string; country: string; currentPrice: number | null },
  quoteDividends: readonly DividendHistory[],
  actions: readonly CorporateAction[],
  now: string
): FundamentalsImport {
  const rejected: string[] = [];
  const update: FundamentalsImport["update"] = {};

  let company = scraped.company;
  const companyError = company ? checkCompanyYears(company) : null;
  if (company && companyError) {
    rejected.push(`societe: ${companyError}`);
    company = null;
  }

  const rangeError = scraped.quote
    ? check52WeekRange(scraped.quote.high52w, scraped.quote.low52w, stock.currentPrice)
    : null;
  if (rangeError) rejected.push(`cotation: ${rangeError}`);

  const market = buildMarketProfile(record.market, { company, quote: scraped.quote, history: scraped.history }, !rangeError, now);
  if (market) update.market = market;
  if (company && company.years.length > 0) {
    update.financials = mergeSikaFinancials(record.financials ?? [], company.years, stock.symbol, actions, now);
  }
  if (scraped.events) {
    update.dividendEvents = classifyDividendEvents(scraped.events, quoteDividends, stock.symbol, stock.country, actions);
  }
  return { update, rejected };
}
