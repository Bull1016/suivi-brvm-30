import type { BulletinItem } from "./types.js";
import { SCRAPE_HEADERS } from "./constants.js";
import { BULLETIN_LIST_TTL_SECONDS, getCachedBulletinList, saveCachedBulletinList } from "./store.js";

const BULLETIN_PAGES = [
  "https://www.brvm.org/fr/bulletins-officiels-de-la-cote",
  "https://www.brvm.org/fr/bulletins-officiels-de-la-cote-boc",
  "https://www.brvm.org/fr/bulletins",
];

/** First-level cache of this instance; Redis (brvm:bulletins) is shared between instances. */
let bulletinsCache: { data: BulletinItem[]; expiresAt: number } | null = null;

const BULLETIN_LIST_TTL_MS = BULLETIN_LIST_TTL_SECONDS * 1000;

/** Resolves a bulletin link against the BRVM website. */
function absoluteUrl(href: string): string {
  if (href.startsWith("http")) return href;
  if (href.startsWith("//")) return `https:${href}`;
  if (href.startsWith("/")) return `https://www.brvm.org${href}`;
  return `https://www.brvm.org/${href}`;
}

/** Normalizes a candidate bulletin date to its eight-digit code. */
function formatDateCode(raw: string): string | null {
  const compact = raw.replace(/\D/g, "");
  if (compact.length !== 8) return null;

  const year = parseInt(compact.slice(0, 4), 10);
  const month = parseInt(compact.slice(4, 6), 10);
  const day = parseInt(compact.slice(6, 8), 10);

  // Validate calendar date ranges
  if (year < 2000) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > 31) return null;

  // Additional validation for specific months
  const daysInMonth = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  // Adjust for leap years
  const isLeapYear = (year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0);
  if (isLeapYear && month === 2) {
    if (day > 29) return null;
  } else {
    if (day > daysInMonth[month - 1]) return null;
  }

  return compact;
}

/** Formats an eight-digit bulletin date code for display. */
function formatDateStr(dateCode: string): string {
  const validated = formatDateCode(dateCode);
  if (!validated) return dateCode; // Return original if invalid
  const y = validated.slice(0, 4);
  const m = validated.slice(4, 6);
  const d = validated.slice(6, 8);
  return `${d}/${m}/${y}`;
}

/** Validates that a URL matches the expected date code format. */
export function validateBulletinUrlForDateCode(url: string, dateCode: string): boolean {
  const validatedCode = formatDateCode(dateCode);
  if (!validatedCode) return false;

  try {
    const parsedUrl = new URL(url);
    return parsedUrl.protocol === "https:" &&
      parsedUrl.hostname === "www.brvm.org" &&
      parsedUrl.href.includes(validatedCode);
  } catch {
    return false;
  }
}

/** Reads the bulletin list shared in Redis; a Redis failure only means scraping again. */
async function readSharedBulletinList(now: number): Promise<BulletinItem[] | null> {
  try {
    const shared = await getCachedBulletinList();
    if (!shared?.data?.length || now >= shared.fetchedAt + BULLETIN_LIST_TTL_MS) return null;
    bulletinsCache = { data: shared.data, expiresAt: shared.fetchedAt + BULLETIN_LIST_TTL_MS };
    return shared.data;
  } catch (error) {
    console.error("Could not read the cached bulletin list:", error);
    return null;
  }
}

/**
 * Returns the 30 most recent official BRVM bulletins. Served from this instance's cache,
 * then from Redis (1 hour), and scraped only when both are missing or expired.
 */
export async function scrapeOfficialBulletins(): Promise<BulletinItem[]> {
  const now = Date.now();
  if (bulletinsCache && now < bulletinsCache.expiresAt) {
    return bulletinsCache.data;
  }

  const shared = await readSharedBulletinList(now);
  if (shared) return shared;

  const found = new Map<string, BulletinItem>();
  let anyPageSucceeded = false;

  for (const page of BULLETIN_PAGES) {
    try {
      const res = await fetch(page, { 
        headers: SCRAPE_HEADERS,
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) continue;
      const html = await res.text();
      const hrefRegex = /href=["']([^"']+\.pdf[^"']*)["']/gi;
      let match: RegExpExecArray | null;
      while ((match = hrefRegex.exec(html)) !== null) {
        const href = match[1].replace(/&amp;/g, "&");
        const url = absoluteUrl(href);
        const codeMatch =
          url.match(/(\d{8})/) ||
          href.match(/(\d{2})[._-](\d{2})[._-](\d{4})/) ||
          href.match(/(\d{4})[._-](\d{2})[._-](\d{2})/);
        let dateCode: string | null = null;
        if (codeMatch) {
          if (codeMatch[1]?.length === 8) {
            dateCode = formatDateCode(codeMatch[1]);
          } else if (codeMatch.length >= 4 && codeMatch[3]?.length === 4) {
            const constructedDate = `${codeMatch[3]}${codeMatch[2]}${codeMatch[1]}`;
            dateCode = formatDateCode(constructedDate);
          } else if (codeMatch.length >= 4 && codeMatch[1]?.length === 4) {
            const constructedDate = `${codeMatch[1]}${codeMatch[2]}${codeMatch[3]}`;
            dateCode = formatDateCode(constructedDate);
          }
        }
        if (!dateCode) continue;
        if (!found.has(dateCode)) {
          found.set(dateCode, {
            dateCode,
            dateStr: formatDateStr(dateCode),
            url,
          });
        }
      }
      anyPageSucceeded = true;
      if (found.size > 0) break;
    } catch (err) {
      console.error(`Failed to scrape bulletins from ${page}:`, err);
    }
  }

  if (!anyPageSucceeded && !bulletinsCache) {
    throw new Error("Aucune source de bulletin n'a pu être contactée avec succès.");
  }

  if (found.size > 0) {
    const list = [...found.values()].sort((a, b) => b.dateCode.localeCompare(a.dateCode)).slice(0, 30);
    bulletinsCache = { data: list, expiresAt: now + BULLETIN_LIST_TTL_MS };
    await saveCachedBulletinList({ data: list, fetchedAt: now }).catch((error) => {
      console.error("Could not cache the bulletin list:", error);
    });
    return list;
  }

  if (bulletinsCache) {
    bulletinsCache.expiresAt = now + 5 * 60 * 1000;
    return bulletinsCache.data;
  }

  return [];
}
