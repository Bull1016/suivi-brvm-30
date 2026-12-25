/**
 * Loads up to five years of daily closes from Sika Finance into Redis (FEAT-06). To be run by
 * an operator, once, then again for a stock whose history must be rebuilt.
 *
 *   npm run history:backfill -- --dry-run SNTS     # reads one stock, writes nothing
 *   npm run history:backfill -- SNTS BOAB BRVMC    # some stocks or indices
 *   npm run history:backfill -- --all              # the 30 stocks and the 3 indices (about 700 requests)
 *
 * Requests are spaced by 1.5 s. A ticker is saved as soon as it is complete: after an
 * interruption, run the script again for the remaining ones.
 */
import { pathToFileURL } from "node:url";
import { addDays, cleanSessions } from "../lib/brvm/history.js";
import { fetchHistoryRange, HISTORY_RANGE_DAYS, INDEX_CODES } from "../lib/brvm/scrape.js";
import type { PricePoint } from "../lib/brvm/types.js";

const REQUEST_DELAY_MS = 1500;
/** Five years, plus the margin kept by the store. */
const DEPTH_DAYS = 5 * 366 + 45;
/** Two empty ranges in a row (about six months): the ticker was not listed yet. */
const EMPTY_RANGES_BEFORE_STOP = 2;

const USAGE = `Usage: npm run history:backfill -- [--dry-run] (--all | SYMB…)
  SYMB        titre de l'indice ou indice (${INDEX_CODES.join(", ")})
  --all       les 30 titres et les 3 indices
  --dry-run   lit Sika Finance sans rien enregistrer`;

/** What to load; built from the command line. */
export type BackfillOptions = { all: boolean; dryRun: boolean; symbols: string[] };

/** Parses the command line; throws with a readable message on an invalid option. */
export function parseBackfillArgs(argv: string[]): BackfillOptions {
  const options: BackfillOptions = { all: false, dryRun: false, symbols: [] };
  for (const arg of argv) {
    if (arg === "--all") options.all = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (/^[A-Z0-9]{2,10}$/.test(arg)) options.symbols.push(arg);
    else throw new Error(`Option inconnue : "${arg}".`);
  }
  if (options.all === options.symbols.length > 0) throw new Error("Indiquez soit --all, soit des symboles.");
  return options;
}

/** Reads the history of one ticker, range after range from `today` back, oldest session first. */
export async function loadHistory(
  ticker: string,
  today: string,
  fetchRange: typeof fetchHistoryRange = fetchHistoryRange,
  delayMs: number = REQUEST_DELAY_MS
): Promise<PricePoint[]> {
  const oldest = addDays(today, -DEPTH_DAYS);
  const points: PricePoint[] = [];
  let empty = 0;
  for (let to = today; to >= oldest && empty < EMPTY_RANGES_BEFORE_STOP; ) {
    const from = addDays(to, -(HISTORY_RANGE_DAYS - 1));
    const range = await fetchRange(ticker, from, to);
    empty = range.length === 0 ? empty + 1 : 0;
    points.push(...range);
    to = addDays(from, -1);
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return points;
}

/** Command-line entry point. */
async function main(): Promise<number> {
  await import("dotenv/config");
  let options: BackfillOptions;
  try {
    options = parseBackfillArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${USAGE}`);
    return 1;
  }
  const hasRedis = Boolean(process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL);
  if (!hasRedis && !options.dryRun) {
    console.error("Redis n'est pas configuré : rien ne serait conservé. Utilisez --dry-run pour un essai.");
    return 1;
  }

  // Imported after dotenv: the store reads the Redis variables.
  const { getPriceHistory, getState, recordPriceHistory, refreshPerformances, withStockLock } = await import("../lib/brvm/store.js");
  const { stocks } = await getState();
  const tickers = new Map<string, string>([
    // The Composite comes first: it gives the trading days used to clean the other indices.
    ...INDEX_CODES.map((code) => [code, code] as const),
    ...stocks.map((s) => [s.symbol, `${s.symbol}.${s.country}`] as const),
  ]);
  const codes = options.all ? [...tickers.keys()] : options.symbols;
  const unknown = codes.filter((code) => !tickers.has(code));
  if (unknown.length > 0) {
    console.error(`Symboles inconnus : ${unknown.join(", ")}.`);
    return 1;
  }

  const today = new Date().toISOString().slice(0, 10);
  let calendar = new Set((await getPriceHistory("BRVMC")).map(([date]) => date));
  const failed: string[] = [];
  for (const code of codes) {
    try {
      const raw = await loadHistory(tickers.get(code)!, today);
      const isUnpricedIndex = code !== "BRVMC" && (INDEX_CODES as readonly string[]).includes(code);
      const points = cleanSessions(raw, isUnpricedIndex ? calendar : undefined);
      if (code === "BRVMC") calendar = new Set(points.map(([date]) => date));
      if (points.length === 0) throw new Error("aucune séance");
      if (!options.dryRun) await withStockLock(code, () => recordPriceHistory(code, points));
      console.log(`${code} : ${points.length} séances, du ${points[0][0]} au ${points[points.length - 1][0]}`);
    } catch (error) {
      failed.push(code);
      console.error(`${code} : échec (${error instanceof Error ? error.message : error})`);
    }
  }
  if (!options.dryRun && failed.length < codes.length) await refreshPerformances();
  if (failed.length > 0) console.error(`À relancer : ${failed.join(" ")}`);
  return failed.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error);
      process.exit(1);
    }
  );
}
