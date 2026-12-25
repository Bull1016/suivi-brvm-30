import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import fs from "fs";
import path from "path";
import { Redis } from "@upstash/redis";
import {
  BRVM_30_SIZE,
  DEFAULT_BRVM_30_STOCKS,
  DEFAULT_SYMBOL_SECTOR_MAP,
  REPOSITORY_COMPOSITION_VERSION,
  SYMBOL_ALIASES,
} from "./constants.js";
import { computePerformances, mergeHistory } from "./history.js";
import { normalizeCountryCode, processStockDividends } from "./process.js";
import type {
  AuditEntry,
  BrvmState,
  BulletinAnalysis,
  BulletinItem,
  CompanyDescription,
  CompositionEntry,
  CorporateAction,
  DividendHistory,
  PendingComposition,
  PricePoint,
  QualitativeProfile,
  StockData,
  StockFundamentalsRecord,
} from "./types.js";

/** Single state document used before Sprint 3; migrated then deleted on first access. */
const KEY_LEGACY_STATE = "brvm:state";
/** Composition list, version, lastSync and composition control (Sprint 3). */
const KEY_META = "brvm:meta";
/** Prefix of the per-stock hashes (fields "quote" and "dividends"). */
const KEY_STOCK_PREFIX = "brvm:stock:";
/** Prefix of the per-stock dividend locks. */
const KEY_STOCK_LOCK_PREFIX = "brvm:lock:stock:";
const KEY_SYNCING = "brvm:syncing";
const KEY_SECTORS = "brvm:sectors";
const KEY_DIV_CURSOR = "brvm:div-cursor";
/** Prefix of the daily closes, one key per stock or index (FEAT-06): never read with the list. */
const KEY_HISTORY_PREFIX = "brvm:history:";
/** Corporate actions of every stock (D12), written from /admin. */
const KEY_CORPORATE_ACTIONS = "brvm:corporate-actions";
/** Prefix of the per-stock admin journals (D18), Redis lists, newest first. */
const KEY_AUDIT_PREFIX = "brvm:audit:";
/** Prefix of the AI qualitative proposals awaiting an operator (D8). */
const KEY_QUALITATIVE_PENDING_PREFIX = "brvm:qualitative-pending:";
/** A proposal left unreviewed expires after 30 days, like the other AI caches. */
export const QUALITATIVE_PENDING_TTL_SECONDS = 30 * 24 * 60 * 60;
/** Entries kept per stock journal. */
export const AUDIT_LOG_MAX_ENTRIES = 500;

/** Redis keys of the AI and bulletin caches, shared with scripts/purge-cache.ts (audit M-05). */
export const CACHE_KEYS = {
  /** One key per sourced company description, "SYMB.pays" (format v2, Sprint 3, audit M-06). */
  description: (key: string) => `brvm:description:v2:${key}`,
  descriptionPattern: "brvm:description:v2:*",
  /** Unsourced descriptions (string) cached before Sprint 3; removed by `cache:purge --legacy-descriptions`. */
  legacyDescription: (key: string) => `brvm:description:${key}`,
  legacyDescriptionPattern: "brvm:description:*",
  legacyDescriptionPrefixV2: "brvm:description:v2:",
  /** Hash used before Sprint 2, without expiration; removed by `cache:purge --legacy`. */
  legacyDescriptions: "brvm:descriptions",
  /** One key per bulletin analysis, "AAAAMMJJ". */
  bulletinAnalysis: (dateCode: string) => `brvm:bulletin:${dateCode}`,
  bulletinAnalysisPattern: "brvm:bulletin:*",
  /** List of the latest official bulletins (BOC). */
  bulletinList: "brvm:bulletins",
} as const;

const DAY_SECONDS = 24 * 60 * 60;
/** Lifetime of a cached company description (AI-generated or seed). */
export const DESCRIPTION_TTL_SECONDS = 30 * DAY_SECONDS;
/** Lifetime of a cached bulletin analysis. */
export const BULLETIN_ANALYSIS_TTL_SECONDS = 30 * DAY_SECONDS;
/** Lifetime of the cached list of bulletins. */
export const BULLETIN_LIST_TTL_SECONDS = 60 * 60;

/** Lifetime of the state lock: bounds a crashed holder, above the 60 s function limit. */
const STATE_LOCK_TTL_SECONDS = 90;
/** Default time a writer waits for the state lock before giving up (409). */
const STATE_LOCK_WAIT_MS = 5000;

/** Operation holding the state lock; only "quotations" is reported to the UI as syncing. */
export type StateLockKind = "quotations" | "composition" | "maintenance";

/** Raised when the state lock stays held by another writer beyond the wait budget. */
export class StateLockBusyError extends Error {
  constructor() {
    super("L'état est en cours de mise à jour par une autre opération.");
    this.name = "StateLockBusyError";
  }
}

/** Token of the lock held by the current async call chain (re-entrant acquisitions). */
const lockContext = new AsyncLocalStorage<{ token: string }>();
/** Symbols whose stock lock is held by the current async call chain. */
const stockLockContext = new AsyncLocalStorage<Set<string>>();
/** In-memory locks (no Redis), by lock key. */
const memoryLocks = new Map<string, { token: string; expiresAt: number }>();

/** Releases the Redis lock only when it still holds our token. */
const RELEASE_LOCK_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

/** Composition shipped with the repository, used as the default active version. */
export const COMPOSITION_VERSION = REPOSITORY_COMPOSITION_VERSION;

/** Metadata (composition control, market indices) that must never be lost by a stocks write or reconciliation. */
const COMPOSITION_CONTROL_FIELDS = [
  "lastAnalyzedAvisUrl",
  "lastCompositionCheckUrl",
  "lastCompositionCheckAt",
  "lastUnchangedAvisUrl",
  "pendingComposition",
  "indices",
  "sessionDate",
  "performances",
  "historyDate",
] as const satisfies readonly (keyof BrvmState)[];


/** In-memory cache entry with the same lifetime as its Redis counterpart. */
type Expiring<T> = { value: T; expiresAt: number };

const memoryDescriptions = new Map<string, Expiring<CompanyDescription>>();
let memorySectors: Record<string, string> | null = null;
let memoryDivCursor = 0;
const memoryBulletins = new Map<string, Expiring<BulletinAnalysis>>();

/** Returns a live in-memory entry, dropping it once expired. */
function readExpiring<T>(map: Map<string, Expiring<T>>, key: string): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

/** Stores an in-memory entry for `ttlSeconds`. */
function writeExpiring<T>(map: Map<string, Expiring<T>>, key: string, value: T, ttlSeconds: number): void {
  map.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

let redisClient: Redis | null | undefined;

/** Ensures persisted stock country values remain safe for every consumer. */
function normalizeStateCountries(state: BrvmState): BrvmState {
  let changed = false;
  const stocks = state.stocks.map((stock) => {
    const country = normalizeCountryCode(stock.country);
    if (country === stock.country) return stock;
    changed = true;
    return { ...stock, country };
  });
  return changed ? { ...state, stocks } : state;
}

/** Copies composition control metadata so a state rewrite never loses it. */
function copyCompositionControl<T extends object>(state: T, source?: Partial<BrvmState>): T {
  if (!source) return state;
  for (const field of COMPOSITION_CONTROL_FIELDS) {
    const value = source[field];
    if (value !== undefined) {
      (state as unknown as Record<string, unknown>)[field] = value;
    }
  }
  return state;
}

/** Reports whether a persisted state holds a composition confirmed from an official avis. */
export function isConfirmedComposition(state: BrvmState): boolean {
  return Boolean(state.lastAnalyzedAvisUrl) && state.compositionVersion !== COMPOSITION_VERSION;
}

/** Returns the cached Redis client when persistence credentials are configured. */
function getRedis(): Redis | null {
  if (redisClient !== undefined) return redisClient;

  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (url && token) {
    redisClient = new Redis({ url, token });
    return redisClient;
  }

  redisClient = null;
  return null;
}

/** Builds the initial stock collection from repository defaults. */
function seedStocksFromDefaults(): StockData[] {
  // Every seeded stock is "pending" with null market data (no invented price).
  return DEFAULT_BRVM_30_STOCKS.map((s) => processStockDividends(s));
}

/** Reads and parses a JSON seed file from supported runtime locations. */
function readJsonFile<T>(relativePath: string): T | null {
  const candidates = [
    path.join(process.cwd(), relativePath),
    path.join(process.cwd(), "..", relativePath),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
      }
    } catch (err) {
      console.error(`Failed to read ${filePath}:`, err);
    }
  }
  return null;
}

/** Shape of data/stocks_cache.json, the repository seed state. */
export type SeedCacheFile = {
  stocks?: StockData[];
  lastSyncTime?: string;
  lastSync?: string;
  compositionVersion?: string;
  lastAnalyzedAvisUrl?: string;
  lastCompositionCheckUrl?: string;
  lastCompositionCheckAt?: string;
  pendingComposition?: BrvmState["pendingComposition"];
};

/** Loads the initial stock state from cache data or repository defaults. */
function loadSeedState(): BrvmState {
  return buildSeedState(readJsonFile<SeedCacheFile>("data/stocks_cache.json"));
}

/** Builds the seed state from the cache file contents, or from the composition when it is missing. */
export function buildSeedState(cached: SeedCacheFile | null): BrvmState {
  if (cached?.stocks && Array.isArray(cached.stocks) && cached.stocks.length > 0) {
    const lastSyncTime = typeof cached.lastSyncTime === "string" ? cached.lastSyncTime.trim() : "";
    const legacyLastSync = typeof cached.lastSync === "string" ? cached.lastSync.trim() : "";
    return copyCompositionControl(
      {
        stocks: cached.stocks.map((s) => processStockDividends(s)),
        lastSync: lastSyncTime || legacyLastSync,
        compositionVersion: cached.compositionVersion || COMPOSITION_VERSION,
      },
      cached as BrvmState
    );
  }
  return {
    stocks: seedStocksFromDefaults(),
    lastSync: "",
    compositionVersion: COMPOSITION_VERSION,
  };
}

/** Reconciles a persisted state with the official BRVM 30 composition (Avis 289-2026). */
export function reconcileState(stored: BrvmState): BrvmState {
  const seedStocks = seedStocksFromDefaults();
  const seedMap = new Map(seedStocks.map((s) => [s.symbol, s]));

  const existingMap = new Map<string, StockData>();
  for (const stock of stored?.stocks || []) {
    let sym = (stock.symbol || "").toUpperCase();
    if (SYMBOL_ALIASES[sym]) sym = SYMBOL_ALIASES[sym];
    if (seedMap.has(sym)) {
      existingMap.set(sym, stock);
    }
  }

  const reconciledStocks: StockData[] = seedStocks.map((seed) => {
    const existing = existingMap.get(seed.symbol);
    if (!existing) return seed;

    const merged = {
      ...seed,
      ...existing,
      symbol: seed.symbol,
      name: seed.name,
      country: seed.country,
      sector: seed.sector || existing.sector,
      // Never fill a missing history from the seed: no data means no dividend.
      dividends: existing.dividends ?? [],
    };
    return processStockDividends(merged);
  });

  return copyCompositionControl(
    {
      stocks: reconciledStocks,
      lastSync: stored?.lastSync || "",
      // A composition confirmed from an official avis must never be reset to the repository one.
      compositionVersion: isConfirmedComposition(stored) ? stored.compositionVersion : COMPOSITION_VERSION,
      lastAnalyzedAvisUrl: isConfirmedComposition(stored) ? stored.lastAnalyzedAvisUrl : undefined,
    },
    stored
  );
}

/** Aligns a stored state on the repository rules; returns null when nothing has to change. */
function repairState(stored: BrvmState): BrvmState | null {
  if (needsRepositoryReconciliation(stored)) return reconcileState(stored);
  const normalized = normalizeStateCountries(stored);
  return normalized === stored ? null : normalized;
}

/**
 * Reports whether a persisted state must be aligned on the repository composition.
 * A composition confirmed from an official avis is authoritative and left untouched.
 */
function needsRepositoryReconciliation(state: BrvmState): boolean {
  if (isConfirmedComposition(state)) return false;
  return state.compositionVersion !== COMPOSITION_VERSION || state.stocks.length !== BRVM_30_SIZE;
}

// ---------------------------------------------------------------------------
// Persisted model (Sprint 3): one metadata key + one hash per stock.
//
//   brvm:meta           JSON  composition list, version, lastSync, composition control
//   brvm:stock:<SYMB>   hash  field "quote"     market data   (written under the state lock)
//                             field "dividends" history       (written under the stock lock)
//                             fields "market", "financials", "dividendEvents", "qualitative"
//                             fundamental analysis            (written under the stock lock)
//
// The two fields are written separately, so a quotation sync and a dividend sync of
// the same stock can no longer overwrite each other. Streak, dividend status and latest
// dividend are derived on read (they depend on today's date).
// ---------------------------------------------------------------------------

/** Market data of one stock, field "quote" of brvm:stock:<SYMB>. */
type StoredQuote = Pick<StockData, "currentPrice" | "high" | "low" | "variation" | "sector" | "lastUpdated" | "source">;

/** Dividend history of one stock, field "dividends" of brvm:stock:<SYMB>. */
type StoredDividends = { dividends: DividendHistory[]; updatedAt: string };

/** Persisted record of one stock; a missing field means "no data yet". */
type StockRecord = { quote?: StoredQuote; dividends?: StoredDividends } & StockFundamentalsRecord;

/** Fundamental fields of a stock record (docs/PLAN_ANALYSE_FONDAMENTALE.md §4.2). */
const FUNDAMENTAL_FIELDS = ["market", "financials", "dividendEvents", "qualitative"] as const satisfies readonly (keyof StockFundamentalsRecord)[];

/** Market fields of a stock record, deleted when the stock leaves the composition. */
const MARKET_FIELDS = ["quote", "dividends"] as const satisfies readonly (keyof StockRecord)[];

/** Content of brvm:meta: everything in BrvmState except the per-stock data. */
type StoredMeta = Omit<BrvmState, "stocks"> & { composition: CompositionEntry[] };

/** Redis key of one stock record. */
export function stockKey(symbol: string): string {
  return `${KEY_STOCK_PREFIX}${symbol}`;
}

let memoryMeta: StoredMeta | null = null;
const memoryRecords = new Map<string, StockRecord>();

/** Reads brvm:meta. */
async function readMeta(): Promise<StoredMeta | null> {
  const redis = getRedis();
  if (redis) return await redis.get<StoredMeta>(KEY_META);
  return memoryMeta ? structuredClone(memoryMeta) : null;
}

/** Writes brvm:meta. */
async function writeMeta(meta: StoredMeta): Promise<void> {
  const redis = getRedis();
  if (redis) {
    await redis.set(KEY_META, meta);
    return;
  }
  memoryMeta = structuredClone(meta);
}

/** Reads the records of the given stocks in a single round trip. */
async function readRecords(symbols: string[]): Promise<Map<string, StockRecord>> {
  const records = new Map<string, StockRecord>();
  const redis = getRedis();
  if (redis) {
    if (symbols.length === 0) return records;
    const pipeline = redis.pipeline();
    for (const symbol of symbols) pipeline.hgetall(stockKey(symbol));
    const results = (await pipeline.exec()) as (StockRecord | null)[];
    symbols.forEach((symbol, i) => {
      if (results[i]) records.set(symbol, results[i] as StockRecord);
    });
    return records;
  }
  for (const symbol of symbols) {
    const record = memoryRecords.get(symbol);
    if (record) records.set(symbol, structuredClone(record));
  }
  return records;
}

/** Writes one field of several stock records in a single round trip. */
async function writeRecordFields(fields: { symbol: string; record: StockRecord }[]): Promise<void> {
  if (fields.length === 0) return;
  const redis = getRedis();
  if (redis) {
    const pipeline = redis.pipeline();
    for (const { symbol, record } of fields) pipeline.hset(stockKey(symbol), record as Record<string, unknown>);
    await pipeline.exec();
    return;
  }
  for (const { symbol, record } of fields) {
    memoryRecords.set(symbol, { ...memoryRecords.get(symbol), ...structuredClone(record) });
  }
}

/**
 * Retires the record of a stock that left the composition: market data and dividends are
 * deleted, while fundamental fields (manual entries, plan phase 3) are kept so that they
 * are found again if the stock re-enters the index. Only the market fields are removed
 * (HDEL), so a failure can never lose the kept fields. Caller holds the stock lock.
 */
async function retireRecord(symbol: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    await redis.hdel(stockKey(symbol), ...MARKET_FIELDS);
    return;
  }
  const record = memoryRecords.get(symbol);
  const kept: StockRecord = {};
  for (const field of FUNDAMENTAL_FIELDS) {
    if (record?.[field] !== undefined) (kept as Record<string, unknown>)[field] = record[field];
  }
  if (Object.keys(kept).length > 0) memoryRecords.set(symbol, structuredClone(kept));
  else memoryRecords.delete(symbol);
}

/** Splits a state into its metadata (composition list + control fields). */
function metaFromState(state: BrvmState): StoredMeta {
  const meta: StoredMeta = {
    lastSync: state.lastSync || "",
    compositionVersion: state.compositionVersion || COMPOSITION_VERSION,
    composition: state.stocks.map((s) => ({
      symbol: s.symbol,
      name: s.name,
      country: normalizeCountryCode(s.country),
      sector: s.sector,
    })),
  };
  return copyCompositionControl(meta, state);
}

/** Market data of a stock, as stored in its "quote" field. */
function quoteFromStock(stock: StockData): StoredQuote {
  return {
    currentPrice: stock.currentPrice,
    high: stock.high,
    low: stock.low,
    variation: stock.variation,
    sector: stock.sector,
    lastUpdated: stock.lastUpdated || "",
    source: stock.source,
  };
}

/** Latest of two ISO timestamps ("" when both are empty). */
function latestTimestamp(a: string | undefined, b: string | undefined): string {
  return (a || "") > (b || "") ? a || "" : b || "";
}

/** BrvmState fields held by brvm:meta (everything but the composition list). */
function controlFromMeta(meta: StoredMeta): Omit<BrvmState, "stocks"> {
  const control: Omit<BrvmState, "stocks"> & { composition?: CompositionEntry[] } = { ...meta };
  delete control.composition;
  return control;
}

/** Rebuilds the served state from brvm:meta and the stock records. */
function assembleState(meta: StoredMeta, records: Map<string, StockRecord>): BrvmState {
  const stocks = meta.composition.map((entry) => {
    const record = records.get(entry.symbol);
    const quote = record?.quote;
    const shares = record?.market?.sharesOutstanding ?? null;
    const price = quote?.currentPrice ?? null;
    const stock = processStockDividends(
      {
        name: entry.name,
        symbol: entry.symbol,
        country: entry.country,
        currentPrice: quote?.currentPrice ?? null,
        high: quote?.high ?? null,
        low: quote?.low ?? null,
        variation: quote?.variation ?? null,
        sector: quote?.sector || entry.sector,
        dividends: record?.dividends?.dividends ?? [],
        lastUpdated: latestTimestamp(quote?.lastUpdated, record?.dividends?.updatedAt),
        // A stock never quoted has no market data: it is pending (no invented price).
        source: quote?.source ?? "pending",
      },
      // Empty map: keep the stored sector instead of re-deriving it from the defaults.
      {}
    );
    return {
      ...stock,
      marketCap: price !== null && shares !== null ? Math.round((price * shares) / 1_000_000) : null,
      performances: meta.performances?.[entry.symbol],
    };
  });
  return { ...controlFromMeta(meta), stocks };
}

/** Reads the full served state, or null when brvm:meta does not exist yet. */
async function readAssembledState(): Promise<BrvmState | null> {
  const meta = await readMeta();
  if (!meta) return null;
  const records = await readRecords(meta.composition.map((e) => e.symbol));
  return assembleState(meta, records);
}

/**
 * Writes a complete state, dividends included. Only used to create the model (seed or
 * migration), when no dividend writer can hold a record yet. Caller holds the state lock.
 * brvm:meta is written last: it is the commit marker. An interrupted write leaves no
 * metadata, so readers never see a partial state and the next access starts over.
 */
async function writeFullState(state: BrvmState): Promise<void> {
  const normalized = normalizeStateCountries(state);
  await writeRecordFields(
    normalized.stocks.map((stock) => ({
      symbol: stock.symbol,
      record: {
        quote: quoteFromStock(stock),
        dividends: { dividends: stock.dividends ?? [], updatedAt: "" },
      },
    }))
  );
  await writeMeta(metaFromState(normalized));
}

/**
 * Creates brvm:meta and the stock records on first access: from the pre-Sprint 3 single
 * document brvm:state when it exists (then deleted once the new model reads back
 * correctly), otherwise from the repository seed. Caller holds the state lock.
 */
async function initializeStateModel(): Promise<BrvmState> {
  const existing = await readAssembledState();
  if (existing) return existing;

  const redis = getRedis();
  const legacy = redis ? await redis.get<BrvmState>(KEY_LEGACY_STATE) : null;
  const source = legacy?.stocks?.length ? (repairState(legacy) ?? legacy) : loadSeedState();
  await writeFullState(source);

  const written = await readAssembledState();
  if (!written || written.stocks.length !== source.stocks.length) {
    throw new Error("La migration de l'état vers les clés par titre n'a pas pu être relue.");
  }
  if (redis && legacy) {
    await redis.del(KEY_LEGACY_STATE);
    console.info(`State migrated from ${KEY_LEGACY_STATE} to ${KEY_META} + ${written.stocks.length} stock keys.`);
  }
  return written;
}

/** Returns the persisted stock state, creating, migrating or reconciling it when necessary. */
export async function getState(): Promise<BrvmState> {
  const stored = await readAssembledState();
  const repaired = stored ? repairState(stored) : null;
  if (stored && !repaired) return stored;

  // Create or repair under the lock, from a fresh read. When another writer holds the
  // lock, serve the computed state without writing: that writer, or the next read, persists.
  try {
    return await withStateLock(
      "maintenance",
      async () => {
        const fresh = await initializeStateModel();
        const next = repairState(fresh);
        if (!next) return fresh;
        await saveState(next);
        return next;
      },
      { waitMs: 0 }
    );
  } catch (error) {
    if (!(error instanceof StateLockBusyError)) throw error;
    if (repaired) return repaired;
    // Never initialized and busy: serve the state the initialization would write.
    const redis = getRedis();
    const legacy = redis ? await redis.get<BrvmState>(KEY_LEGACY_STATE) : null;
    const source = legacy?.stocks?.length ? legacy : loadSeedState();
    return repairState(source) ?? normalizeStateCountries(source);
  }
}

/**
 * Persists the market data ("quote") of every stock, then the metadata, then deletes the
 * records of stocks that left the composition. Dividend histories are never written here
 * (see saveStockDividends). Must run inside withStateLock (no lost writes).
 */
export async function saveState(state: BrvmState): Promise<void> {
  if (!lockContext.getStore()) {
    throw new Error("saveState must be called inside withStateLock.");
  }
  const normalized = normalizeStateCountries({
    ...state,
    compositionVersion: state.compositionVersion || COMPOSITION_VERSION,
  });
  const previous = await readMeta();
  const kept = new Set(normalized.stocks.map((s) => s.symbol));
  const removed = (previous?.composition ?? []).map((e) => e.symbol).filter((symbol) => !kept.has(symbol));

  await writeRecordFields(normalized.stocks.map((stock) => ({ symbol: stock.symbol, record: { quote: quoteFromStock(stock) } })));
  await writeMeta(metaFromState(normalized));
  for (const symbol of removed) {
    // Delete under the stock lock: a dividend write in flight finishes first, and any later
    // one sees the new composition and skips (saveStockDividends), so no key is recreated.
    try {
      await withStockLock(symbol, () => retireRecord(symbol));
    } catch (error) {
      if (!(error instanceof StateLockBusyError)) throw error;
      // The composition is already saved: an orphan record is ignored on read.
      console.warn(`Record of ${symbol} left in place: its stock lock stayed busy.`);
    }
  }
}

/**
 * Persists the dividend history of one stock, without touching its market data.
 * Must run inside withStockLock for that symbol. Returns false, without writing, when the
 * stock is no longer in the composition (it left while its history was being scraped).
 */
export async function saveStockDividends(symbol: string, dividends: DividendHistory[], updatedAt: string): Promise<boolean> {
  if (!stockLockContext.getStore()?.has(symbol)) {
    throw new Error(`saveStockDividends must be called inside withStockLock("${symbol}").`);
  }
  const meta = await readMeta();
  if (!meta?.composition.some((entry) => entry.symbol === symbol)) return false;
  await writeRecordFields([{ symbol, record: { dividends: { dividends, updatedAt } } }]);
  return true;
}

/** Returns the fundamental fields of one stock record (empty object when nothing is stored). */
export async function getStockFundamentals(symbol: string): Promise<StockFundamentalsRecord> {
  return (await getStocksFundamentals([symbol]))[0];
}

/** Returns the fundamental fields of several stocks, in the given order, in a single round trip. */
export async function getStocksFundamentals(symbols: string[]): Promise<StockFundamentalsRecord[]> {
  const records = await readRecords(symbols);
  return symbols.map((symbol) => {
    const record = records.get(symbol);
    const fundamentals: StockFundamentalsRecord = {};
    for (const field of FUNDAMENTAL_FIELDS) {
      if (record?.[field] !== undefined) (fundamentals as Record<string, unknown>)[field] = record[field];
    }
    return fundamentals;
  });
}

/**
 * Persists the given fundamental fields of one stock, leaving its other fields untouched.
 * Must run inside withStockLock for that symbol. Returns false, without writing, when the
 * stock is not in the composition.
 */
export async function saveStockFundamentals(
  symbol: string,
  update: StockFundamentalsRecord,
  audit: AuditEntry[] = []
): Promise<boolean> {
  if (!stockLockContext.getStore()?.has(symbol)) {
    throw new Error(`saveStockFundamentals must be called inside withStockLock("${symbol}").`);
  }
  const meta = await readMeta();
  if (!meta?.composition.some((entry) => entry.symbol === symbol)) return false;
  const record: StockRecord = {};
  for (const field of FUNDAMENTAL_FIELDS) {
    if (update[field] !== undefined) (record as Record<string, unknown>)[field] = update[field];
  }
  if (Object.keys(record).length === 0 && audit.length === 0) return true;
  const redis = getRedis();
  if (redis) {
    // One transaction: a change is never saved without its journal entries (D18).
    const tx = redis.multi();
    if (Object.keys(record).length > 0) tx.hset(stockKey(symbol), record as Record<string, unknown>);
    queueAuditEntries(tx, symbol, audit);
    await tx.exec();
    return true;
  }
  if (Object.keys(record).length > 0) await writeRecordFields([{ symbol, record }]);
  await appendAuditEntries(symbol, audit);
  return true;
}

const memoryHistories = new Map<string, PricePoint[]>();

/** Returns the stored daily closes of a stock or an index, oldest first ([] when none). */
export async function getPriceHistory(code: string): Promise<PricePoint[]> {
  const redis = getRedis();
  if (redis) return (await redis.get<PricePoint[]>(`${KEY_HISTORY_PREFIX}${code}`)) ?? [];
  return structuredClone(memoryHistories.get(code) ?? []);
}

/**
 * Merges sessions into the history of a stock or an index and returns the result. Must run
 * inside withStockLock for that code (an index code is locked the same way).
 */
export async function recordPriceHistory(code: string, sessions: readonly PricePoint[]): Promise<PricePoint[]> {
  if (!stockLockContext.getStore()?.has(code)) {
    throw new Error(`recordPriceHistory must be called inside withStockLock("${code}").`);
  }
  const merged = mergeHistory(await getPriceHistory(code), sessions);
  if (sessions.length === 0) return merged;
  const redis = getRedis();
  if (redis) await redis.set(`${KEY_HISTORY_PREFIX}${code}`, merged);
  else memoryHistories.set(code, structuredClone(merged));
  return merged;
}

/** Recomputes the served performances from the stored histories (after a backfill). */
export async function refreshPerformances(): Promise<void> {
  await getState();
  await withStateLock("maintenance", async () => {
    const state = await getState();
    const entries = await Promise.all(
      state.stocks.map(async ({ symbol }) => [symbol, computePerformances(await getPriceHistory(symbol))] as const)
    );
    await saveState({ ...state, performances: Object.fromEntries(entries) });
  });
}

let memoryCorporateActions: CorporateAction[] = [];

/** Returns every recorded corporate action (all stocks). */
export async function getCorporateActions(): Promise<CorporateAction[]> {
  const redis = getRedis();
  if (redis) return (await redis.get<CorporateAction[]>(KEY_CORPORATE_ACTIONS)) ?? [];
  return structuredClone(memoryCorporateActions);
}

/**
 * Replaces the corporate actions list, with the journal entries of the change on `symbol`
 * in the same transaction (D18). Must run inside withStateLock (single writer).
 */
export async function saveCorporateActions(
  actions: CorporateAction[],
  journal?: { symbol: string; entries: AuditEntry[] }
): Promise<void> {
  if (!lockContext.getStore()) {
    throw new Error("saveCorporateActions must be called inside withStateLock.");
  }
  const redis = getRedis();
  if (redis) {
    const tx = redis.multi();
    tx.set(KEY_CORPORATE_ACTIONS, actions);
    if (journal) queueAuditEntries(tx, journal.symbol, journal.entries);
    await tx.exec();
    return;
  }
  memoryCorporateActions = structuredClone(actions);
  if (journal) await appendAuditEntries(journal.symbol, journal.entries);
}

const memoryAudit = new Map<string, AuditEntry[]>();

/** Redis key of the admin journal of one stock. */
export function auditKey(symbol: string): string {
  return `${KEY_AUDIT_PREFIX}${symbol}`;
}

/** Queues the journal writes of `entries` on a Redis pipeline or transaction. */
function queueAuditEntries(tx: ReturnType<Redis["multi"]>, symbol: string, entries: AuditEntry[]): void {
  if (entries.length === 0) return;
  // LPUSH puts each value at the head in turn: pushing in chronological order leaves the newest first.
  tx.lpush(auditKey(symbol), ...entries);
  tx.ltrim(auditKey(symbol), 0, AUDIT_LOG_MAX_ENTRIES - 1);
}

/** Prepends entries to a stock journal, keeping the latest AUDIT_LOG_MAX_ENTRIES (D18). */
export async function appendAuditEntries(symbol: string, entries: AuditEntry[]): Promise<void> {
  if (entries.length === 0) return;
  // Newest first: the last entry of `entries` is the most recent one.
  const newestFirst = [...entries].reverse();
  const redis = getRedis();
  if (redis) {
    const pipeline = redis.pipeline();
    queueAuditEntries(pipeline, symbol, entries);
    await pipeline.exec();
    return;
  }
  const current = memoryAudit.get(symbol) ?? [];
  memoryAudit.set(symbol, [...structuredClone(newestFirst), ...current].slice(0, AUDIT_LOG_MAX_ENTRIES));
}

/** Returns the latest journal entries of a stock, newest first. */
export async function getAuditEntries(symbol: string, limit: number = AUDIT_LOG_MAX_ENTRIES): Promise<AuditEntry[]> {
  const count = Math.max(0, Math.min(limit, AUDIT_LOG_MAX_ENTRIES));
  if (count === 0) return [];
  const redis = getRedis();
  if (redis) return await redis.lrange<AuditEntry>(auditKey(symbol), 0, count - 1);
  return structuredClone((memoryAudit.get(symbol) ?? []).slice(0, count));
}

const memoryQualitativePending = new Map<string, Expiring<QualitativeProfile>>();

/** Returns the AI qualitative proposal awaiting review for a stock, if any. */
export async function getPendingQualitative(symbol: string): Promise<QualitativeProfile | null> {
  const redis = getRedis();
  if (redis) return await redis.get<QualitativeProfile>(`${KEY_QUALITATIVE_PENDING_PREFIX}${symbol}`);
  return readExpiring(memoryQualitativePending, symbol);
}

/** Stores (replaces) the AI qualitative proposal of a stock; never served before validation. */
export async function savePendingQualitative(symbol: string, profile: QualitativeProfile): Promise<void> {
  if (profile.sources.length === 0) throw new Error("Une proposition sans source ne doit pas être enregistrée.");
  const redis = getRedis();
  if (redis) {
    await redis.set(`${KEY_QUALITATIVE_PENDING_PREFIX}${symbol}`, profile, { ex: QUALITATIVE_PENDING_TTL_SECONDS });
    return;
  }
  writeExpiring(memoryQualitativePending, symbol, profile, QUALITATIVE_PENDING_TTL_SECONDS);
}

/** Deletes the AI qualitative proposal of a stock (validated or rejected). */
export async function deletePendingQualitative(symbol: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    await redis.del(`${KEY_QUALITATIVE_PENDING_PREFIX}${symbol}`);
    return;
  }
  memoryQualitativePending.delete(symbol);
}

/** Composition control metadata that can be updated without touching the served stocks. */
export type CompositionControlUpdate = {
  lastAnalyzedAvisUrl?: string;
  lastCompositionCheckUrl?: string;
  lastCompositionCheckAt?: string;
  lastUnchangedAvisUrl?: string;
  /** `null` clears the pending candidate. */
  pendingComposition?: PendingComposition | null;
};

/**
 * Persists composition control metadata while leaving the active stocks and
 * composition version untouched (a candidate never activates itself).
 */
export async function updateCompositionControl(update: CompositionControlUpdate): Promise<BrvmState> {
  return withStateLock("composition", () => applyCompositionControl(update));
}

/** Applies a composition control update on a fresh read; the caller holds the state lock. */
async function applyCompositionControl(update: CompositionControlUpdate): Promise<BrvmState> {
  const current = await getState();
  const meta = (await readMeta()) ?? metaFromState(current);

  if (update.lastAnalyzedAvisUrl !== undefined) meta.lastAnalyzedAvisUrl = update.lastAnalyzedAvisUrl;
  if (update.lastCompositionCheckUrl !== undefined) meta.lastCompositionCheckUrl = update.lastCompositionCheckUrl;
  if (update.lastCompositionCheckAt !== undefined) meta.lastCompositionCheckAt = update.lastCompositionCheckAt;
  if (update.lastUnchangedAvisUrl !== undefined) meta.lastUnchangedAvisUrl = update.lastUnchangedAvisUrl;
  if (update.pendingComposition !== undefined) {
    if (update.pendingComposition === null) {
      delete meta.pendingComposition;
    } else {
      meta.pendingComposition = update.pendingComposition;
    }
  }

  // Only brvm:meta changes: the stock records are left as they are.
  await writeMeta(meta);
  return { ...current, ...controlFromMeta(meta), stocks: current.stocks };
}

// ---------------------------------------------------------------------------
// Locks
// ---------------------------------------------------------------------------

/** Tries once to take a lock key; returns the token on success. */
async function tryAcquireLock(key: string, tokenPrefix: string): Promise<string | null> {
  const token = `${tokenPrefix}:${randomUUID()}`;
  const redis = getRedis();
  if (redis) {
    const result = await redis.set(key, token, { nx: true, ex: STATE_LOCK_TTL_SECONDS });
    return result === "OK" ? token : null;
  }
  const now = Date.now();
  const current = memoryLocks.get(key);
  if (current && current.expiresAt > now) return null;
  memoryLocks.set(key, { token, expiresAt: now + STATE_LOCK_TTL_SECONDS * 1000 });
  return token;
}

/** Releases a lock key if it is still ours (an expired lock may belong to someone else). */
async function releaseLock(key: string, token: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    await redis.eval(RELEASE_LOCK_SCRIPT, [key], [token]);
    return;
  }
  if (memoryLocks.get(key)?.token === token) memoryLocks.delete(key);
}

/** Runs `fn` once `key` is acquired, waiting up to `waitMs` with exponential backoff. */
async function runWithLock<T>(key: string, tokenPrefix: string, waitMs: number, fn: (token: string) => Promise<T>): Promise<T> {
  const deadline = Date.now() + waitMs;
  let delay = 100;
  for (;;) {
    const token = await tryAcquireLock(key, tokenPrefix);
    if (token) {
      try {
        return await fn(token);
      } finally {
        await releaseLock(key, token);
      }
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new StateLockBusyError();
    await new Promise((resolve) => setTimeout(resolve, Math.min(delay, remaining)));
    delay = Math.min(delay * 2, 1000);
  }
}

/**
 * Runs `fn` while holding the single state lock, so every write of brvm:meta and of the
 * stock market data is serialized. Waits up to `waitMs` (default 5 s) for the lock, then
 * throws StateLockBusyError. Re-entrant: nested calls in the same async chain reuse it.
 */
export async function withStateLock<T>(
  kind: StateLockKind,
  fn: () => Promise<T>,
  { waitMs = STATE_LOCK_WAIT_MS }: { waitMs?: number } = {}
): Promise<T> {
  if (lockContext.getStore()) return fn();
  return runWithLock(KEY_SYNCING, kind, waitMs, (token) => lockContext.run({ token }, fn));
}

/**
 * Runs `fn` while holding the lock of one stock (brvm:lock:stock:<SYMB>), so dividend
 * writes of that stock are serialized without blocking the other stocks or a quotation
 * sync. Waits up to `waitMs` (default 5 s), then throws StateLockBusyError.
 */
export async function withStockLock<T>(
  symbol: string,
  fn: () => Promise<T>,
  { waitMs = STATE_LOCK_WAIT_MS }: { waitMs?: number } = {}
): Promise<T> {
  const held = stockLockContext.getStore();
  if (held?.has(symbol)) return fn();
  return runWithLock(`${KEY_STOCK_LOCK_PREFIX}${symbol}`, "dividends", waitMs, () =>
    stockLockContext.run(new Set([...(held ?? []), symbol]), fn)
  );
}

/** Reports whether a quotation synchronization currently holds the state lock. */
export async function isSyncing(): Promise<boolean> {
  const redis = getRedis();
  if (redis) {
    const value = await redis.get<string>(KEY_SYNCING);
    // "1" is the lock value written by versions before the token-based lock.
    return typeof value === "string" && (value === "1" || value.startsWith("quotations:"));
  }
  const lock = memoryLocks.get(KEY_SYNCING);
  return Boolean(lock && lock.expiresAt > Date.now() && lock.token.startsWith("quotations:"));
}

/** Returns the persisted symbol-to-sector map or its default value. */
export async function getSectorMap(): Promise<Record<string, string>> {
  const redis = getRedis();
  if (redis) {
    const stored = await redis.get<Record<string, string>>(KEY_SECTORS);
    if (stored && Object.keys(stored).length > 0) {
      memorySectors = stored;
      return stored;
    }
  }
  return memorySectors ?? { ...DEFAULT_SYMBOL_SECTOR_MAP };
}

/** Saves the symbol-to-sector map to memory and Redis. */
export async function saveSectorMap(map: Record<string, string>): Promise<void> {
  memorySectors = map;
  const redis = getRedis();
  if (redis) {
    await redis.set(KEY_SECTORS, map);
  }
}

/** Returns a cached, sourced company description by its normalized key ("SYMB.pays"). */
export async function getDescription(key: string): Promise<CompanyDescription | null> {
  const redis = getRedis();
  if (redis) {
    const fromRedis = await redis.get<CompanyDescription>(CACHE_KEYS.description(key));
    if (fromRedis) return fromRedis;
  }
  return readExpiring(memoryDescriptions, key);
}

/** Saves a sourced company description to memory and Redis, both expiring after 30 days. */
export async function saveDescription(key: string, description: CompanyDescription): Promise<void> {
  if (description.sources.length === 0) {
    throw new Error("Une description sans source ne doit pas être mise en cache.");
  }
  writeExpiring(memoryDescriptions, key, description, DESCRIPTION_TTL_SECONDS);
  const redis = getRedis();
  if (redis) {
    await redis.set(CACHE_KEYS.description(key), description, { ex: DESCRIPTION_TTL_SECONDS });
  }
}

/** Returns the cursor for the next dividend synchronization batch. */
export async function getDivCursor(): Promise<number> {
  const redis = getRedis();
  if (redis) {
    const value = await redis.get<number>(KEY_DIV_CURSOR);
    return Number(value ?? 0);
  }
  return memoryDivCursor;
}

/** Persists the cursor for the next dividend synchronization batch. */
export async function setDivCursor(index: number): Promise<void> {
  memoryDivCursor = index;
  const redis = getRedis();
  if (redis) {
    await redis.set(KEY_DIV_CURSOR, index);
  }
}

/** Returns a cached analysis for the requested bulletin date. */
export async function getBulletinAnalysis(dateCode: string): Promise<BulletinAnalysis | null> {
  const redis = getRedis();
  if (redis) {
    return await redis.get<BulletinAnalysis>(CACHE_KEYS.bulletinAnalysis(dateCode));
  }
  return readExpiring(memoryBulletins, dateCode);
}

/** Returns the cached analyses of several bulletins, in the given order (null when not analyzed). */
export async function getBulletinAnalyses(dateCodes: string[]): Promise<(BulletinAnalysis | null)[]> {
  if (dateCodes.length === 0) return [];
  const redis = getRedis();
  if (redis) return await redis.mget<(BulletinAnalysis | null)[]>(...dateCodes.map(CACHE_KEYS.bulletinAnalysis));
  return dateCodes.map((dateCode) => readExpiring(memoryBulletins, dateCode));
}

/** Saves a bulletin analysis to memory and Redis, both expiring after 30 days. */
export async function saveBulletinAnalysis(dateCode: string, payload: BulletinAnalysis): Promise<void> {
  writeExpiring(memoryBulletins, dateCode, payload, BULLETIN_ANALYSIS_TTL_SECONDS);
  const redis = getRedis();
  if (redis) {
    await redis.set(CACHE_KEYS.bulletinAnalysis(dateCode), payload, { ex: BULLETIN_ANALYSIS_TTL_SECONDS });
  }
}

/** Bulletin list shared between instances through Redis, with its scraping time. */
export type CachedBulletinList = { data: BulletinItem[]; fetchedAt: number };

/** Returns the bulletin list cached in Redis (null without Redis or once expired). */
export async function getCachedBulletinList(): Promise<CachedBulletinList | null> {
  const redis = getRedis();
  if (!redis) return null;
  return await redis.get<CachedBulletinList>(CACHE_KEYS.bulletinList);
}

/** Saves the bulletin list in Redis for one hour, so cold instances do not scrape again. */
export async function saveCachedBulletinList(list: CachedBulletinList): Promise<void> {
  const redis = getRedis();
  if (redis) {
    await redis.set(CACHE_KEYS.bulletinList, list, { ex: BULLETIN_LIST_TTL_SECONDS });
  }
}

