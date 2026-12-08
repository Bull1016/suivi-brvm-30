/**
 * Share-base and tax-basis adjustments of per-share amounts (docs/PLAN_ANALYSE_FONDAMENTALE.md,
 * D12 and D20). Pure functions, shared by the server and the front; nothing here is stored.
 *
 * Which amounts are adjusted (phase 0, §10.4):
 * - Sika company and quote pages are already on the current share base: never adjusted.
 *   This includes `StockData.dividends`, read from the quote page.
 * - Sika events and manual entries are on the share base of their date: adjusted.
 */
import type {
  CorporateAction,
  DividendBasis,
  DividendEvent,
  FinancialPeriod,
  PeriodKind,
  ServedDividendEvent,
  ServedFinancialPeriod,
} from "../types.js";

/**
 * Dividend withholding tax (IRVM) by country code, used to turn a gross amount into a net
 * one (D20). Only rates checked against an official amount are listed; a gross amount of
 * another country is served with a null net amount rather than an invented one.
 * - ci: 12 % — SAPH, exercice 2025: 489 FCFA brut (12 497 MFCFA / 25 558 005 titres), 430,32 net.
 */
export const DIVIDEND_TAX_RATES: Readonly<Record<string, number>> = { ci: 0.12 };

/** Month and day closing each kind of reporting period. */
const PERIOD_END: Record<PeriodKind, string> = {
  FY: "12-31",
  H1: "06-30",
  Q1: "03-31",
  Q3: "09-30",
  "9M": "09-30",
};

/** ISO date (YYYY-MM-DD) closing a reporting period. */
export function periodEndDate(year: number, period: PeriodKind): string {
  return `${String(year).padStart(4, "0")}-${PERIOD_END[period]}`;
}

/** Rounds a per-share amount to the cent, removing floating point noise. */
function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Reports whether a corporate action can be applied (positive finite factor, ISO date). */
export function isValidCorporateAction(action: CorporateAction): boolean {
  return (
    Number.isFinite(action.factor) &&
    action.factor > 0 &&
    /^\d{4}-\d{2}-\d{2}$/.test(action.date)
  );
}

/**
 * Divisor turning a per-share amount dated `date` into the current share base: the product
 * of the factors of the stock's actions effective after that date (1 when none).
 */
export function shareBaseFactor(symbol: string, date: string, actions: readonly CorporateAction[]): number {
  return actions
    .filter((a) => a.symbol === symbol && isValidCorporateAction(a) && date < a.date)
    .reduce((factor, a) => factor * a.factor, 1);
}

/** Net amount of a dividend (D20); null when a gross amount has no known tax rate for the country. */
export function toNetDividend(amount: number, basis: DividendBasis, country: string): number | null {
  if (basis === "net") return amount;
  const rate = DIVIDEND_TAX_RATES[country.toLowerCase()];
  return rate === undefined ? null : roundCents(amount * (1 - rate));
}

/** Serves a dividend event: net amount on the current share base, raw amount kept. */
export function adjustDividendEvent(
  event: DividendEvent,
  symbol: string,
  country: string,
  actions: readonly CorporateAction[]
): ServedDividendEvent {
  const adjustmentFactor = shareBaseFactor(symbol, event.exDate, actions);
  const net = toNetDividend(event.amount, event.basis, country);
  return {
    ...event,
    netAdjustedAmount: net === null ? null : roundCents(net / adjustmentFactor),
    adjustmentFactor,
  };
}

/**
 * Serves a financial period with its per-share amounts on the current share base. Only
 * manual amounts are divided: Sika amounts are already adjusted (see the file header).
 */
export function adjustFinancialPeriod(
  period: FinancialPeriod,
  symbol: string,
  actions: readonly CorporateAction[]
): ServedFinancialPeriod {
  const factor = shareBaseFactor(symbol, periodEndDate(period.year, period.period), actions);
  let applied = false;
  const perShare = { ...period.perShare };
  for (const key of ["eps", "dps"] as const) {
    const value = perShare[key];
    if (value === null || factor === 1 || period.fieldSources[`perShare.${key}`] === "sika") continue;
    perShare[key] = roundCents(value / factor);
    applied = true;
  }
  return { ...period, perShare, perShareAdjustment: applied ? factor : 1, storedPerShare: { ...period.perShare } };
}
