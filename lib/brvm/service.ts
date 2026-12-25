import {
  fetchBRVMSectors,
  INDEX_CODES,
  indexPoints,
  type IndexSession,
  fetchMarketIndices,
  quotationSessionDate,
  mergeScrapedQuotes,
  scrapeSikaQuotes,
  scrapeStockDividends,
  scrapeStockFundamentals,
  fetchSikaCompanyPresentation,
} from "./scrape.js";
import { cleanSessions, computePerformances, computeRisk } from "./history.js";
import { buildFundamentalsImport } from "./fundamentals/import.js";
import { analyzeFundamentals } from "./fundamentals/ratios.js";
import { buildFundamentalSnapshot, normalizeSnapshots, type FundamentalSnapshot } from "./fundamentals/snapshot.js";
import { applyManualPeriod, validateCorporateActionRequest, validateManualPeriod } from "./fundamentals/manual.js";
import {
  deletePendingQualitative,
  getPendingQualitative,
  savePendingQualitative,
  appendAuditEntries,
  getAuditEntries,
  getCorporateActions,
  saveCorporateActions,
  getDescription,
  getStockFundamentals,
  getStocksFundamentals,
  getBulletinAnalyses,
  getDivCursor,
  getPriceHistory,
  recordPriceHistory,
  getSectorMap,
  getState,
  isSyncing,
  saveDescription,
  saveSectorMap,
  saveState,
  saveStockDividends,
  saveStockFundamentals,
  setDivCursor,
  StateLockBusyError,
  withStateLock,
  withStockLock,
} from "./store.js";
import { generateCompanyDescription, generateQualitativeProfile } from "./gemini.js";
import { analyzeBulletinPdf, downloadBulletinPdf } from "./boc-analysis.js";
import { keptSources, qualitativeAudit, sanitizeQualitativeContent, hasQualitativeContent } from "./fundamentals/qualitative.js";
import {
  checkCompositionUpdate,
  confirmCompositionUpdate,
} from "./composition-watch.js";
import { scrapeOfficialBulletins, validateBulletinUrlForDateCode } from "./bulletins.js";
import { getBulletinAnalysis, saveBulletinAnalysis } from "./store.js";
import { checkRateLimit } from "./http.js";
import { BusinessError, internalError } from "./errors.js";
import { adjustDividendEvent, adjustFinancialPeriod } from "./fundamentals/adjust.js";
import { comparableRatios, ratioPositions, sectorAggregates } from "./fundamentals/peers.js";
import { extractPassages, stockAliases } from "./notices.js";
import type {
  BulletinAnalysis,
  CorporateAction,
  DividendHistory,
  FundamentalsResponse,
  MarketIndexCode,
  Performances,
  PriceHistoryResponse,
  PeriodKind,
  QualitativeProfile,
  SectorPeer,
  SectorPeersResponse,
  MarketFundamentalsResponse,
  StockNoticesResponse,
  StockData,
  StockFundamentalsRecord,
} from "./types.js";

/** Returns the configured BRVM 30 composition document URL. */
function brvm30Url() {
  return process.env.BRVM_30_URL || "";
}

/** Returns stocks together with their synchronization status and metadata. */
export async function listStocks() {
  const [state, syncing] = await Promise.all([getState(), isSyncing()]);
  return {
    success: true,
    stocks: state.stocks,
    lastSync: state.lastSync,
    isSyncing: syncing,
    brvm30Url: brvm30Url(),
    compositionVersion: state.compositionVersion,
    compositionUpdate: state.pendingComposition ?? null,
    indices: state.indices ?? [],
    sessionDate: state.sessionDate ?? null,
  };
}

/** Activates a pending composition candidate after an explicit human confirmation. */
export async function confirmComposition(id: string) {
  const result = await confirmCompositionUpdate(id);
  return result;
}

/** Response returned when the state lock stays held by another writer. */
const STATE_BUSY_RESPONSE = {
  status: 409 as const,
  body: {
    success: false,
    message: "Une mise à jour des données est déjà en cours. Réessayez dans quelques instants.",
  },
};

/** Scrapes current quotations and persists the refreshed stock state. */
export async function syncQuotations() {
  try {
    return await withStateLock("quotations", runQuotationSync);
  } catch (error) {
    if (error instanceof StateLockBusyError) {
      return {
        status: 409 as const,
        body: {
          success: false,
          message: "La synchronisation est déjà en cours.",
        },
      };
    }
    throw error;
  }
}

/** Time left to each history write for a busy lock: the quotations never wait long for them. */
const HISTORY_LOCK_WAIT_MS = 2000;

/**
 * Records the closes of one session: the index sessions just downloaded, then the close of
 * each stock. Returns the performances of the stocks recorded. A failure is logged and leaves
 * a gap, filled when the dividend batch next reads the history page of the stock.
 */
async function recordSession(
  stocks: StockData[],
  sessionDate: string,
  indexHistories: Partial<Record<MarketIndexCode, IndexSession[]>>
): Promise<Record<string, Performances>> {
  const calendar = new Set(cleanSessions(indexPoints(indexHistories.BRVMC ?? [])).map(([date]) => date));
  const performances: Record<string, Performances> = {};
  const guard = (code: string, write: () => Promise<void>) =>
    withStockLock(code, write, { waitMs: HISTORY_LOCK_WAIT_MS }).catch((error) => console.warn(`History of ${code} not recorded:`, error));
  await Promise.all([
    ...INDEX_CODES.map((code) =>
      guard(code, async () => {
        await recordPriceHistory(code, cleanSessions(indexPoints(indexHistories[code] ?? []), calendar));
      })
    ),
    ...stocks.map(({ symbol, currentPrice, source }) =>
      guard(symbol, async () => {
        if (currentPrice === null || source !== "scraped") return;
        performances[symbol] = computePerformances(await recordPriceHistory(symbol, [[sessionDate, currentPrice, null]]));
      })
    ),
  ]);
  return performances;
}

/** Quotation synchronization body; runs while holding the state lock. */
async function runQuotationSync() {
  const state = await getState();
  if (state.lastSync) {
    const elapsed = Date.now() - new Date(state.lastSync).getTime();
    if (!isNaN(elapsed) && elapsed < 2 * 60 * 1000) {
      const waitSeconds = Math.ceil((120000 - elapsed) / 1000);
      return {
        status: 429 as const,
        body: {
          success: false,
          message: `Veuillez patienter ${waitSeconds} seconde(s) avant la prochaine synchronisation.`,
          nextAllowedAt: new Date(new Date(state.lastSync).getTime() + 120000).toISOString(),
        },
      };
    }
  }

  try {
    // Indices never block the quotations: a failure keeps the previous values, with their date.
    const marketPage: { html?: string } = {};
    const indexHistories: Partial<Record<MarketIndexCode, IndexSession[]>> = {};
    const [scraped, freshIndices] = await Promise.all([scrapeSikaQuotes(marketPage), fetchMarketIndices(indexHistories)]);

    let sectorMap;
    try {
      sectorMap = await fetchBRVMSectors();
      await saveSectorMap(sectorMap);
    } catch (e) {
      console.error("Failed to fetch sectors, using cached map:", e);
      sectorMap = await getSectorMap();
    }

    if (scraped.length === 0) {
      throw new BusinessError("Aucune cotation n'a pu être extraite de Sika Finance.");
    }

    const lastSync = new Date().toISOString();
    const stocks = mergeScrapedQuotes(state.stocks, scraped, sectorMap, lastSync);
    const scrapedCount = stocks.filter((s) => s.source === "scraped").length;
    const minRequired = Math.ceil(stocks.length * 0.9); // At least 90% (27/30)

    if (scrapedCount < minRequired) {
      throw new BusinessError(`Moins de ${minRequired} titres appariés (${scrapedCount}/${stocks.length}). Synchronisation annulée.`);
    }

    const indices = freshIndices.length > 0 ? freshIndices : (state.indices ?? []);
    const sessionDate = quotationSessionDate(marketPage.html, freshIndices);
    // Only confirmed closes are recorded, once per session: never a price read during trading.
    let { performances, historyDate } = state;
    if (sessionDate && sessionDate !== historyDate) {
      performances = { ...performances, ...(await recordSession(stocks, sessionDate, indexHistories)) };
      historyDate = sessionDate;
    }
    await saveState({ ...state, stocks, lastSync, indices, sessionDate, performances, historyDate });
    const servedStocks = (await getState()).stocks;

    // Composition watch runs under the same lock but never blocks quotations:
    // a download, model or validation failure only extends the retry delay.
    const compositionUpdate = await checkCompositionUpdate().catch((error) => {
      console.error("Composition watch failed:", error);
      return null;
    });

    return {
      status: 200 as const,
      body: {
        success: true,
        message: "Synchronisation des cotations terminée.",
        stocks: servedStocks,
        lastSync,
        isSyncing: false,
        brvm30Url: brvm30Url(),
        compositionVersion: state.compositionVersion,
        compositionUpdate: compositionUpdate ?? null,
        indices,
        sessionDate,
      },
    };
  } catch (error) {
    if (error instanceof BusinessError) {
      return {
        status: 500 as const,
        body: { success: false, message: `La synchronisation a échoué: ${error.message}` },
      };
    }
    return internalError(error, "La synchronisation a échoué.", "Quotation sync");
  }
}

/** Refreshes and persists dividend history for one stock symbol. */
export async function syncDividendsForSymbol(symbol: string, callerIp?: string) {
  if (callerIp) {
    const allowed = await checkRateLimit("divs", callerIp);
    if (!allowed) {
      return {
        status: 429 as const,
        body: { success: false, message: "Trop de requêtes. Veuillez patienter une minute." },
      };
    }
  }

  const target = symbol.toUpperCase();
  const stock = (await getState()).stocks.find((s) => s.symbol.toUpperCase() === target);
  if (!stock) {
    return {
      status: 404 as const,
      body: { success: false, message: "Action non trouvée." },
    };
  }

  let dividends;
  const quotePage: { html?: string } = {};
  // Same bound as the batch: the fundamental pages are skipped when they cannot finish in time.
  const startedAt = Date.now();
  try {
    // Scraping happens outside the lock: only the write below is serialized.
    dividends = await scrapeStockDividends(stock.symbol, stock.country, quotePage);
  } catch (error) {
    if (error instanceof BusinessError) {
      return {
        status: 500 as const,
        body: { success: false, message: `La synchronisation des dividendes a échoué: ${error.message}` },
      };
    }
    return internalError(error, "La synchronisation des dividendes a échoué.", `Dividend sync ${stock.symbol}`);
  }

  try {
    // Only this stock's dividend field is written: market data and other stocks are untouched.
    // A stock stays "pending" until a quotation is scraped: dividends alone give no price.
    const scraped = await scrapeStockFundamentals(stock.symbol, stock.country, {
      quoteHtml: quotePage.html,
      deadline: startedAt + DIVIDEND_BATCH_HARD_LIMIT_MS,
    });
    const saved = await saveDividendsAndFundamentals(stock, dividends, scraped);
    if (!saved) {
      // The stock left the composition while its history was being scraped.
      return {
        status: 404 as const,
        body: { success: false, message: "Action non trouvée." },
      };
    }
  } catch (error) {
    if (error instanceof StateLockBusyError) return STATE_BUSY_RESPONSE;
    throw error;
  }

  const updatedStock = (await getState()).stocks.find((s) => s.symbol === stock.symbol);
  if (!updatedStock) {
    return {
      status: 404 as const,
      body: { success: false, message: "Action non trouvée." },
    };
  }
  return {
    status: 200 as const,
    body: {
      success: true,
      message: `Historique des dividendes de ${stock.symbol} mis à jour avec succès !`,
      stock: updatedStock,
    },
  };
}

/** Stocks refreshed per run of the dividend cron: a full cycle of 30 stocks takes 6 days (audit M-12). */
export const DIVIDEND_BATCH_SIZE = 5;
/**
 * No new stock is scraped once this time has elapsed. A scrape can last up to its 15 s
 * fetch timeout, so the last one ends by ~55 s, with time left to save and answer within
 * the 60 s function limit.
 */
export const DIVIDEND_BATCH_BUDGET_MS = 40_000;
/**
 * The fundamental pages of a stock (3 more requests, plan phase 2) are only downloaded while
 * each one can finish before this time, leaving room to save and answer within 60 s.
 */
export const DIVIDEND_BATCH_HARD_LIMIT_MS = 55_000;

/**
 * Saves a stock's dividend history and the fundamentals imported from Sika, under the
 * stock lock, from a fresh read of its record (D11 merge). A fundamentals failure is
 * logged and never blocks the dividends. Returns false when the stock left the composition.
 */
async function saveDividendsAndFundamentals(
  stock: StockData,
  dividends: DividendHistory[],
  scraped: Awaited<ReturnType<typeof scrapeStockFundamentals>>
): Promise<boolean> {
  return withStockLock(stock.symbol, async () => {
    const now = new Date().toISOString();
    if (!(await saveStockDividends(stock.symbol, dividends, now))) return false;
    try {
      const actions = await getCorporateActions();
      const record = await getStockFundamentals(stock.symbol);
      const { update, rejected } = buildFundamentalsImport(record, scraped, stock, dividends, actions, now);
      for (const message of [...scraped.errors, ...rejected]) {
        console.warn(`Fundamentals import ${stock.symbol}: ${message}`);
      }
      await saveStockFundamentals(stock.symbol, update);
    } catch (error) {
      console.error(`Fundamentals import failed for ${stock.symbol}:`, error);
    }
    try {
      await recordPriceHistory(stock.symbol, scraped.points ?? []);
    } catch (error) {
      console.error(`History import failed for ${stock.symbol}:`, error);
    }
    return true;
  });
}

/** One stock of a dividend batch; `cursorAfter` is set for stocks taken from the cursor sequence. */
export type DividendBatchItem = { stock: StockData; cursorAfter?: number };

/**
 * Picks the stocks of a dividend batch: first the stocks without any dividend history yet
 * (in composition order), then the cursor sequence, without duplicates (audit M-12).
 */
export function selectDividendBatch(stocks: StockData[], cursor: number, batchSize: number): DividendBatchItem[] {
  const count = stocks.length;
  if (count === 0) return [];
  const start = ((cursor % count) + count) % count;
  const items: DividendBatchItem[] = stocks
    .filter((stock) => stock.dividends.length === 0)
    .slice(0, batchSize)
    .map((stock) => ({ stock }));
  const chosen = new Set(items.map((item) => item.stock.symbol));

  for (let step = 0; step < count && items.length < batchSize; step++) {
    const stock = stocks[(start + step) % count];
    if (chosen.has(stock.symbol)) continue;
    chosen.add(stock.symbol);
    items.push({ stock, cursorAfter: (start + step + 1) % count });
  }
  return items;
}

/**
 * Refreshes a batch of stock dividend histories: stocks without history first, then the
 * cursor sequence. Each stock is saved as soon as it is scraped, under its own lock; the
 * batch stops scraping once `budgetMs` has elapsed. The cursor only moves past the stocks
 * of its sequence that were actually processed.
 */
export async function syncDividendsBatch(
  batchSize = DIVIDEND_BATCH_SIZE,
  { budgetMs = DIVIDEND_BATCH_BUDGET_MS }: { budgetMs?: number } = {}
) {
  const startedAt = Date.now();
  const { stocks } = await getState();
  if (stocks.length === 0) {
    return { success: true, updated: [] as string[], cursor: 0 };
  }
  const cursor = (await getDivCursor()) % stocks.length;
  let nextCursor = cursor;
  const updated: string[] = [];

  for (const { stock, cursorAfter } of selectDividendBatch(stocks, cursor, batchSize)) {
    if (Date.now() - startedAt >= budgetMs) {
      console.warn(`Dividend batch stopped after ${updated.length} stock(s): time budget reached.`);
      break;
    }
    if (cursorAfter !== undefined) nextCursor = cursorAfter;
    try {
      const quotePage: { html?: string } = {};
      const dividends = await scrapeStockDividends(stock.symbol, stock.country, quotePage);
      const scraped = await scrapeStockFundamentals(stock.symbol, stock.country, {
        quoteHtml: quotePage.html,
        deadline: startedAt + DIVIDEND_BATCH_HARD_LIMIT_MS,
      });
      const saved = await saveDividendsAndFundamentals(stock, dividends, scraped);
      if (saved) updated.push(stock.symbol);
    } catch (error) {
      console.error(`Dividend batch sync failed for ${stock.symbol}:`, error);
    }
  }

  await setDivCursor(nextCursor);
  return { success: true, updated, cursor: nextCursor };
}

/** Returns a cached or freshly generated sourced company description, or none (audit M-06). Checks rate limit ONLY on cache miss. */
export async function companyDescription(symbol: string, country: string, callerIp?: string) {
  const targetSymbol = symbol.toUpperCase();
  const targetCountry = country.toLowerCase();

  const state = await getState();
  const stock = state.stocks.find(
    (s: StockData) => s.symbol.toUpperCase() === targetSymbol && s.country.toLowerCase() === targetCountry
  );

  if (!stock) {
    return {
      status: 404 as const,
      body: {
        success: false,
        message: "Action ou pays non trouvé dans l'indice BRVM 30.",
      },
    };
  }

  const cacheKey = `${targetSymbol}.${targetCountry}`;
  const cached = await getDescription(cacheKey);
  if (cached) {
    return {
      status: 200 as const,
      body: {
        success: true,
        description: cached.description,
        sources: cached.sources,
        origin: cached.origin ?? "ai",
        source: "cache",
      },
    };
  }

  // Rate limit checked only on cache miss before calling the AI model
  if (callerIp) {
    const allowed = await checkRateLimit("desc", callerIp);
    if (!allowed) {
      return {
        status: 429 as const,
        body: { success: false, message: "Trop de requêtes. Veuillez patienter une minute." },
      };
    }
  }

  // Sika Finance's own presentation first: factual, and no model call.
  const sika = await fetchSikaCompanyPresentation(targetSymbol, targetCountry);
  if (sika) {
    const sources = [{ title: "Sika Finance — fiche société", uri: sika.url }];
    await saveDescription(cacheKey, { description: sika.description, sources, origin: "sika", generatedAt: new Date().toISOString() });
    return {
      status: 200 as const,
      body: { success: true, description: sika.description, sources, origin: "sika" as const, source: "sika" },
    };
  }

  try {
    const generated = await generateCompanyDescription(stock.name, targetSymbol, targetCountry);
    if (generated) {
      await saveDescription(cacheKey, { ...generated, origin: "ai", generatedAt: new Date().toISOString() });
      return {
        status: 200 as const,
        body: {
          success: true,
          description: generated.description,
          sources: generated.sources,
          origin: "ai" as const,
          source: "ai-generation",
        },
      };
    }
  } catch (error) {
    console.error(`Gemini description generation failed for ${targetSymbol}:`, error);
  }

  // No sourced description (no model, no text or no web source): nothing is shown nor cached.
  return {
    status: 200 as const,
    body: {
      success: true,
      description: null,
      sources: [],
      source: "none",
    },
  };
}

/** Returns the latest official BRVM bulletins (BOC). */
export async function listBulletins() {
  const bulletins = await scrapeOfficialBulletins();
  return { status: 200 as const, body: { success: true, bulletins } };
}

/** Evaluates and returns analysis for an official BRVM bulletin. Checks rate limit ONLY on cache miss. */
export async function analyzeBulletin(dateCode: string, url: string, callerIp?: string) {
  if (!dateCode || !url) {
    return {
      status: 400 as const,
      body: { success: false, message: "Date ou URL du bulletin manquante." },
    };
  }

  const cached = await getBulletinAnalysis(dateCode);
  if (cached) {
    return {
      status: 200 as const,
      body: {
        success: true,
        analysis: cached.analysis,
        sources: cached.sources,
        source: "cache",
      },
    };
  }

  if (!validateBulletinUrlForDateCode(url, dateCode)) {
    return {
      status: 400 as const,
      body: { success: false, message: "L'URL fournie ne correspond pas à la date du bulletin." },
    };
  }

  // Validate URL is in official scraped bulletins
  try {
    const officialBulletins = await scrapeOfficialBulletins();
    const normalizedUrl = new URL(url).href;
    const isOfficial = officialBulletins.some(
      (b) => b.dateCode === dateCode && new URL(b.url).href === normalizedUrl
    );
    if (!isOfficial) {
      return {
        status: 400 as const,
        body: { success: false, message: "L'URL spécifiée ne fait pas partie des bulletins officiels scannés." },
      };
    }
  } catch (e) {
    console.error("Could not verify official bulletin list:", e);
    return {
      status: 503 as const,
      body: { success: false, message: "Impossible de vérifier la liste des bulletins officiels." },
    };
  }

  // Rate limit checked only on cache miss before calling the AI model
  if (callerIp) {
    const allowed = await checkRateLimit("boc", callerIp);
    if (!allowed) {
      return {
        status: 429 as const,
        body: { success: false, message: "Trop de requêtes. Veuillez patienter une minute." },
      };
    }
  }

  let result: BulletinAnalysis;
  try {
    const pdf = await downloadBulletinPdf(url);
    result = await analyzeBulletinPdf(dateCode, pdf, url);
  } catch (error) {
    if (error instanceof BusinessError) {
      return { status: 502 as const, body: { success: false, message: error.message } };
    }
    return internalError(error, "Erreur lors de la génération de l'analyse.", `Bulletin analysis ${dateCode}`);
  }
  await saveBulletinAnalysis(dateCode, result);
  return {
    status: 200 as const,
    body: {
      success: true,
      analysis: result.analysis,
      sources: result.sources,
    },
  };
}

/** Display order of the periods of one year, annual accounts first. */
const PERIOD_ORDER: Record<PeriodKind, number> = { FY: 0, "9M": 1, Q3: 2, H1: 3, Q1: 4 };

/**
 * Returns the fundamental analysis data of one stock (plan phase 1): market profile,
 * financial periods and dividend events on the current share base (D12, net amounts D20),
 * corporate actions and the validated qualitative profile only (D8).
 */
export async function stockFundamentals(symbol: string) {
  const target = symbol.trim().toUpperCase();
  const stock = (await getState()).stocks.find((s) => s.symbol.toUpperCase() === target);
  if (!stock) {
    return {
      status: 404 as const,
      body: { success: false, message: "Action non trouvée dans l'indice BRVM 30." },
    };
  }
  const [record, allActions] = await Promise.all([getStockFundamentals(stock.symbol), getCorporateActions()]);
  return { status: 200 as const, body: buildFundamentals(stock, record, allActions) };
}

/** Returns the daily closes of a stock or a followed index, with the risk profile (FEAT-06). */
export async function priceHistory(symbol: string) {
  const target = symbol.trim().toUpperCase();
  const isIndex = (INDEX_CODES as readonly string[]).includes(target);
  if (!isIndex && !(await getState()).stocks.some((s) => s.symbol === target)) return UNKNOWN_STOCK_RESPONSE;
  const [points, composite] = await Promise.all([getPriceHistory(target), getPriceHistory("BRVMC")]);
  const calendar = composite.map(([date]) => date);
  const risk = computeRisk(points, calendar);
  const body: PriceHistoryResponse = { success: true, symbol: target, points, risk };
  return { status: 200 as const, body };
}

/** Builds the served fundamentals of one stock from its stored record (adjusted on read, D12). */
function buildFundamentals(stock: StockData, record: StockFundamentalsRecord, allActions: CorporateAction[]): FundamentalsResponse {
  const actions = allActions.filter((a) => a.symbol === stock.symbol).sort((a, b) => a.date.localeCompare(b.date));

  const financials = (record.financials ?? [])
    .map((period) => adjustFinancialPeriod(period, stock.symbol, actions))
    .sort((a, b) => b.year - a.year || PERIOD_ORDER[a.period] - PERIOD_ORDER[b.period]);
  const dividendEvents = (record.dividendEvents ?? [])
    .map((event) => adjustDividendEvent(event, stock.symbol, stock.country, actions))
    .sort((a, b) => b.exDate.localeCompare(a.exDate));
  const market = record.market ?? null;
  const qualitative = record.qualitative?.status === "validated" ? record.qualitative : null;
  const shares = market?.sharesOutstanding ?? null;
  const marketCap =
    stock.currentPrice !== null && shares !== null ? Math.round((stock.currentPrice * shares) / 1_000_000) : null;

  return {
    success: true,
    symbol: stock.symbol,
    name: stock.name,
    country: stock.country,
    grid: stock.sector,
    status: market || financials.length > 0 || dividendEvents.length > 0 || qualitative ? "available" : "pending",
    currentPrice: stock.currentPrice,
    marketCap,
    market,
    financials,
    dividendEvents,
    corporateActions: actions,
    qualitative,
    analysis: analyzeFundamentals({ grid: stock.sector, price: stock.currentPrice, marketCap, market, financials, qualitative }),
  };
}

/**
 * Returns the stocks of the requested stock's sector with their PER and one-year beta, and the
 * sector aggregates (PER and beta comparators of the stock page). Values are computed on read
 * the same way as on each stock's own page; a missing value stays null.
 */
export async function sectorPeers(symbol: string) {
  const target = symbol.trim().toUpperCase();
  const state = await getState();
  const stock = state.stocks.find((s) => s.symbol.toUpperCase() === target);
  if (!stock) return UNKNOWN_STOCK_RESPONSE;

  const sameSector = state.stocks.filter((s) => s.sector === stock.sector);
  const all = await servedFundamentals(sameSector);
  const ratios = all.map((served) => comparableRatios(served.analysis));
  const peers: SectorPeer[] = sameSector.map((s, i) => {
    const served = all[i];
    const per = served.analysis.latest.find((r) => r.id === "per");
    return {
      symbol: s.symbol,
      name: s.name,
      country: s.country,
      marketCap: served.marketCap,
      per: per?.value ?? null,
      ...(per?.note ? { perNote: per.note } : {}),
      perYear: served.analysis.latestYear,
      beta1y: served.market?.beta1y ?? null,
    };
  });
  const body: SectorPeersResponse = {
    success: true,
    symbol: stock.symbol,
    sector: stock.sector,
    peers,
    aggregates: sectorAggregates(peers),
    positions: ratioPositions(ratios[sameSector.indexOf(stock)], ratios),
  };
  return { status: 200 as const, body };
}

/** Served fundamentals of several stocks, read in one round trip. */
async function servedFundamentals(stocks: StockData[]): Promise<FundamentalsResponse[]> {
  const [records, allActions] = await Promise.all([getStocksFundamentals(stocks.map((s) => s.symbol)), getCorporateActions()]);
  return stocks.map((stock, i) => buildFundamentals(stock, records[i], allActions));
}

/** Ratios, completeness and dividend events of every stock (ratio filters, dividend calendar). */
export async function marketFundamentals() {
  const { stocks } = await getState();
  const body: MarketFundamentalsResponse = {
    success: true,
    stocks: (await servedFundamentals(stocks)).map((served) => ({
      symbol: served.symbol,
      latestYear: served.analysis.latestYear,
      completeness: served.analysis.completeness.score,
      ratios: comparableRatios(served.analysis),
      dividendEvents: served.dividendEvents.map(({ exDate, paymentDate, netAdjustedAmount, basisUnverified }) => ({
        exDate,
        ...(paymentDate ? { paymentDate } : {}),
        netAdjustedAmount,
        ...(basisUnverified ? { basisUnverified } : {}),
      })),
    })),
  };
  return { status: 200 as const, body };
}

/**
 * Passages about one stock in the bulletins already analyzed. Only cached analyses are read:
 * opening a stock page never starts an AI analysis.
 */
export async function stockNotices(symbol: string) {
  const target = symbol.trim().toUpperCase();
  const { stocks } = await getState();
  const stock = stocks.find((s) => s.symbol.toUpperCase() === target);
  if (!stock) return UNKNOWN_STOCK_RESPONSE;
  const bulletins = await scrapeOfficialBulletins();
  const analyses = await getBulletinAnalyses(bulletins.map((b) => b.dateCode));
  const aliases = stockAliases(stock, stocks);
  const notices = bulletins.flatMap((b, i) => {
    const passages = analyses[i] ? extractPassages(analyses[i].analysis, aliases) : [];
    return passages.length > 0 ? [{ dateCode: b.dateCode, date: b.dateStr, url: b.url, passages }] : [];
  });
  const body: StockNoticesResponse = {
    success: true,
    symbol: stock.symbol,
    notices,
    analyzed: analyses.filter(Boolean).length,
    listed: bulletins.length,
  };
  return { status: 200 as const, body };
}

/** Today's date in ISO format (UTC). */
function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** 404 response for a symbol outside the composition. */
const UNKNOWN_STOCK_RESPONSE = {
  status: 404 as const,
  body: { success: false, message: "Action non trouvée dans l'indice BRVM 30." },
};

/**
 * Saves a manual entry for one period of a stock (plan phase 3, D11, D18): validated against
 * the stock's grid, written under the stock lock, one journal entry per change.
 */
export async function saveManualFundamentals(symbol: string, body: unknown) {
  const target = symbol.trim().toUpperCase();
  const stock = (await getState()).stocks.find((s) => s.symbol.toUpperCase() === target);
  if (!stock) return UNKNOWN_STOCK_RESPONSE;

  const validation = validateManualPeriod(body, stock.sector, todayIso());
  if (!validation.ok) return { status: 400 as const, body: { success: false, message: validation.message } };

  try {
    const actions = await getCorporateActions();
    const outcome = await withStockLock(stock.symbol, async () => {
      const now = new Date().toISOString();
      const record = await getStockFundamentals(stock.symbol);
      const applied = applyManualPeriod(record.financials ?? [], validation.value, stock.symbol, now, actions);
      if (!applied.ok) return applied;
      if (applied.value.audit.length > 0) {
        // Saved with its journal entries in one transaction (D18).
        if (!(await saveStockFundamentals(stock.symbol, { financials: applied.value.financials }, applied.value.audit))) return null;
      }
      return applied;
    });
    if (outcome === null) return UNKNOWN_STOCK_RESPONSE;
    if (!outcome.ok) return { status: 400 as const, body: { success: false, message: outcome.message } };
    const changes = outcome.value.audit.length;
    return {
      status: 200 as const,
      body: {
        success: true,
        message: changes === 0 ? "Aucune modification." : `${changes} modification(s) enregistrée(s).`,
        period: outcome.value.period,
      },
    };
  } catch (error) {
    if (error instanceof StateLockBusyError) return STATE_BUSY_RESPONSE;
    throw error;
  }
}

/** Adds or removes a corporate action (D12), under the state lock, and journals it on the stock. */
export async function updateCorporateActions(body: unknown) {
  const symbols = (await getState()).stocks.map((s) => s.symbol);
  const validation = validateCorporateActionRequest(body, symbols, todayIso());
  if (!validation.ok) return { status: 400 as const, body: { success: false, message: validation.message } };
  const request = validation.value;
  const symbol = request.kind === "add" ? request.action.symbol : request.symbol;
  const date = request.kind === "add" ? request.action.date : request.date;

  try {
    return await withStateLock("maintenance", async () => {
      const actions = await getCorporateActions();
      const index = actions.findIndex((a) => a.symbol === symbol && a.date === date);
      const now = new Date().toISOString();
      if (request.kind === "add") {
        if (index >= 0) {
          return { status: 409 as const, body: { success: false, message: "Une opération existe déjà à cette date pour ce titre." } };
        }
        const next = [...actions, request.action];
        await saveCorporateActions(next, {
          symbol,
          entries: [{ at: now, symbol, path: `corporateActions.${date}`, before: null, after: request.action }],
        });
        return { status: 200 as const, body: { success: true, message: "Opération enregistrée.", corporateActions: next.filter((a) => a.symbol === symbol) } };
      }
      if (index < 0) return { status: 404 as const, body: { success: false, message: "Aucune opération à cette date pour ce titre." } };
      const removed = actions[index];
      const next = actions.filter((_, i) => i !== index);
      await saveCorporateActions(next, {
        symbol,
        entries: [{ at: now, symbol, path: `corporateActions.${date}`, before: removed, after: null }],
      });
      return { status: 200 as const, body: { success: true, message: "Opération supprimée.", corporateActions: next.filter((a) => a.symbol === symbol) } };
    });
  } catch (error) {
    if (error instanceof StateLockBusyError) return STATE_BUSY_RESPONSE;
    throw error;
  }
}

/** Returns the latest admin journal entries of a stock (D18), newest first. */
export async function stockAuditLog(symbol: string, limitText = "") {
  const target = symbol.trim().toUpperCase();
  const stock = (await getState()).stocks.find((s) => s.symbol.toUpperCase() === target);
  if (!stock) return UNKNOWN_STOCK_RESPONSE;
  const limit = Number.parseInt(limitText, 10);
  const entries = await getAuditEntries(stock.symbol, Number.isFinite(limit) && limit > 0 ? limit : 100);
  return { status: 200 as const, body: { success: true, symbol: stock.symbol, entries } };
}

/** Finds a stock of the composition by symbol (any case). */
async function findStock(symbol: string): Promise<StockData | undefined> {
  const target = symbol.trim().toUpperCase();
  return (await getState()).stocks.find((s) => s.symbol.toUpperCase() === target);
}

/** Returns the AI proposal awaiting review and the published profile of a stock (operator, D8). */
export async function qualitativeReview(symbol: string) {
  const stock = await findStock(symbol);
  if (!stock) return UNKNOWN_STOCK_RESPONSE;
  const [pending, record] = await Promise.all([getPendingQualitative(stock.symbol), getStockFundamentals(stock.symbol)]);
  return {
    status: 200 as const,
    body: { success: true, symbol: stock.symbol, pending, published: record.qualitative ?? null },
  };
}

/**
 * Operator actions on the qualitative profile (plan phase 6, D8):
 * - "generate": asks Gemini (Google Search) for a sourced proposal, kept pending;
 * - "validate": publishes the proposal, with the operator's corrections and kept sources;
 * - "reject": deletes the proposal.
 * Each published change is journaled (D18).
 */
export async function updateQualitative(symbol: string, body: unknown, callerIp?: string) {
  const stock = await findStock(symbol);
  if (!stock) return UNKNOWN_STOCK_RESPONSE;
  const request = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const now = new Date().toISOString();

  if (request.action === "generate") {
    if (callerIp && !(await checkRateLimit("qualitative", callerIp))) {
      return { status: 429 as const, body: { success: false, message: "Trop de générations. Réessayez dans une heure." } };
    }
    let generated;
    try {
      generated = await generateQualitativeProfile(stock.name, stock.symbol, stock.country, stock.sector);
    } catch (error) {
      return internalError(error, "La génération du profil a échoué.", `Qualitative ${stock.symbol}`);
    }
    if (!generated) {
      return {
        status: 422 as const,
        body: { success: false, message: "Aucune proposition sourcée n'a pu être générée : rien n'a été enregistré." },
      };
    }
    const pending: QualitativeProfile = { status: "pending", ...generated.content, sources: generated.sources, generatedAt: now };
    await savePendingQualitative(stock.symbol, pending);
    await appendAuditEntries(stock.symbol, [{ at: now, symbol: stock.symbol, path: "qualitative.pending", before: null, after: "generated" }]);
    return { status: 200 as const, body: { success: true, message: "Proposition générée, à relire avant validation.", pending } };
  }

  if (request.action === "reject") {
    const pending = await getPendingQualitative(stock.symbol);
    if (!pending) return { status: 404 as const, body: { success: false, message: "Aucune proposition en attente." } };
    await deletePendingQualitative(stock.symbol);
    await appendAuditEntries(stock.symbol, [{ at: now, symbol: stock.symbol, path: "qualitative.pending", before: "generated", after: "rejected" }]);
    return { status: 200 as const, body: { success: true, message: "Proposition rejetée." } };
  }

  if (request.action !== "validate") {
    return { status: 400 as const, body: { success: false, message: "Action inconnue." } };
  }
  const pending = await getPendingQualitative(stock.symbol);
  if (!pending) return { status: 404 as const, body: { success: false, message: "Aucune proposition en attente." } };
  const content = sanitizeQualitativeContent(request.profile ?? pending);
  const sources = keptSources(pending.sources, request.sourceUris);
  if (!hasQualitativeContent(content)) return { status: 400 as const, body: { success: false, message: "Le profil est vide." } };
  if (sources.length === 0) return { status: 400 as const, body: { success: false, message: "Au moins une source doit être conservée." } };

  try {
    const published = await withStockLock(stock.symbol, async () => {
      const record = await getStockFundamentals(stock.symbol);
      const profile: QualitativeProfile = { status: "validated", ...content, sources, generatedAt: pending.generatedAt, validatedAt: now };
      const audit = qualitativeAudit(stock.symbol, record.qualitative ?? null, profile, now);
      if (!(await saveStockFundamentals(stock.symbol, { qualitative: profile }, audit))) return null;
      return profile;
    });
    if (!published) return UNKNOWN_STOCK_RESPONSE;
    await deletePendingQualitative(stock.symbol);
    return { status: 200 as const, body: { success: true, message: "Profil validé et publié.", published } };
  } catch (error) {
    if (error instanceof StateLockBusyError) return STATE_BUSY_RESPONSE;
    throw error;
  }
}

/**
 * Snapshot of one stock for the future opportunity score (plan phase 8): ratios, trends,
 * completeness, valuation gap and data quality. Not exposed by any route and never displayed.
 */
export async function fundamentalSnapshot(symbol: string): Promise<FundamentalSnapshot | null> {
  const result = await stockFundamentals(symbol);
  if (result.status !== 200) return null;
  return buildFundamentalSnapshot(result.body as FundamentalsResponse, new Date().toISOString());
}

/** Snapshots of every stock of the composition, with their ratios ranked within each grid. */
export async function fundamentalSnapshots(): Promise<FundamentalSnapshot[]> {
  const { stocks } = await getState();
  const asOf = new Date().toISOString();
  const snapshots: FundamentalSnapshot[] = [];
  for (const stock of stocks) {
    const result = await stockFundamentals(stock.symbol);
    if (result.status === 200) snapshots.push(buildFundamentalSnapshot(result.body as FundamentalsResponse, asOf));
  }
  const normalized = normalizeSnapshots(snapshots);
  return snapshots.map((s) => ({ ...s, normalized: normalized.get(s.symbol) ?? {} }));
}
