import * as cheerio from "cheerio";
import { BRVM_SECTORS, DEFAULT_SYMBOL_SECTOR_MAP, SCRAPE_HEADERS } from "./constants.js";
import { processStockDividends } from "./process.js";
import { BusinessError } from "./errors.js";
import { cleanSessions } from "./history.js";
import type { DividendHistory, MarketIndex, MarketIndexCode, PricePoint, Shareholder, StockData } from "./types.js";

/** Fetches a response body while keeping the abort timeout active until it is read. */
async function fetchHtmlWithTimeout(
  url: string,
  timeoutMs: number = 15000
): Promise<{ response: Response; html: string }> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      headers: SCRAPE_HEADERS,
      signal: controller.signal,
    });
    const html = await response.text();
    return { response, html };
  } finally {
    clearTimeout(timeoutId);
  }
}

export type ScrapedQuote = {
  symbol: string;
  country: string;
  currentPrice: number;
  high: number;
  low: number;
  variation: number;
};

/** Builds a symbol-to-sector map by scraping each BRVM sector page. */
export async function fetchBRVMSectors(): Promise<Record<string, string>> {
  const sectorIds = [194, 195, 196, 197, 198, 199, 200];
  const newMap: Record<string, string> = { ...DEFAULT_SYMBOL_SECTOR_MAP };
  let successfulParses = 0;

  await Promise.all(
    sectorIds.map(async (id) => {
      try {
        const { response, html } = await fetchHtmlWithTimeout(
          `https://www.brvm.org/fr/cours-actions/${id}`
        );
        if (!response.ok) return;
        const sectorName = BRVM_SECTORS[id];
        const $ = cheerio.load(html);

        $("table").each((_, table) => {
          const text = $(table).text();
          if (text.includes("Symbole") && text.includes("Nom")) {
            $(table).find("tr").each((_, tr) => {
              if ($(tr).find("th").length > 0) return;
              const tds = $(tr).find("td");
              if (tds.length >= 2) {
                const symText = $(tds[0]).text().trim();
                const symMatch = symText.match(/^([A-Z0-9]{3,6})\b/);
                if (symMatch) {
                  newMap[symMatch[1]] = sectorName;
                }
              }
            });
          }
        });
        successfulParses++;
      } catch (e) {
        console.error(`Failed to fetch sector ${id}:`, e);
      }
    })
  );

  if (successfulParses === 0) {
    throw new Error("Aucune page de secteur n'a pu être parsée avec succès.");
  }

  return newMap;
}

/** Extracts valid dividend records from a Sika Finance quote page. */
export function parseDividendsFromHtml(html: string): DividendHistory[] {
  if (!html) return [];
  const $ = cheerio.load(html);
  const dividends: DividendHistory[] = [];
  const maxYear = new Date().getFullYear() + 1;

  $("table").each((_, table) => {
    const text = $(table).text();
    if (text.includes("Année") && text.includes("Montant")) {
      $(table).find("tr").each((_, tr) => {
        const tds = $(tr).find("td");
        if (tds.length === 3) {
          const yearText = $(tds[0]).text().replace(/\s+/g, "").trim();
          const amountText = $(tds[1]).text().replace(/\s+/g, "").replace(",", ".").trim();
          const year = parseInt(yearText, 10);
          const amount = parseFloat(amountText);

          if (!Number.isNaN(year) && !Number.isNaN(amount) && year >= 2000 && year <= maxYear) {
            dividends.push({ year, amount, paid: amount > 0 });
          }
        }
      });
    }
  });

  return dividends;
}

/**
 * Scrapes current BRVM quotations from the Sika Finance market table. `page.html` receives
 * the downloaded page, so the caller can read the index table without a second request.
 */
export async function scrapeSikaQuotes(page: { html?: string } = {}): Promise<ScrapedQuote[]> {
  const sikaUrl = "https://www.sikafinance.com/marches/aaz";
  const { response, html } = await fetchHtmlWithTimeout(sikaUrl);
  page.html = html;

  if (!response.ok) {
    throw new Error(`Sika Finance AAZ returned HTTP status ${response.status}`);
  }

  const $ = cheerio.load(html);
  const scrapedStocks: ScrapedQuote[] = [];

  $("tr").each((_, tr) => {
    const href = $(tr).find('a[href*="/marches/cotation_"]').attr("href");
    if (!href) return;
    const match = href.match(/cotation_([A-Z0-9]+)\.([a-z]{2})/i);
    if (!match) return;

    const symbol = match[1].toUpperCase();
    const country = match[2].toLowerCase();
    const tds = $(tr).find("td");
    if (tds.length < 8) return;

    const cleanText = (elem: ReturnType<typeof $>) =>
      elem.text().replace(/\s+/g, "").replace(/&nbsp;/g, "").replace("%", "").trim();

    const highText = cleanText($(tds[2]));
    const lowText = cleanText($(tds[3]));
    const priceText = cleanText($(tds[6]));
    const varText = cleanText($(tds[7]));

    const currentPrice = parseFloat(priceText);
    const high = parseFloat(highText) || currentPrice;
    const low = parseFloat(lowText) || currentPrice;
    const variation = parseFloat(varText) || 0;

    if (!Number.isNaN(currentPrice)) {
      scrapedStocks.push({
        symbol,
        country,
        currentPrice,
        high,
        low,
        variation,
      });
    }
  });

  return scrapedStocks;
}

/** Merges scraped quotations into the existing stock collection; only matched stocks get `syncedAt`. */
export function mergeScrapedQuotes(
  existing: StockData[],
  scraped: ScrapedQuote[],
  sectorMap: Record<string, string>,
  syncedAt: string = new Date().toISOString()
): StockData[] {
  return existing.map((existingStock) => {
    const quote = scraped.find(
      (s) => s.symbol.toUpperCase() === existingStock.symbol.toUpperCase()
    );
    if (!quote) {
      return processStockDividends(existingStock, sectorMap);
    }
    return processStockDividends(
      {
        ...existingStock,
        currentPrice: quote.currentPrice || existingStock.currentPrice,
        high: quote.high || quote.currentPrice || existingStock.high,
        low: quote.low || quote.currentPrice || existingStock.low,
        variation: quote.variation,
        source: "scraped",
        lastUpdated: new Date().toISOString(),
      },
      sectorMap,
      syncedAt
    );
  });
}

/** Fills a parsed dividend history into the five-year rolling window. */
export function dividendsForRollingWindow(parsed: DividendHistory[]): DividendHistory[] {
  const lastYear = new Date().getFullYear() - 1;
  const targetYears = Array.from({ length: 5 }, (_, i) => lastYear - i);
  return targetYears.map((year) => {
    const found = parsed.find((d) => d.year === year);
    return found ? { year, amount: found.amount, paid: found.paid } : { year, amount: 0, paid: false };
  });
}

/**
 * Scrapes and normalizes dividend history for one listed stock. When `page` is given, the
 * downloaded quote page is stored in `page.html`, so its other tables can be read without
 * a second request (plan phase 2: 52-week range and beta).
 */
export async function scrapeStockDividends(
  symbol: string,
  country: string,
  page?: { html?: string }
): Promise<DividendHistory[]> {
  const url = `https://www.sikafinance.com/marches/cotation_${symbol}.${country}`;
  const { response, html } = await fetchHtmlWithTimeout(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch cotation detail: HTTP ${response.status}`);
  }
  if (page) page.html = html;
  const parsed = parseDividendsFromHtml(html);
  if (parsed.length === 0) {
    throw new BusinessError("Aucun tableau de dividendes n'a pu être extrait de la page.");
  }
  return dividendsForRollingWindow(parsed);
}

// ---------------------------------------------------------------------------
// Fundamental analysis pages (docs/PLAN_ANALYSE_FONDAMENTALE.md, phase 2).
// Rows and columns are found by their label, never by position.
// ---------------------------------------------------------------------------

/** Lowercase label without accents, apostrophes or extra spaces, for label matching. */
export function normalizeLabel(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’'`]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Parses a French number ("1 334 874", "22,47%", "-2,73 %", "4 100 000 MFCFA"); null when absent. */
export function parseFrenchNumber(text: string | undefined | null): number | null {
  if (!text) return null;
  const match = text.replace(/[\s\u00a0\u202f]/g, "").match(/-?\d+(?:[.,]\d+)?/);
  if (!match) return null;
  const value = Number(match[0].replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

/** Converts "dd/mm/yyyy" to an ISO date; null when the text is not such a date. */
export function frenchDateToIso(text: string): string | null {
  const match = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

/** One fiscal year of the Sika company page, in MFCFA (per-share amounts in FCFA). */
export type SikaCompanyYear = {
  year: number;
  revenue: number | null;
  netIncome: number | null;
  eps: number | null;
  dps: number | null;
};

/** Content of the Sika company page (/marches/societe/<SYMB>.<pays>). */
export type SikaCompanyPage = {
  sharesOutstanding: number | null;
  floatPct: number | null;
  executives: string | null;
  shareholders: Shareholder[];
  years: SikaCompanyYear[];
};

/** Rows of the key figures table, by normalized label. */
const COMPANY_ROWS: Record<string, keyof Omit<SikaCompanyYear, "year">> = {
  "chiffre d'affaires": "revenue",
  "resultat net": "netIncome",
  bnpa: "eps",
  dividende: "dps",
};

/** Parses the Sika company page; null when neither the profile nor the key figures are found. */
export function parseCompanyPage(html: string): SikaCompanyPage | null {
  if (!html) return null;
  const $ = cheerio.load(html);

  /** Text following a bold label such as "Nombre de titres :". */
  const labelled = (label: string): { text: string; html: string } | null => {
    let found: { text: string; html: string } | null = null;
    $("p").each((_, p) => {
      const bold = $(p).find("b").first();
      if (!bold.length || !normalizeLabel(bold.text()).startsWith(label)) return;
      const clone = $(p).clone();
      clone.find("b").first().remove();
      found = { text: clone.text().trim(), html: clone.html() ?? "" };
      return false;
    });
    return found;
  };

  const shares = labelled("nombre de titres");
  const float = labelled("flottant");
  const executivesHtml = labelled("dirigeants")?.html ?? null;
  const executives = executivesHtml
    ? cheerio
        .load(`<div>${executivesHtml.replace(/<br\s*\/?>/gi, "\n")}</div>`)("div")
        .text()
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join(" ; ")
    : null;

  const shareholders: Shareholder[] = ($("#lstActionnaires").text() || "")
    .split(";")
    .map((entry) => {
      const [name, pct] = entry.split("*");
      return { name: (name ?? "").trim(), pct: parseFrenchNumber(pct) };
    })
    .filter((s): s is Shareholder => s.name.length > 0 && s.pct !== null);

  const years: SikaCompanyYear[] = [];
  $("table").each((_, table) => {
    const headers = $(table).find("thead tr").first().find("th, td").map((__, c) => $(c).text().trim()).get();
    const yearColumns = headers
      .map((text, index) => ({ index, year: /^\d{4}$/.test(text) ? Number(text) : null }))
      .filter((c): c is { index: number; year: number } => c.year !== null);
    if (yearColumns.length === 0) return;
    const rows = new Map<string, string[]>();
    $(table).find("tbody tr").each((__, tr) => {
      const cells = $(tr).find("td").map((___, c) => $(c).text()).get();
      if (cells.length > 0) rows.set(normalizeLabel(cells[0]), cells);
    });
    if (![...Object.keys(COMPANY_ROWS)].some((label) => rows.has(label))) return;
    for (const { index, year } of yearColumns) {
      const entry: SikaCompanyYear = { year, revenue: null, netIncome: null, eps: null, dps: null };
      for (const [label, field] of Object.entries(COMPANY_ROWS)) {
        entry[field] = parseFrenchNumber(rows.get(label)?.[index]);
      }
      years.push(entry);
    }
    return false;
  });

  const sharesOutstanding = parseFrenchNumber(shares?.text);
  const floatPct = parseFrenchNumber(float?.text);
  if (sharesOutstanding === null && years.length === 0) return null;
  return { sharesOutstanding, floatPct, executives: executives || null, shareholders, years: years.sort((a, b) => a.year - b.year) };
}

/** URL of the Sika company page of a stock. */
export function sikaCompanyUrl(symbol: string, country: string): string {
  return `https://www.sikafinance.com/marches/societe/${symbol.toUpperCase()}.${country.toLowerCase()}`;
}

/**
 * Company presentation of the Sika company page: the paragraph labelled "La société :",
 * one line per paragraph of the source. Null when absent or too short to be a presentation.
 */
export function parseCompanyPresentation(html: string): string | null {
  if (!html) return null;
  const $ = cheerio.load(html);
  const paragraph = $("p")
    .filter((_, p) => normalizeLabel($(p).find("b").first().text()).startsWith("la societe"))
    .first();
  if (!paragraph.length) return null;
  const clone = paragraph.clone();
  clone.find("b").first().remove();
  clone.find("br").replaceWith("\n");
  const text = clone
    .text()
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return text.length >= 40 ? text : null;
}

/** Downloads the Sika company page and returns its presentation, or null (HTTP error, timeout, absent). */
export async function fetchSikaCompanyPresentation(
  symbol: string,
  country: string
): Promise<{ description: string; url: string } | null> {
  const url = sikaCompanyUrl(symbol, country);
  try {
    const { response, html } = await fetchHtmlWithTimeout(url, PAGE_TIMEOUT_MS);
    if (!response.ok) return null;
    const description = parseCompanyPresentation(html);
    return description ? { description, url } : null;
  } catch (error) {
    console.error(`Sika company presentation unavailable for ${symbol}.${country}:`, error instanceof Error ? error.name : error);
    return null;
  }
}

/** 52-week range and beta read from the quote page (/marches/cotation_<SYMB>.<pays>). */
export type SikaQuoteProfile = { high52w: number | null; low52w: number | null; beta1y: number | null };

/** Parses the "1 an" row of the periods table and the "Beta 1 an" row of the quote page. */
export function parseQuoteProfile(html: string): SikaQuoteProfile | null {
  if (!html) return null;
  const $ = cheerio.load(html);
  const profile: SikaQuoteProfile = { high52w: null, low52w: null, beta1y: null };
  $("table").each((_, table) => {
    const headers = $(table).find("tr").first().find("th, td").map((__, c) => normalizeLabel($(c).text())).get();
    const highIndex = headers.indexOf("plus haut");
    const lowIndex = headers.indexOf("plus bas");
    $(table).find("tr").each((__, tr) => {
      const cells = $(tr).find("td").map((___, c) => $(c).text()).get();
      if (cells.length === 0) return;
      const label = normalizeLabel(cells[0]);
      if (label === "beta 1 an") profile.beta1y = parseFrenchNumber(cells[1]);
      if (label === "1 an" && highIndex > 0 && lowIndex > 0) {
        profile.high52w = parseFrenchNumber(cells[highIndex]);
        profile.low52w = parseFrenchNumber(cells[lowIndex]);
      }
    });
  });
  return profile.high52w === null && profile.low52w === null && profile.beta1y === null ? null : profile;
}

/** Average volume over the sessions of the Sika history page (/marches/historiques/<SYMB>.<pays>). */
export type SikaHistory = { avgVolume: number; sessions: number };

/** Parses the history table; the average uses every session listed (≈ 3 months). */
export function parseHistoryPage(html: string): SikaHistory | null {
  if (!html) return null;
  const $ = cheerio.load(html);
  const volumes: number[] = [];
  $("table").each((_, table) => {
    const headers = $(table).find("tr").first().find("th, td").map((__, c) => normalizeLabel($(c).text())).get();
    const volumeIndex = headers.indexOf("volume titres");
    if (volumeIndex < 0 || headers[0] !== "date") return;
    $(table).find("tr").each((__, tr) => {
      const cells = $(tr).find("td").map((___, c) => $(c).text()).get();
      if (cells.length <= volumeIndex || !frenchDateToIso(cells[0])) return;
      const volume = parseFrenchNumber(cells[volumeIndex]);
      if (volume !== null && volume >= 0) volumes.push(volume);
    });
    return false;
  });
  if (volumes.length === 0) return null;
  return { avgVolume: Math.round(volumes.reduce((a, b) => a + b, 0) / volumes.length), sessions: volumes.length };
}

/** Daily closes of the history table of a stock, oldest first, without the holiday copies. */
export function parseHistoryPoints(html: string): PricePoint[] {
  if (!html) return [];
  const $ = cheerio.load(html);
  const points: PricePoint[] = [];
  $("table").each((_, table) => {
    const headers = $(table).find("tr").first().find("th, td").map((__, c) => normalizeLabel($(c).text())).get();
    const closeIndex = headers.indexOf("cloture");
    const volumeIndex = headers.indexOf("volume titres");
    if (headers[0] !== "date" || closeIndex < 0 || volumeIndex < 0) return;
    $(table).find("tr").each((__, tr) => {
      const cells = $(tr).find("td").map((___, c) => $(c).text()).get();
      const date = cells.length > Math.max(closeIndex, volumeIndex) ? frenchDateToIso(cells[0]) : null;
      const close = date ? parseFrenchNumber(cells[closeIndex]) : null;
      if (date && close !== null) points.push([date, close, parseFrenchNumber(cells[volumeIndex])]);
    });
    return false;
  });
  return cleanSessions(points);
}

/** Longest range answered by one history request (Sika refuses more than three months). */
export const HISTORY_RANGE_DAYS = 88;

/**
 * Daily closes of a ticker ("SNTS.sn", "BRVMC") between two ISO dates, from the public form
 * of the history page. Returns [] when Sika has no data for the range; throws on any other
 * answer. Used by scripts/backfill-history.ts only, never by a request of the site.
 */
export async function fetchHistoryRange(ticker: string, from: string, to: string): Promise<PricePoint[]> {
  const response = await fetch("https://www.sikafinance.com/api/general/GetHistos", {
    method: "POST",
    headers: { ...SCRAPE_HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ ticker, datedeb: from, datefin: to, xperiod: "0" }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = (await response.json()) as { lst?: { Date?: unknown; Close?: unknown; Volume?: unknown }[] | null; error?: string };
  if (body.error === "nodata") return [];
  if (body.error || !Array.isArray(body.lst)) throw new Error(`réponse inattendue (${body.error || "sans liste"})`);
  return body.lst.flatMap((row): PricePoint[] => {
    const date = frenchDateToIso(String(row.Date ?? ""));
    if (!date || typeof row.Close !== "number" || row.Close <= 0) return [];
    return [[date, row.Close, typeof row.Volume === "number" && row.Volume > 0 ? row.Volume : null]];
  });
}

/** Followed indices; the Composite comes first: it dates the session. */
export const INDEX_CODES: readonly MarketIndexCode[] = ["BRVMC", "BRVM30", "BRVMPR"];
/** Upper bound of one index page download: indices never hold back the quotations for long. */
const INDEX_TIMEOUT_MS = 10_000;

/** One session of an index history page, newest first. */
export type IndexSession = { date: string; close: number; volume: number | null };

/** Parses the history table of an index (/marches/historiques/<CODE>), newest session first. */
export function parseIndexHistory(html: string): IndexSession[] {
  if (!html) return [];
  const $ = cheerio.load(html);
  const sessions: IndexSession[] = [];
  $("table").each((_, table) => {
    const headers = $(table).find("tr").first().find("th, td").map((__, c) => normalizeLabel($(c).text())).get();
    const closeIndex = headers.indexOf("cloture");
    const volumeIndex = headers.indexOf("volume fcfa");
    if (headers[0] !== "date" || closeIndex < 0) return;
    $(table).find("tr").each((__, tr) => {
      const cells = $(tr).find("td").map((___, c) => $(c).text()).get();
      const date = cells.length > closeIndex ? frenchDateToIso(cells[0]) : null;
      const close = date ? parseFrenchNumber(cells[closeIndex]) : null;
      if (!date || close === null || close <= 0) return;
      sessions.push({ date, close, volume: volumeIndex >= 0 ? parseFrenchNumber(cells[volumeIndex]) : null });
    });
    return false;
  });
  return sessions.sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Index values of the last session. Sika adds a row on a public holiday: no traded amount at
 * first, then a copy of the previous session (same close, same amount). The session is thus the
 * latest Composite row with a traded amount of its own. The
 * variation is computed from two closes: the "Variation" column of the market table is wrong
 * for some indices. Returns [] when the session cannot be established.
 */
export function buildMarketIndices(histories: Partial<Record<MarketIndexCode, IndexSession[]>>): MarketIndex[] {
  const session = histories.BRVMC?.find((row, i, rows) => {
    const previous = rows[i + 1];
    const isCopy = previous !== undefined && previous.close === row.close && previous.volume === row.volume;
    return (row.volume ?? 0) > 0 && !isCopy;
  })?.date;
  if (!session) return [];
  const indices: MarketIndex[] = [];
  for (const code of INDEX_CODES) {
    const rows = histories[code] ?? [];
    const position = rows.findIndex((row) => row.date === session);
    if (position < 0) continue;
    const { close } = rows[position];
    const previous = rows[position + 1]?.close;
    indices.push({ code, value: close, variation: previous ? ((close - previous) / previous) * 100 : null, date: session });
  }
  return indices;
}

/** Sessions of an index as price points, oldest first. */
export function indexPoints(sessions: readonly IndexSession[]): PricePoint[] {
  return sessions.map(({ date, close, volume }): PricePoint => [date, close, volume || null]).reverse();
}

/**
 * Downloads the history pages of the followed indices; a failed page leaves its index out.
 * `histories` receives the sessions read, so they can be recorded without another request.
 */
export async function fetchMarketIndices(
  histories: Partial<Record<MarketIndexCode, IndexSession[]>> = {}
): Promise<MarketIndex[]> {
  await Promise.all(
    INDEX_CODES.map(async (code) => {
      try {
        const { response, html } = await fetchHtmlWithTimeout(`https://www.sikafinance.com/marches/historiques/${code}`, INDEX_TIMEOUT_MS);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        histories[code] = parseIndexHistory(html);
      } catch (error) {
        console.warn(`Index ${code} unavailable:`, error instanceof Error ? error.message : error);
      }
    })
  );
  return buildMarketIndices(histories);
}

/**
 * Session of the quotations of the market page: the session of the indices, provided the
 * page shows the same Composite value. Otherwise (session under way, late page) null.
 */
export function quotationSessionDate(marketHtml: string | undefined, indices: readonly MarketIndex[]): string | null {
  const composite = indices.find((index) => index.code === "BRVMC");
  if (!marketHtml || !composite) return null;
  const $ = cheerio.load(marketHtml);
  // Columns of the index table: name, open, high, low, last, variation.
  const cells = $('a[href$="/marches/cotation_BRVMC"]').first().closest("tr").find("td");
  const last = parseFloat($(cells[4]).text().replace(/\s+/g, ""));
  return Math.abs(last - composite.value) < 0.005 ? composite.date : null;
}

/** Dividend detachment read from the Sika events page, before its tax basis is known. */
export type SikaDividendEvent = { exDate: string; paymentDate?: string; amount: number };

/**
 * Parses the dividend detachments of the events page (/marches/events/<SYMB>.<pays>).
 * The period "du <ex-date> au <payment date>" gives both dates (phase 0, §10.3). Returns
 * null when the events table is missing or when a detachment row cannot be read (no date or
 * amount, e.g. "Montant : -"), so that the stored events are kept; [] when the table is
 * readable and lists no detachment.
 */
export function parseEventsPage(html: string): SikaDividendEvent[] | null {
  if (!html) return null;
  const $ = cheerio.load(html);
  let events: SikaDividendEvent[] | null = null;
  $("table").each((_, table) => {
    const headers = $(table).find("tr").first().find("th, td").map((__, c) => normalizeLabel($(c).text())).get();
    const eventIndex = headers.indexOf("evenement");
    if (eventIndex < 0 || headers[0] !== "date") return;
    const commentIndex = headers.indexOf("commentaires");
    const found: SikaDividendEvent[] = [];
    let unreadable = false;
    $(table).find("tr").each((__, tr) => {
      const cells = $(tr).find("td").map((___, c) => $(c).text().replace(/\s+/g, " ").trim()).get();
      if (cells.length <= eventIndex || !normalizeLabel(cells[eventIndex]).startsWith("detachement du dividende")) return;
      const dates = cells[0].match(/\d{2}\/\d{2}\/\d{4}/g) ?? [];
      const exDate = dates[0] ? frenchDateToIso(dates[0]) : null;
      const amountMatch = (commentIndex >= 0 ? cells[commentIndex] : cells.join(" ")).match(/montant\s*:\s*([\d\s.,]+)/i);
      const amount = parseFrenchNumber(amountMatch?.[1]);
      if (!exDate || amount === null) {
        unreadable = true;
        return false;
      }
      if (amount <= 0) return;
      const paymentDate = dates[1] ? frenchDateToIso(dates[1]) : null;
      found.push(paymentDate ? { exDate, paymentDate, amount } : { exDate, amount });
    });
    events = unreadable ? null : found;
    return false;
  });
  return events;
}

/** Parsed fundamental pages of one stock; a null block was missing, unreadable or skipped. */
export type ScrapedFundamentals = {
  company: SikaCompanyPage | null;
  quote: SikaQuoteProfile | null;
  history: SikaHistory | null;
  events: SikaDividendEvent[] | null;
  /** Daily closes of the history page. */
  points?: PricePoint[];
  /** Why a block is null (HTTP error, missing table, time budget). */
  errors: string[];
};

/** Upper bound of one page download, used to decide whether a page still fits the budget. */
export const PAGE_TIMEOUT_MS = 15_000;

/**
 * Downloads and parses the company, history and events pages of one stock, one after the
 * other. A page is skipped when it could not finish before `deadline` (epoch ms); a failed
 * page leaves its block null without stopping the others. `quoteHtml` is the quote page
 * already downloaded with the dividends.
 */
export async function scrapeStockFundamentals(
  symbol: string,
  country: string,
  { quoteHtml, deadline }: { quoteHtml?: string; deadline?: number } = {}
): Promise<ScrapedFundamentals> {
  const result: ScrapedFundamentals = {
    company: null,
    quote: quoteHtml ? parseQuoteProfile(quoteHtml) : null,
    history: null,
    events: null,
    errors: [],
  };
  if (!result.quote) result.errors.push("cotation: tableau des périodes absent");

  const pages = [
    { name: "societe", url: `https://www.sikafinance.com/marches/societe/${symbol}.${country}` },
    { name: "historiques", url: `https://www.sikafinance.com/marches/historiques/${symbol}.${country}` },
    { name: "events", url: `https://www.sikafinance.com/marches/events/${symbol}.${country}` },
  ] as const;

  for (const page of pages) {
    if (deadline !== undefined && Date.now() + PAGE_TIMEOUT_MS > deadline) {
      result.errors.push(`${page.name}: budget de temps atteint`);
      continue;
    }
    try {
      const { response, html } = await fetchHtmlWithTimeout(page.url, PAGE_TIMEOUT_MS);
      if (!response.ok) {
        result.errors.push(`${page.name}: HTTP ${response.status}`);
        continue;
      }
      if (page.name === "societe") result.company = parseCompanyPage(html);
      if (page.name === "historiques") {
        result.history = parseHistoryPage(html);
        result.points = parseHistoryPoints(html);
      }
      if (page.name === "events") result.events = parseEventsPage(html);
      const parsed = { societe: result.company, historiques: result.history, events: result.events }[page.name];
      if (parsed === null) result.errors.push(`${page.name}: tableau introuvable ou illisible`);
    } catch (error) {
      result.errors.push(`${page.name}: ${error instanceof Error ? error.name : "erreur"}`);
    }
  }
  return result;
}
