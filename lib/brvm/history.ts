/**
 * Price history (FEAT-06): cleaning, merge, performance, risk and total return of daily
 * closes. Pure functions, shared by the server and the front.
 *
 * Sika closes are already adjusted for splits: corporate actions (D12) are never applied to
 * them. After a new split the stored closes are on the old share base until Sika's adjusted
 * sessions are merged; `mergeHistory` then rescales the older ones.
 */
import type { PerformancePeriod, Performances, PricePoint, RiskProfile, TotalReturn } from "./types.js";

/** Kept depth: five years, plus the margin needed to find the five-year reference close. */
const HISTORY_YEARS = 5;
const HISTORY_MARGIN_DAYS = 45;
/** A reference close older than this before its target date is not used. */
const MAX_REFERENCE_GAP_DAYS = 31;
/** Fewest daily returns behind a volatility. */
const MIN_RISK_RETURNS = 40;
/** Usual number of sessions per year, to annualize a daily volatility. */
const SESSIONS_PER_YEAR = 250;
const DAY_MS = 86_400_000;

/** ISO date `days` after `date` (before when negative). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** ISO date `months` before `date`, clamped to the last day of a shorter month. */
export function monthsBefore(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1 - months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(day, lastDay));
  return first.toISOString().slice(0, 10);
}

/**
 * Sorts the sessions by date and removes the rows that are not sessions: on a public holiday
 * Sika copies the previous row, volume included. `calendar` (trading days of the Composite)
 * also removes the holiday rows of the indices published without a volume.
 */
export function cleanSessions(points: readonly PricePoint[], calendar?: ReadonlySet<string>): PricePoint[] {
  const byDate = new Map<string, PricePoint>();
  for (const point of points) if (Number.isFinite(point[1]) && point[1] > 0) byDate.set(point[0], point);
  const sorted = [...byDate.values()].sort((a, b) => a[0].localeCompare(b[0]));
  const days = calendar && calendar.size > 0 ? [...calendar].sort() : null;
  return sorted.filter(([date, close, volume], i) => {
    const previous = sorted[i - 1];
    if (previous && volume && previous[1] === close && previous[2] === volume) return false;
    if (!days || date < days[0]) return true;
    // After the last known trading day, an unchanged close is taken for a holiday copy.
    if (date > days[days.length - 1]) return previous?.[1] !== close;
    return calendar!.has(date);
  });
}

/** Ratio between Sika's re-adjusted closes and the stored ones, 1 when they agree or cannot tell. */
function rebaseRatio(stored: readonly PricePoint[], incoming: readonly PricePoint[]): number {
  const closes = new Map(stored.map(([date, close]) => [date, close]));
  const ratios = incoming.flatMap(([date, close]) => (closes.has(date) ? [close / closes.get(date)!] : []));
  if (ratios.length < 5) return 1;
  // Sessions recorded since the split already agree: the oldest shared one is on the old base.
  const ratio = ratios[0];
  const agreeing = ratios.filter((r) => Math.abs(r / ratio - 1) < 0.01).length;
  return Math.abs(ratio - 1) > 0.05 && agreeing >= ratios.length * 0.6 ? ratio : 1;
}

/**
 * Merges freshly read sessions into a stored history. The new sessions replace everything
 * stored between their first and last dates; a stored volume survives a session read without
 * one. When Sika has re-adjusted its closes after a split, the older sessions are rescaled.
 */
export function mergeHistory(stored: readonly PricePoint[], incoming: readonly PricePoint[]): PricePoint[] {
  if (incoming.length === 0) return [...stored];
  const first = incoming[0][0];
  const last = incoming[incoming.length - 1][0];
  const ratio = rebaseRatio(stored, incoming);
  const known = new Map(stored.map((point) => [point[0], point]));
  const older = stored
    .filter(([date]) => date < first)
    .map(([date, close, volume]): PricePoint =>
      ratio === 1 ? [date, close, volume] : [date, Math.round(close * ratio * 100) / 100, volume === null ? null : Math.round(volume / ratio)]
    );
  const fresh = incoming.map(([date, close, volume]): PricePoint => {
    const same = known.get(date);
    return [date, close, volume ?? (same && same[1] === close ? same[2] : null)];
  });
  const merged = [...older, ...fresh, ...stored.filter(([date]) => date > last)];
  const oldest = addDays(monthsBefore(merged[merged.length - 1][0], HISTORY_YEARS * 12), -HISTORY_MARGIN_DAYS);
  return merged.filter(([date]) => date >= oldest);
}

/**
 * Sessions after the last break of the series. The BRVM limits a daily move to 7.5 %: a larger
 * jump means a change of share base not yet adjusted by Sika, never a performance.
 */
export function continuousSessions(points: readonly PricePoint[]): readonly PricePoint[] {
  for (let i = points.length - 1; i > 0; i--) {
    const ratio = points[i][1] / points[i - 1][1];
    const days = (Date.parse(points[i][0]) - Date.parse(points[i - 1][0])) / DAY_MS;
    if (Math.max(ratio, 1 / ratio) > Math.max(1.2, 1.08 ** days)) return points.slice(i);
  }
  return points;
}

/** Last session on or before `target`, unless it is too old to stand for that date. */
function referenceSession(points: readonly PricePoint[], target: string): PricePoint | null {
  let found: PricePoint | null = null;
  for (const point of points) {
    if (point[0] > target) break;
    found = point;
  }
  return found && found[0] >= addDays(target, -MAX_REFERENCE_GAP_DAYS) ? found : null;
}

/** Date of the reference close of a period ending on `last`. */
export function periodStart(period: PerformancePeriod, last: string): string {
  switch (period) {
    case "w1":
      return addDays(last, -7);
    case "m1":
      return monthsBefore(last, 1);
    case "m3":
      return monthsBefore(last, 3);
    case "m6":
      return monthsBefore(last, 6);
    case "ytd":
      return `${Number(last.slice(0, 4)) - 1}-12-31`;
    case "y1":
      return monthsBefore(last, 12);
    case "y5":
      return monthsBefore(last, 60);
  }
}

/**
 * Sessions of a period, reference close included; null when the history does not go back to
 * its start (a shorter span would be shown under a wrong name).
 */
export function sessionsOfPeriod(points: readonly PricePoint[], period: PerformancePeriod): PricePoint[] | null {
  const usable = continuousSessions(points);
  if (usable.length < 2) return null;
  const reference = referenceSession(usable, periodStart(period, usable[usable.length - 1][0]));
  return reference ? usable.filter(([date]) => date >= reference[0]) : null;
}

/** Price change over a period, dividends left out, in %; null when the history is too short. */
export function periodPerformance(points: readonly PricePoint[], period: PerformancePeriod): number | null {
  const sessions = sessionsOfPeriod(points, period);
  return sessions && sessions.length > 1 ? (sessions[sessions.length - 1][1] / sessions[0][1] - 1) * 100 : null;
}

/** Performances shown in the stocks table. */
export function computePerformances(points: readonly PricePoint[]): Performances {
  const value = (period: PerformancePeriod) => {
    const performance = periodPerformance(points, period);
    return performance === null ? null : Math.round(performance * 100) / 100;
  };
  return { w1: value("w1"), m1: value("m1"), ytd: value("ytd"), y1: value("y1"), y5: value("y5") };
}

/**
 * Risk and liquidity over the last 12 months, or over the shorter history available (`from`
 * and `sessions` tell which). `calendar` holds the trading days of the market: a stock has no
 * row on a day without a trade.
 */
export function computeRisk(points: readonly PricePoint[], calendar: readonly string[]): RiskProfile | null {
  const usable = continuousSessions(points);
  if (usable.length === 0) return null;
  const start = monthsBefore(usable[usable.length - 1][0], 12);
  const sessions = usable.filter(([date]) => date >= start);
  const returns = sessions.slice(1).map(([, close], i) => Math.log(close / sessions[i][1]));
  if (returns.length < MIN_RISK_RETURNS) return null;

  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + (r - mean) ** 2, 0) / (returns.length - 1);

  let peak = sessions[0];
  let worst = { drop: 0, from: sessions[0][0], to: sessions[0][0] };
  for (const session of sessions) {
    if (session[1] > peak[1]) peak = session;
    const drop = (session[1] / peak[1] - 1) * 100;
    if (drop < worst.drop) worst = { drop, from: peak[0], to: session[0] };
  }

  const from = sessions[0][0];
  const to = sessions[sessions.length - 1][0];
  const tradingDays = calendar.filter((date) => date >= from && date <= to);
  const traded = new Set(sessions.map(([date]) => date));
  // A calendar starting later than the stock's history would hide untraded days.
  const isCovered = calendar.length > 0 && calendar[0] <= from && calendar[calendar.length - 1] >= to;
  return {
    from,
    to,
    sessions: sessions.length,
    volatility: Math.sqrt(variance * SESSIONS_PER_YEAR) * 100,
    maxDrawdown: worst.drop,
    drawdownFrom: worst.drop < 0 ? worst.from : null,
    drawdownTo: worst.drop < 0 ? worst.to : null,
    untradedShare: isCovered ? (tradingDays.filter((date) => !traded.has(date)).length / tradingDays.length) * 100 : null,
  };
}

/** Net dividend on the current share base; `amount` is null when it could not be established. */
export type DividendPayment = { exDate: string; amount: number | null };

/** Dividend above this share of the price: amount and price are not on the same share base. */
const MAX_DIVIDEND_SHARE = 0.3;

/**
 * Return over `sessions` with each net dividend reinvested at the close of its ex-date. Null
 * when no detachment is known for the stock or when an amount of the period is uncertain: a
 * partial figure would look exact.
 */
export function computeTotalReturn(sessions: readonly PricePoint[], payments: readonly DividendPayment[]): TotalReturn | null {
  if (sessions.length < 2 || payments.length === 0) return null;
  const [start] = sessions[0];
  const [end, lastClose] = sessions[sessions.length - 1];
  let factor = lastClose / sessions[0][1];
  let dividends = 0;
  for (const { exDate, amount } of payments) {
    if (exDate <= start || exDate > end) continue;
    const session = sessions.find(([date]) => date >= exDate);
    if (amount === null || !session || amount / session[1] > MAX_DIVIDEND_SHARE) return null;
    factor *= 1 + amount / session[1];
    dividends++;
  }
  return { value: (factor - 1) * 100, dividends };
}

/** Closes indexed to 100 on the first session of `points`. */
export function indexTo100(points: readonly PricePoint[]): { date: string; value: number }[] {
  return points.map(([date, close]) => ({ date, value: (close / points[0][1]) * 100 }));
}
