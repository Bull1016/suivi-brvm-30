/** Easter Sunday of a year (Gregorian computus), at midnight UTC. */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(Date.UTC(year, Math.floor(n / 31) - 1, (n % 31) + 1));
}

/** Public holidays of Côte d'Ivoire with a fixed date ("MM-DD"); the BRVM is closed on them. */
const FIXED_HOLIDAYS = ["01-01", "05-01", "08-07", "08-15", "11-01", "11-15", "12-25"];
/** Days after Easter Sunday: Easter Monday, Ascension, Whit Monday. */
const EASTER_OFFSETS = [1, 39, 50];

/** Trading hours in UTC (Abidjan time): pre-opening at 9:00, close at 15:00. */
const OPEN_HOUR = 9;
const CLOSE_HOUR = 15;

/**
 * Whether the BRVM is in its normal trading hours. Muslim holidays (announced by notice) and
 * the shortened sessions before a holiday are not known here: the label must say so.
 */
export function isMarketOpen(now: Date): boolean {
  const day = now.getUTCDay();
  if (day === 0 || day === 6) return false;
  const iso = now.toISOString().slice(0, 10);
  if (FIXED_HOLIDAYS.includes(iso.slice(5))) return false;
  const easter = easterSunday(now.getUTCFullYear()).getTime();
  if (EASTER_OFFSETS.some((offset) => new Date(easter + offset * 86_400_000).toISOString().slice(0, 10) === iso)) return false;
  return now.getUTCHours() >= OPEN_HOUR && now.getUTCHours() < CLOSE_HOUR;
}
