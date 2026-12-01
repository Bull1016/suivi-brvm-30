/**
 * Purges the AI and bulletin caches from Redis (audit M-05), without the Upstash console.
 *
 *   npm run cache:purge -- --description SNTS.sn   # one company description
 *   npm run cache:purge -- --descriptions          # every company description
 *   npm run cache:purge -- --bulletin 20261127     # one bulletin analysis
 *   npm run cache:purge -- --bulletins             # every bulletin analysis
 *   npm run cache:purge -- --bulletin-list         # the cached list of bulletins
 *   npm run cache:purge -- --legacy                # the pre-Sprint 2 hash brvm:descriptions
 *   npm run cache:purge -- --legacy-descriptions   # unsourced descriptions cached before Sprint 3
 *
 * Options can be combined. Requires UPSTASH_REDIS_REST_URL/TOKEN (or KV_REST_API_URL/TOKEN).
 */
import { pathToFileURL } from "node:url";
import { CACHE_KEYS } from "../lib/brvm/store.js";

/** What to delete; built from the command line by parsePurgeArgs. */
export type PurgeOptions = {
  descriptions: string[];
  allDescriptions: boolean;
  bulletins: string[];
  allBulletins: boolean;
  bulletinList: boolean;
  legacy: boolean;
  legacyDescriptions: boolean;
};

/** Redis commands used by the purge (a subset of the Upstash client). */
export type PurgeRedis = {
  del(...keys: string[]): Promise<number>;
  scan(cursor: string | number, opts: { match: string; count: number }): Promise<[string | number, string[]]>;
};

const DESCRIPTION_KEY = /^[A-Z0-9]{2,10}\.[a-z]{2}$/;
const BULLETIN_DATE = /^\d{8}$/;

export const USAGE = `Usage: npm run cache:purge -- [options]
  --description <SYMB.pays>  supprime une description (ex. SNTS.sn), option répétable
  --descriptions             supprime toutes les descriptions
  --bulletin <AAAAMMJJ>      supprime une analyse de BOC (ex. 20261127), option répétable
  --bulletins                supprime toutes les analyses de BOC
  --bulletin-list            supprime la liste des BOC en cache
  --legacy                   supprime l'ancien hash brvm:descriptions (avant le Sprint 2)
  --legacy-descriptions      supprime les descriptions non sourcées mises en cache avant le Sprint 3`;

/** Parses the command line; throws with a readable message on an invalid option. */
export function parsePurgeArgs(argv: string[]): PurgeOptions {
  const options: PurgeOptions = {
    descriptions: [],
    allDescriptions: false,
    bulletins: [],
    allBulletins: false,
    bulletinList: false,
    legacy: false,
    legacyDescriptions: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--description": {
        const value = argv[++i] ?? "";
        if (!DESCRIPTION_KEY.test(value)) throw new Error(`Clé de description invalide : "${value}" (attendu SYMB.pays).`);
        options.descriptions.push(value);
        break;
      }
      case "--bulletin": {
        const value = argv[++i] ?? "";
        if (!BULLETIN_DATE.test(value)) throw new Error(`Date de BOC invalide : "${value}" (attendu AAAAMMJJ).`);
        options.bulletins.push(value);
        break;
      }
      case "--descriptions":
        options.allDescriptions = true;
        break;
      case "--bulletins":
        options.allBulletins = true;
        break;
      case "--bulletin-list":
        options.bulletinList = true;
        break;
      case "--legacy":
        options.legacy = true;
        break;
      case "--legacy-descriptions":
        options.legacyDescriptions = true;
        break;
      default:
        throw new Error(`Option inconnue : "${arg}".`);
    }
  }
  const nothing =
    !options.descriptions.length &&
    !options.allDescriptions &&
    !options.bulletins.length &&
    !options.allBulletins &&
    !options.bulletinList &&
    !options.legacy &&
    !options.legacyDescriptions;
  if (nothing) throw new Error("Aucune option : rien à supprimer.");
  return options;
}

/** Lists every key matching a pattern with SCAN (never KEYS, which blocks Redis). */
async function scanKeys(redis: PurgeRedis, match: string): Promise<string[]> {
  const keys: string[] = [];
  let cursor: string | number = 0;
  do {
    const [next, batch] = await redis.scan(cursor, { match, count: 100 });
    keys.push(...batch);
    cursor = next;
  } while (String(cursor) !== "0");
  return keys;
}

/** Deletes the selected cache keys and returns those that existed and were removed. */
export async function purgeCache(redis: PurgeRedis, options: PurgeOptions): Promise<string[]> {
  const candidates = new Set<string>();
  for (const key of options.descriptions) candidates.add(CACHE_KEYS.description(key));
  for (const date of options.bulletins) candidates.add(CACHE_KEYS.bulletinAnalysis(date));
  if (options.allDescriptions) {
    for (const key of await scanKeys(redis, CACHE_KEYS.descriptionPattern)) candidates.add(key);
  }
  if (options.allBulletins) {
    for (const key of await scanKeys(redis, CACHE_KEYS.bulletinAnalysisPattern)) candidates.add(key);
  }
  if (options.bulletinList) candidates.add(CACHE_KEYS.bulletinList);
  if (options.legacy) candidates.add(CACHE_KEYS.legacyDescriptions);
  if (options.legacyDescriptions) {
    // The legacy pattern also matches the current v2 keys: those are kept.
    for (const key of await scanKeys(redis, CACHE_KEYS.legacyDescriptionPattern)) {
      if (!key.startsWith(CACHE_KEYS.legacyDescriptionPrefixV2)) candidates.add(key);
    }
  }

  const deleted: string[] = [];
  for (const key of candidates) {
    if ((await redis.del(key)) > 0) deleted.push(key);
  }
  return deleted;
}

/** Command-line entry point. */
async function main(): Promise<number> {
  await import("dotenv/config");
  let options: PurgeOptions;
  try {
    options = parsePurgeArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${USAGE}`);
    return 1;
  }

  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    console.error("Redis n'est pas configuré (UPSTASH_REDIS_REST_URL/TOKEN ou KV_REST_API_URL/TOKEN) : rien à purger.");
    return 1;
  }

  const { Redis } = await import("@upstash/redis");
  const deleted = await purgeCache(new Redis({ url, token }), options);
  if (deleted.length === 0) {
    console.log("Aucune clé supprimée (déjà absentes ou expirées).");
  } else {
    console.log(`${deleted.length} clé(s) supprimée(s) :`);
    for (const key of deleted) console.log(`  - ${key}`);
  }
  return 0;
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
