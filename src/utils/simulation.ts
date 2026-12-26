/**
 * Investment simulator: replays a purchase plan on the past closes, in the visitor's browser.
 *
 * Rules: each stock receives its share of every payment and is never rebalanced; whole shares
 * are bought at the close of the first session where the stock trades, fees included, and what
 * is left stays in cash; a net dividend is received on its ex-date, then reinvested in the same
 * stock or kept in cash. Closes and dividends are on the current share base.
 */
import { addDays, monthsBefore, type DividendPayment } from "@/lib/brvm/history";
import type { MarketFundamentals, PricePoint } from "@/lib/brvm/types";

/** One stock of the simulated plan. */
export interface SimulatedAsset {
  symbol: string;
  /** Share of each payment, 0 to 1. */
  weight: number;
  /** Continuous closes, sorted by date. */
  points: readonly PricePoint[];
  /** Net dividends; null when they cannot be counted reliably. */
  payments: readonly DividendPayment[] | null;
}

/** Purchase plan. */
export interface SimulationPlan {
  /** Amount invested at the start, FCFA. */
  initial: number;
  /** Amount added each month after the start, FCFA. */
  monthly: number;
  /** Brokerage fees, in % of each purchase. */
  feePct: number;
  reinvestDividends: boolean;
}

/** Outcome of a plan over one period. */
export interface Simulation {
  start: string;
  end: string;
  invested: number;
  value: number;
  /** Gain over the amounts paid in, in %. */
  gainPct: number;
  /** Yearly money-weighted return, in %; null under one year. */
  annualizedPct: number | null;
  /** Worst fall from a peak, payments neutralized, in % (0 or negative). */
  maxDrawdown: number;
  dividends: number;
  fees: number;
  cash: number;
  positions: { symbol: string; shares: number; value: number }[];
  timeline: { date: string; value: number; invested: number }[];
}

/** Dividend above this share of the price: amount and price are not on the same share base. */
const MAX_DIVIDEND_SHARE = 0.3;
const DAY_MS = 86_400_000;

/** Dividends of a stock from `start` on; null when none is known or when one of them is uncertain. */
export function reliablePayments(
  events: MarketFundamentals["dividendEvents"] | undefined,
  points: readonly PricePoint[],
  start: string
): DividendPayment[] | null {
  if (!events || events.length === 0) return null;
  const payments: DividendPayment[] = [];
  for (const event of events) {
    if (event.exDate <= start) continue;
    const session = points.find(([date]) => date >= event.exDate);
    if (!session) continue;
    const amount = event.netAdjustedAmount;
    if (event.basisUnverified || amount === null || amount / session[1] > MAX_DIVIDEND_SHARE) return null;
    payments.push({ exDate: event.exDate, amount });
  }
  return payments.sort((a, b) => a.exDate.localeCompare(b.exDate));
}

/** First and last dates on which the whole plan can be replayed; null without a common period. */
export function commonPeriod(histories: readonly (readonly PricePoint[])[]): { first: string; last: string } | null {
  if (histories.length === 0 || histories.some((points) => points.length < 2)) return null;
  const first = histories.map((points) => points[0][0]).sort().at(-1)!;
  const last = histories.map((points) => points[points.length - 1][0]).sort().at(-1)!;
  return first < last ? { first, last } : null;
}

/** Yearly rate that turns the payments into `value` on `end`, in %; null under one year. */
export function annualizedReturn(payments: readonly { date: string; amount: number }[], value: number, end: string): number | null {
  if (payments.length === 0 || payments[0].date > addDays(end, -365)) return null;
  const years = payments.map((p) => (Date.parse(end) - Date.parse(p.date)) / (365.25 * DAY_MS));
  const excess = (rate: number) => payments.reduce((sum, p, i) => sum + p.amount * (1 + rate) ** years[i], 0) - value;
  let [low, high] = [-0.9999, 100];
  if (excess(low) > 0 || excess(high) < 0) return null;
  for (let i = 0; i < 100; i++) {
    const middle = (low + high) / 2;
    if (excess(middle) > 0) high = middle;
    else low = middle;
  }
  return low * 100;
}

/**
 * Replays the plan from `start` to `end`; null when a stock has no close yet on `start`, or
 * when the period holds less than two sessions.
 */
export function simulate(assets: readonly SimulatedAsset[], plan: SimulationPlan, start: string, end: string): Simulation | null {
  if (assets.length === 0 || assets.some((a) => a.points.length === 0 || a.points[0][0] > start)) return null;
  const dates = [...new Set(assets.flatMap((a) => a.points.map(([date]) => date)))].filter((d) => d >= start && d <= end).sort();
  if (dates.length < 2) return null;

  const holdings = assets.map((asset) => ({
    asset,
    session: 0,
    close: asset.points[0][1],
    payment: Math.max(0, (asset.payments ?? []).findIndex((p) => p.exDate > dates[0])),
    payments: (asset.payments ?? []).some((p) => p.exDate > dates[0]) ? asset.payments! : [],
    shares: 0,
    cash: 0,
    /** True when money came in and has not been used yet. */
    hasOrder: false,
  }));
  const flows: { date: string; amount: number }[] = [];
  const timeline: Simulation["timeline"] = [];
  let [invested, dividends, fees, keptDividends] = [0, 0, 0, 0];
  let month = 0;
  // Value of one unit of the plan: payments change the number of units, not their value.
  let [unit, peak, maxDrawdown, previous] = [1, 1, 0, 0];

  for (const date of dates) {
    let paid = 0;
    while (date < end && monthsBefore(start, -month) <= date) {
      paid += month === 0 ? plan.initial : plan.monthly;
      month++;
    }
    if (paid > 0) {
      flows.push({ date, amount: paid });
      invested += paid;
    }

    let value = 0;
    for (const holding of holdings) {
      const { points } = holding.asset;
      let trades = false;
      while (holding.session < points.length && points[holding.session][0] <= date) {
        holding.close = points[holding.session][1];
        trades = points[holding.session][0] === date;
        holding.session++;
      }
      while (trades && holding.payment < holding.payments.length && holding.payments[holding.payment].exDate <= date) {
        const received = holding.shares * holding.payments[holding.payment].amount!;
        holding.payment++;
        if (received === 0) continue;
        dividends += received;
        if (plan.reinvestDividends) {
          holding.cash += received;
          holding.hasOrder = true;
        } else keptDividends += received;
      }
      if (paid > 0) {
        holding.cash += paid * holding.asset.weight;
        holding.hasOrder = true;
      }
      if (trades && holding.hasOrder) {
        const cost = holding.close * (1 + plan.feePct / 100);
        // The epsilon keeps a payment of exactly n shares from buying n - 1.
        const bought = Math.floor(holding.cash / cost + 1e-9);
        holding.shares += bought;
        holding.cash = Math.max(0, holding.cash - bought * cost);
        fees += bought * (cost - holding.close);
        holding.hasOrder = false;
      }
      value += holding.shares * holding.close + holding.cash;
    }
    value += keptDividends;

    if (previous > 0) unit *= (value - paid) / previous;
    else if (paid > 0) unit = value / paid;
    peak = Math.max(peak, unit);
    maxDrawdown = Math.min(maxDrawdown, (unit / peak - 1) * 100);
    previous = value;
    timeline.push({ date, value, invested });
  }
  if (invested <= 0) return null;

  const last = dates[dates.length - 1];
  return {
    start: dates[0],
    end: last,
    invested,
    value: previous,
    gainPct: (previous / invested - 1) * 100,
    annualizedPct: annualizedReturn(flows, previous, last),
    maxDrawdown,
    dividends,
    fees,
    cash: holdings.reduce((sum, h) => sum + h.cash, 0) + keptDividends,
    positions: holdings.map((h) => ({ symbol: h.asset.symbol, shares: h.shares, value: h.shares * h.close })),
    timeline,
  };
}

/**
 * Value of the same payments following an index (no fee, no dividend, fractions allowed), on
 * the dates of `timeline`; null when the index does not go back to its start.
 */
export function followIndex(timeline: Simulation["timeline"], index: readonly PricePoint[]): { date: string; value: number }[] | null {
  if (timeline.length === 0 || index.length === 0 || index[0][0] > timeline[0].date) return null;
  let [session, level, units, invested] = [0, index[0][1], 0, 0];
  return timeline.map((point) => {
    while (session < index.length && index[session][0] <= point.date) level = index[session++][1];
    units += (point.invested - invested) / level;
    invested = point.invested;
    return { date: point.date, value: units * level };
  });
}

/** Under this number of tested periods, best and worst cases say nothing. */
export const MIN_SCENARIOS = 12;

/** Outcomes of the same plan started on each month of the history. */
export interface Scenarios {
  /** Number of tested periods. */
  count: number;
  /** Periods of this length that fit side by side in the history: the truly distinct ones. */
  distinct: number;
  /** Periods that ended below the amounts paid in. */
  losses: number;
  /** Actual periods; null when fewer than MIN_SCENARIOS were tested. */
  cases: { best: Simulation; median: Simulation; worst: Simulation } | null;
}

/** Replays the plan over every period of `years` years, one start per month of the history. */
export function runScenarios(assets: readonly SimulatedAsset[], plan: SimulationPlan, years: number): Scenarios {
  const period = commonPeriod(assets.map((a) => a.points));
  if (!period) return { count: 0, distinct: 0, losses: 0, cases: null };
  const endOf = (start: string) => monthsBefore(start, -12 * years);
  const outcomes: Simulation[] = [];
  for (let month = 0; ; month++) {
    const start = monthsBefore(period.first, -month);
    if (endOf(start) > period.last) break;
    const outcome = simulate(assets, plan, start, endOf(start));
    if (outcome) outcomes.push(outcome);
  }
  let distinct = 0;
  while (monthsBefore(period.first, -12 * years * (distinct + 1)) <= period.last) distinct++;
  outcomes.sort((a, b) => a.gainPct - b.gainPct);
  return {
    count: outcomes.length,
    distinct,
    losses: outcomes.filter((o) => o.value < o.invested).length,
    cases:
      outcomes.length < MIN_SCENARIOS
        ? null
        : // With an even count, the median is the lower of the two middle periods: a period that really happened.
          { best: outcomes[outcomes.length - 1], median: outcomes[Math.floor((outcomes.length - 1) / 2)], worst: outcomes[0] },
  };
}

/** Whole percentages adding up to 100, as equal as possible. */
export function equalWeights(count: number): number[] {
  return Array.from({ length: count }, (_, i) => Math.floor(100 / count) + (i < 100 % count ? 1 : 0));
}
