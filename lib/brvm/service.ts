import { processStockDividends } from "./process.js";
import {
  fetchBRVMSectors,
  mergeScrapedQuotes,
  scrapeSikaQuotes,
  scrapeStockDividends,
} from "./scrape.js";
import {
  getDescription,
  getDivCursor,
  getSectorMap,
  getState,
  isSyncing,
  saveDescription,
  saveSectorMap,
  saveState,
  setDivCursor,
  StateLockBusyError,
  withStateLock,
} from "./store.js";
import { generateCompanyDescription, analyzeBulletinWithGemini } from "./gemini.js";
import {
  checkCompositionUpdate,
  confirmCompositionUpdate,
} from "./composition-watch.js";
import { scrapeOfficialBulletins, validateBulletinUrlForDateCode } from "./bulletins.js";
import { getBulletinAnalysis, saveBulletinAnalysis } from "./store.js";
import { checkRateLimit } from "./http.js";
import { BusinessError, internalError } from "./errors.js";
import type { StockData } from "./types.js";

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
  };
}

/** Activates a pending composition candidate after an explicit human confirmation. */
export async function confirmComposition(id: string) {
  const result = await confirmCompositionUpdate(id);
  return result;
}

/**
 * Source of a stock after a dividend sync: a stock stays "pending" until a quotation
 * has been scraped for it, since dividends alone do not give it a price.
 */
function sourceAfterDividendSync(stock: StockData): StockData["source"] {
  return stock.source === "pending" ? "pending" : "scraped";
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
    const scraped = await scrapeSikaQuotes();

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

    await saveState({ ...state, stocks, lastSync });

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
        stocks,
        lastSync,
        isSyncing: false,
        brvm30Url: brvm30Url(),
        compositionVersion: state.compositionVersion,
        compositionUpdate: compositionUpdate ?? null,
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
  try {
    // Scraping happens outside the lock: only the write below is serialized.
    dividends = await scrapeStockDividends(stock.symbol, stock.country);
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
    return await withStateLock("dividends", async () => {
      const state = await getState();
      const stockIndex = state.stocks.findIndex((s) => s.symbol.toUpperCase() === target);
      if (stockIndex === -1) {
        return {
          status: 404 as const,
          body: { success: false, message: "Action non trouvée." },
        };
      }
      const sectorMap = await getSectorMap();
      const updatedStock = processStockDividends(
        { ...state.stocks[stockIndex], dividends, source: sourceAfterDividendSync(state.stocks[stockIndex]) },
        sectorMap,
        new Date().toISOString()
      );
      const stocks = [...state.stocks];
      stocks[stockIndex] = updatedStock;
      await saveState({ ...state, stocks });
      return {
        status: 200 as const,
        body: {
          success: true,
          message: `Historique des dividendes de ${stock.symbol} mis à jour avec succès !`,
          stock: updatedStock,
        },
      };
    });
  } catch (error) {
    if (error instanceof StateLockBusyError) return STATE_BUSY_RESPONSE;
    throw error;
  }
}

/** Refreshes a cursor-based batch of stock dividend histories. */
export async function syncDividendsBatch(batchSize = 2) {
  const initial = await getState();
  if (initial.stocks.length === 0) {
    return { success: true, updated: [] as string[], cursor: 0 };
  }
  const start = (await getDivCursor()) % initial.stocks.length;
  const nextCursor = (start + batchSize) % initial.stocks.length;

  // Scrape outside the lock, then apply the results on a fresh read.
  const scraped = new Map<string, Awaited<ReturnType<typeof scrapeStockDividends>>>();
  for (let i = 0; i < batchSize; i++) {
    const stock = initial.stocks[(start + i) % initial.stocks.length];
    try {
      scraped.set(stock.symbol, await scrapeStockDividends(stock.symbol, stock.country));
    } catch (error) {
      console.error(`Dividend batch sync failed for ${stock.symbol}:`, error);
    }
  }

  return withStateLock("dividends", async () => {
    const state = await getState();
    const sectorMap = await getSectorMap();
    const updatedAt = new Date().toISOString();
    const updated: string[] = [];
    const stocks = state.stocks.map((stock) => {
      const dividends = scraped.get(stock.symbol);
      if (!dividends) return stock;
      updated.push(stock.symbol);
      return processStockDividends(
        { ...stock, dividends, source: sourceAfterDividendSync(stock) },
        sectorMap,
        updatedAt
      );
    });
    await saveState({ ...state, stocks });
    await setDivCursor(nextCursor);
    return { success: true, updated, cursor: nextCursor };
  });
}

/** Returns a cached, AI-generated, or fallback company description. Checks rate limit ONLY on cache miss. */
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
        description: cached,
        source: "cache",
      },
    };
  }

  // Rate limit checked only on cache miss before calling Gemini AI
  if (callerIp) {
    const allowed = await checkRateLimit("desc", callerIp);
    if (!allowed) {
      return {
        status: 429 as const,
        body: { success: false, message: "Trop de requêtes. Veuillez patienter une minute." },
      };
    }
  }

  let finalDescription = "";
  let source = "fallback";
  try {
    const generated = await generateCompanyDescription(stock.name, targetSymbol, targetCountry);
    if (generated) {
      finalDescription = generated;
      source = "ai-generation";
    }
  } catch (error) {
    console.error(`Gemini description generation failed for ${targetSymbol}:`, error);
  }

  if (!finalDescription) {
    finalDescription = `Aucune description détaillée n'est actuellement disponible en ligne pour l'entreprise ${stock.name} (${targetSymbol}). Il s'agit d'une entreprise majeure cotée à la BRVM représentant le secteur ${stock.sector}.`;
  } else {
    await saveDescription(cacheKey, finalDescription);
  }
  return {
    status: 200 as const,
    body: {
      success: true,
      description: finalDescription,
      source,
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

  // Rate limit checked only on cache miss before calling Gemini AI
  if (callerIp) {
    const allowed = await checkRateLimit("boc", callerIp);
    if (!allowed) {
      return {
        status: 429 as const,
        body: { success: false, message: "Trop de requêtes. Veuillez patienter une minute." },
      };
    }
  }

  const result = await analyzeBulletinWithGemini(dateCode, url);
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
