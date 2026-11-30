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
import { normalizeCountryCode, processStockDividends } from "./process.js";
import type { BrvmState, BulletinAnalysis, BulletinItem, PendingComposition, StockData } from "./types.js";

const KEY_STATE = "brvm:state";
const KEY_SYNCING = "brvm:syncing";
const KEY_SECTORS = "brvm:sectors";
const KEY_DIV_CURSOR = "brvm:div-cursor";

/** Redis keys of the AI and bulletin caches, shared with scripts/purge-cache.ts (audit M-05). */
export const CACHE_KEYS = {
  /** One key per company description, "SYMB.pays". */
  description: (key: string) => `brvm:description:${key}`,
  descriptionPattern: "brvm:description:*",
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
export type StateLockKind = "quotations" | "dividends" | "composition" | "maintenance";

/** Raised when the state lock stays held by another writer beyond the wait budget. */
export class StateLockBusyError extends Error {
  constructor() {
    super("L'état est en cours de mise à jour par une autre opération.");
    this.name = "StateLockBusyError";
  }
}

/** Token of the lock held by the current async call chain (re-entrant acquisitions). */
const lockContext = new AsyncLocalStorage<{ token: string }>();
let memoryLock: { token: string; expiresAt: number } | null = null;

/** Releases the Redis lock only when it still holds our token. */
const RELEASE_LOCK_SCRIPT =
  'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

/** Composition shipped with the repository, used as the default active version. */
export const COMPOSITION_VERSION = REPOSITORY_COMPOSITION_VERSION;

/** Composition control metadata that must never be lost by a stocks write or reconciliation. */
const COMPOSITION_CONTROL_FIELDS = [
  "lastAnalyzedAvisUrl",
  "lastCompositionCheckUrl",
  "lastCompositionCheckAt",
  "lastUnchangedAvisUrl",
  "pendingComposition",
] as const satisfies readonly (keyof BrvmState)[];


/** In-memory cache entry with the same lifetime as its Redis counterpart. */
type Expiring<T> = { value: T; expiresAt: number };

let memoryState: BrvmState | null = null;
let seedDescriptions: Record<string, string> | null = null;
const memoryDescriptions = new Map<string, Expiring<string>>();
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
function copyCompositionControl<T extends BrvmState>(state: T, source?: BrvmState): T {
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

/** Loads repository-provided company descriptions for the in-memory cache. */
function loadSeedDescriptions(): Record<string, string> {
  return readJsonFile<Record<string, string>>("data/company_descriptions.json") ?? {};
}

/** Aligns a stored state on the repository rules; returns null when nothing has to change. */
function repairState(stored: BrvmState | null): BrvmState | null {
  if (!stored?.stocks?.length) return loadSeedState();
  if (needsRepositoryReconciliation(stored)) return reconcileState(stored);
  const normalized = normalizeStateCountries(stored);
  return normalized === stored ? null : normalized;
}

/** Returns the persisted stock state, seeding or reconciling it when necessary. */
export async function getState(): Promise<BrvmState> {
  const redis = getRedis();
  if (redis) {
    const stored = await redis.get<BrvmState>(KEY_STATE);
    const repaired = repairState(stored);
    if (!repaired) {
      memoryState = stored;
      return stored as BrvmState;
    }
    // Persist the repair under the lock, from a fresh read. When another writer holds
    // the lock, serve the repaired state without writing: that writer will persist.
    try {
      return await withStateLock(
        "maintenance",
        async () => {
          const fresh = await redis.get<BrvmState>(KEY_STATE);
          const next = repairState(fresh) ?? (fresh as BrvmState);
          if (next !== fresh) await redis.set(KEY_STATE, next);
          memoryState = next;
          return next;
        },
        { waitMs: 0 }
      );
    } catch (error) {
      if (error instanceof StateLockBusyError) return repaired;
      throw error;
    }
  }

  if (!memoryState) {
    memoryState = loadSeedState();
  }
  if (needsRepositoryReconciliation(memoryState)) {
    memoryState = reconcileState(memoryState);
  }
  return memoryState;
}

/**
 * Reports whether a persisted state must be aligned on the repository composition.
 * A composition confirmed from an official avis is authoritative and left untouched.
 */
function needsRepositoryReconciliation(state: BrvmState): boolean {
  if (isConfirmedComposition(state)) return false;
  return state.compositionVersion !== COMPOSITION_VERSION || state.stocks.length !== BRVM_30_SIZE;
}

/** Saves stock state to memory and Redis. Must run inside withStateLock (no lost writes). */
export async function saveState(state: BrvmState): Promise<void> {
  if (!lockContext.getStore()) {
    throw new Error("saveState must be called inside withStateLock.");
  }
  const normalized = normalizeStateCountries({
    ...state,
    compositionVersion: state.compositionVersion || COMPOSITION_VERSION,
  });
  memoryState = normalized;
  const redis = getRedis();
  if (redis) {
    await redis.set(KEY_STATE, normalized);
  }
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
  const next: BrvmState = { ...current };

  if (update.lastAnalyzedAvisUrl !== undefined) next.lastAnalyzedAvisUrl = update.lastAnalyzedAvisUrl;
  if (update.lastCompositionCheckUrl !== undefined) next.lastCompositionCheckUrl = update.lastCompositionCheckUrl;
  if (update.lastCompositionCheckAt !== undefined) next.lastCompositionCheckAt = update.lastCompositionCheckAt;
  if (update.lastUnchangedAvisUrl !== undefined) next.lastUnchangedAvisUrl = update.lastUnchangedAvisUrl;
  if (update.pendingComposition !== undefined) {
    if (update.pendingComposition === null) {
      delete next.pendingComposition;
    } else {
      next.pendingComposition = update.pendingComposition;
    }
  }

  await saveState(next);
  return next;
}

/** Tries once to take the state lock; returns the token on success. */
async function tryAcquireStateLock(kind: StateLockKind): Promise<string | null> {
  const token = `${kind}:${randomUUID()}`;
  const redis = getRedis();
  if (redis) {
    const result = await redis.set(KEY_SYNCING, token, { nx: true, ex: STATE_LOCK_TTL_SECONDS });
    return result === "OK" ? token : null;
  }
  const now = Date.now();
  if (memoryLock && memoryLock.expiresAt > now) return null;
  memoryLock = { token, expiresAt: now + STATE_LOCK_TTL_SECONDS * 1000 };
  return token;
}

/** Releases the state lock if it is still ours (an expired lock may belong to someone else). */
async function releaseStateLock(token: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    await redis.eval(RELEASE_LOCK_SCRIPT, [KEY_SYNCING], [token]);
    return;
  }
  if (memoryLock?.token === token) memoryLock = null;
}

/**
 * Runs `fn` while holding the single state lock, so every read-modify-write of
 * `brvm:state` is serialized. Waits up to `waitMs` (default 5 s) for the lock, then
 * throws StateLockBusyError. Re-entrant: nested calls in the same async chain reuse it.
 */
export async function withStateLock<T>(
  kind: StateLockKind,
  fn: () => Promise<T>,
  { waitMs = STATE_LOCK_WAIT_MS }: { waitMs?: number } = {}
): Promise<T> {
  if (lockContext.getStore()) return fn();

  const deadline = Date.now() + waitMs;
  let delay = 100;
  for (;;) {
    const token = await tryAcquireStateLock(kind);
    if (token) {
      try {
        return await lockContext.run({ token }, fn);
      } finally {
        await releaseStateLock(token);
      }
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new StateLockBusyError();
    await new Promise((resolve) => setTimeout(resolve, Math.min(delay, remaining)));
    delay = Math.min(delay * 2, 1000);
  }
}

/** Reports whether a quotation synchronization currently holds the state lock. */
export async function isSyncing(): Promise<boolean> {
  const redis = getRedis();
  if (redis) {
    const value = await redis.get<string>(KEY_SYNCING);
    // "1" is the lock value written by versions before the token-based lock.
    return typeof value === "string" && (value === "1" || value.startsWith("quotations:"));
  }
  return Boolean(memoryLock && memoryLock.expiresAt > Date.now() && memoryLock.token.startsWith("quotations:"));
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

/**
 * Returns a cached company description by its normalized key ("SYMB.pays"). A description
 * shipped in data/company_descriptions.json is cached again (30 days) on first read.
 */
export async function getDescription(key: string): Promise<string | null> {
  const redis = getRedis();
  if (redis) {
    const fromRedis = await redis.get<string>(CACHE_KEYS.description(key));
    if (fromRedis) return fromRedis;
  }

  const fromMemory = readExpiring(memoryDescriptions, key);
  if (fromMemory) return fromMemory;

  seedDescriptions ??= loadSeedDescriptions();
  const seeded = seedDescriptions[key];
  if (!seeded) return null;
  await saveDescription(key, seeded);
  return seeded;
}

/** Saves a company description to memory and Redis, both expiring after 30 days. */
export async function saveDescription(key: string, description: string): Promise<void> {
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

/** Reports whether Redis persistence is configured. */
export function hasRedis(): boolean {
  return getRedis() !== null;
}
