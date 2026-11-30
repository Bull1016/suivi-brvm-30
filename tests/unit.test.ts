import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { normalizeCountryCode, processStockDividends } from "../lib/brvm/process";
import { parseDividendsFromHtml, mergeScrapedQuotes } from "../lib/brvm/scrape";
import { validateBulletinUrlForDateCode } from "../lib/brvm/bulletins";
import { DEFAULT_BRVM_30_STOCKS, DEFAULT_SYMBOL_SECTOR_MAP, BRVM_30_COMPOSITION } from "../lib/brvm/constants";
import { buildSeedState, reconcileState } from "../lib/brvm/store";
import { checkRateLimit } from "../lib/brvm/http";
import stocksCache from "../data/stocks_cache.json";

describe("BRVM Unit Tests", () => {
  it("Conformity to official BRVM 30 composition (Avis n°289-2026)", () => {
    expect(BRVM_30_COMPOSITION.avis).toBe("289-2026");
    expect(BRVM_30_COMPOSITION.stocks.length).toBe(30);

    const compositionSymbols = BRVM_30_COMPOSITION.stocks.map((s) => s.symbol).sort();
    const seedSymbols = DEFAULT_BRVM_30_STOCKS.map((s) => s.symbol).sort();
    const cacheSymbols = stocksCache.stocks.map((s) => s.symbol).sort();

    expect(seedSymbols).toEqual(compositionSymbols);
    expect(cacheSymbols).toEqual(compositionSymbols);

    // Verify all 30 composition symbols have defined sectors
    for (const sym of compositionSymbols) {
      expect(DEFAULT_SYMBOL_SECTOR_MAP[sym]).toBeDefined();
    }

    // The seed is derived from the composition: same name, country and sector.
    for (const entry of BRVM_30_COMPOSITION.stocks) {
      const seed = DEFAULT_BRVM_30_STOCKS.find((s) => s.symbol === entry.symbol);
      expect(seed).toMatchObject({ name: entry.name, country: entry.country, sector: entry.sector });
    }
  });

  it("never ships invented market data (audit A-04)", () => {
    // Repository seed: no price, no dividend, every stock pending.
    for (const seed of DEFAULT_BRVM_30_STOCKS) {
      expect(seed.source).toBe("pending");
      expect(seed.currentPrice).toBeNull();
      expect(seed.high).toBeNull();
      expect(seed.low).toBeNull();
      expect(seed.variation).toBeNull();
      expect(seed.dividends).toEqual([]);
    }

    // Seed cache file: a pending stock never carries a price or a dividend.
    for (const cached of stocksCache.stocks.filter((s) => s.source === "pending")) {
      expect(cached.currentPrice).toBeNull();
      expect(cached.dividends).toEqual([]);
    }

    // Without data/stocks_cache.json, nothing is served as a priced fallback.
    const seeded = buildSeedState(null);
    expect(seeded.stocks).toHaveLength(30);
    for (const stock of seeded.stocks) {
      expect(stock.source).toBe("pending");
      expect(stock.currentPrice).toBeNull();
      expect(stock.dividends).toEqual([]);
      expect(stock.streak).toBe(0);
      expect(stock.dividendStatus).toBe("aucun");
    }
  });

  it("reconcileState never fills a pending stock with seed dividends (audit A-04)", () => {
    const pendingBicb = {
      name: "BICI Bénin",
      symbol: "BICB",
      country: "bj",
      sector: "Services Financiers",
      currentPrice: null as unknown as number,
      high: null as unknown as number,
      low: null as unknown as number,
      variation: null as unknown as number,
      dividends: [],
      streak: 0,
      latestDividend: 0,
      lastUpdated: "",
      source: "pending" as const,
    };
    // An outdated composition version forces the reconciliation path.
    const reconciled = reconcileState({ stocks: [pendingBicb], lastSync: "", compositionVersion: "191-2026" });
    const bicb = reconciled.stocks.find((s) => s.symbol === "BICB");

    expect(bicb?.source).toBe("pending");
    expect(bicb?.currentPrice).toBeNull();
    expect(bicb?.dividends).toEqual([]);
    expect(bicb?.streak).toBe(0);
    expect(bicb?.dividendStatus).toBe("aucun");
  });

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("processStockDividends handles all status categories: a_jour, en_attente, interrompu, aucun", () => {
    vi.setSystemTime(new Date("2025-05-15T00:00:00.000Z"));
    const currentYear = new Date().getFullYear();
    const lastYear = currentYear - 1; // e.g. 2024

    // Case 1: a_jour
    const stockAJour = processStockDividends({
      name: "Stock A",
      symbol: "STKA",
      country: "ci",
      currentPrice: 1000,
      high: 1050,
      low: 950,
      variation: 1.0,
      dividends: [
        { year: lastYear, amount: 100, paid: true },
        { year: lastYear - 1, amount: 90, paid: true },
        { year: lastYear - 2, amount: 80, paid: true },
        { year: lastYear - 3, amount: 70, paid: true },
        { year: lastYear - 4, amount: 60, paid: true },
      ],
    });
    expect(stockAJour.dividendStatus).toBe("a_jour");
    expect(stockAJour.streak).toBe(5);
    expect(stockAJour.latestDividend).toBe(100);

    // Case 2: en_attente (lastYear dividend missing/unpaid, but previous years paid)
    const stockEnAttente = processStockDividends({
      name: "Stock B",
      symbol: "STKB",
      country: "ci",
      currentPrice: 1000,
      high: 1050,
      low: 950,
      variation: 0,
      dividends: [
        { year: lastYear, amount: 0, paid: false },
        { year: lastYear - 1, amount: 90, paid: true },
        { year: lastYear - 2, amount: 80, paid: true },
        { year: lastYear - 3, amount: 70, paid: true },
      ],
    });
    expect(stockEnAttente.dividendStatus).toBe("en_attente");
    expect(stockEnAttente.streak).toBe(3);
    expect(stockEnAttente.latestDividend).toBe(90);

    // Case 3: interrompu (past paid dividends, broken streak)
    const stockInterrompu = processStockDividends({
      name: "Stock C",
      symbol: "STKC",
      country: "ci",
      currentPrice: 1000,
      high: 1050,
      low: 950,
      variation: 0,
      dividends: [
        { year: lastYear, amount: 0, paid: false },
        { year: lastYear - 1, amount: 0, paid: false },
        { year: lastYear - 2, amount: 80, paid: true },
      ],
    });
    expect(stockInterrompu.dividendStatus).toBe("interrompu");
    expect(stockInterrompu.streak).toBe(0);

    // Case 4: aucun
    const stockAucun = processStockDividends({
      name: "Stock D",
      symbol: "STKD",
      country: "ci",
      currentPrice: 1000,
      high: 1050,
      low: 950,
      variation: 0,
      dividends: [],
    });
    expect(stockAucun.dividendStatus).toBe("aucun");
    expect(stockAucun.streak).toBe(0);
  });

  it("processStockDividends expires en_attente after the following year cutoff and falls back to Non classé", () => {
    vi.setSystemTime(new Date("2026-07-01T00:00:00.000Z"));

    const expired = processStockDividends({
      name: "Stock E",
      symbol: "STKE",
      country: "ci",
      currentPrice: 1000,
      high: 1050,
      low: 950,
      variation: 0,
      dividends: [
        { year: 2025, amount: 0, paid: false },
        { year: 2024, amount: 90, paid: true },
        { year: 2023, amount: 80, paid: true },
        { year: 2022, amount: 70, paid: true },
      ],
    });

    expect(expired.dividendStatus).toBe("interrompu");
    expect(expired.sector).toBe("Non classé");

    const unknownSector = processStockDividends({
      name: "Stock F",
      symbol: "STKF",
      country: "ci",
      currentPrice: 1000,
      high: 1050,
      low: 950,
      variation: 0,
      dividends: [],
      sector: undefined,
    });
    expect(unknownSector.sector).toBe("Non classé");
  });

  it("processStockDividends prioritizes scraped sectorMap over hardcoded stock.sector", () => {
    const stockWithHardcodedSector = processStockDividends(
      {
        name: "Test Stock",
        symbol: "TEST",
        country: "ci",
        currentPrice: 1000,
        high: 1050,
        low: 950,
        variation: 0,
        sector: "Hardcoded Sector",
        dividends: [],
      },
      { TEST: "Scraped Official Sector" }
    );
    expect(stockWithHardcodedSector.sector).toBe("Scraped Official Sector");
  });


  it.each([
    ["2026-06-30T00:00:00.000Z", "en_attente", 1],
    ["2026-06-30T23:59:59.999Z", "en_attente", 1],
    ["2026-07-01T00:00:00.000Z", "interrompu", 0],
    ["2026-07-01T00:00:00.001Z", "interrompu", 0],
  ])("uses the July 1 UTC cutoff at %s", (time, status, streak) => {
    vi.setSystemTime(new Date(time));
    const stock = processStockDividends({
      name: "Pending dividend",
      symbol: "TEST",
      country: "ci",
      currentPrice: 1000,
      high: 1000,
      low: 1000,
      variation: 0,
      dividends: [{ year: 2024, amount: 90, paid: true }],
    });
    expect(stock.dividendStatus).toBe(status);
    expect(stock.streak).toBe(streak);
  });

  it("reconcileState converts legacy Redis state and symbols seamlessly", () => {
    const legacyState = {
      stocks: [
        {
          name: "Coris Bank",
          symbol: "CBIB", // Legacy symbol without F
          country: "bf",
          currentPrice: 9500,
          high: 9600,
          low: 9400,
          variation: 1.0,
          dividends: [{ year: 2024, amount: 800, paid: true }],
          streak: 1,
          latestDividend: 800,
          lastUpdated: "2025-01-01T00:00:00.000Z",
          source: "scraped" as const,
          sector: "Services Financiers",
        },
        {
          name: "Non BRVM 30 Stock",
          symbol: "ABJC", // Symbol no longer in BRVM 30
          country: "ci",
          currentPrice: 500,
          high: 500,
          low: 500,
          variation: 0,
          dividends: [],
          streak: 0,
          latestDividend: 0,
          lastUpdated: "2025-01-01T00:00:00.000Z",
          source: "scraped" as const,
          sector: "Industriels",
        },
      ],
      lastSync: "2025-01-01T00:00:00.000Z",
    };

    const reconciled = reconcileState(legacyState);
    expect(reconciled.compositionVersion).toBe("289-2026");
    expect(reconciled.stocks.length).toBe(30);

    // CBIB converted to CBIBF and preserved existing price
    const cbibf = reconciled.stocks.find((s) => s.symbol === "CBIBF");
    expect(cbibf).toBeDefined();
    expect(cbibf?.currentPrice).toBe(9500);

    // ABJC removed from state
    const abjc = reconciled.stocks.find((s) => s.symbol === "ABJC");
    expect(abjc).toBeUndefined();
  });

  it("keeps a confirmed composition and its control metadata through reconciliation", () => {
    const pending = {
      id: "2026-10-01-www-brvm-org-avis-193-2026-pdf",
      url: "https://www.brvm.org/sites/default/files/avis-193-2026.pdf",
      avis: "193-2026",
      date: "2027-01-04",
      archivedPdfUrl: "https://www.brvm.org/sites/default/files/avis-193-2026.pdf",
      stocks: [{ symbol: "NEWC", name: "Nouvelle Cote", country: "bf", sector: "Industriels" }],
    };

    const reconciled = reconcileState({
      stocks: [],
      lastSync: "2026-10-01T00:00:00.000Z",
      compositionVersion: "192-2026",
      lastAnalyzedAvisUrl: "https://www.brvm.org/sites/default/files/avis-192-2026.pdf",
      lastCompositionCheckUrl: "https://www.brvm.org/sites/default/files/avis-193-2026.pdf",
      lastCompositionCheckAt: "2026-10-01T10:00:00.000Z",
      lastUnchangedAvisUrl: "https://www.brvm.org/sites/default/files/avis-191-2026.pdf",
      pendingComposition: pending,
    });

    // A composition confirmed from an official avis is authoritative: it is never reset
    // to the repository version, and its control metadata survives the rewrite.
    expect(reconciled.compositionVersion).toBe("192-2026");
    expect(reconciled.lastAnalyzedAvisUrl).toBe("https://www.brvm.org/sites/default/files/avis-192-2026.pdf");
    expect(reconciled.lastCompositionCheckUrl).toBe("https://www.brvm.org/sites/default/files/avis-193-2026.pdf");
    expect(reconciled.lastCompositionCheckAt).toBe("2026-10-01T10:00:00.000Z");
    expect(reconciled.lastUnchangedAvisUrl).toBe("https://www.brvm.org/sites/default/files/avis-191-2026.pdf");
    expect(reconciled.pendingComposition).toEqual(pending);
  });

  it("normalizes invalid country values to the globe fallback code", () => {
    expect(normalizeCountryCode("ci")).toBe("ci");
    expect(normalizeCountryCode("CIV")).toBe("xx");
    expect(normalizeCountryCode(null)).toBe("xx");
    expect(normalizeCountryCode(undefined)).toBe("xx");
  });

  it("parseDividendsFromHtml parses valid HTML tables correctly", () => {
    const sampleHtml = `
      <table>
        <thead><tr><th>Année</th><th>Montant</th><th>Rendement</th></tr></thead>
        <tbody>
          <tr><td>2024</td><td>150,00</td><td>5%</td></tr>
          <tr><td>2023</td><td>120,00</td><td>4%</td></tr>
        </tbody>
      </table>
    `;

    const dividends = parseDividendsFromHtml(sampleHtml);
    expect(dividends.length).toBe(2);
    expect(dividends[0]).toEqual({ year: 2024, amount: 150, paid: true });
    expect(dividends[1]).toEqual({ year: 2023, amount: 120, paid: true });
  });

  it("validateBulletinUrlForDateCode validates official bulletin URLs", () => {
    const dateCode = "20260728";
    const validUrl = "https://www.brvm.org/sites/default/files/bulletins/boc_20260728.pdf";
    const invalidUrl = "https://www.fake-site.com/boc_20260728.pdf";

    expect(validateBulletinUrlForDateCode(validUrl, dateCode)).toBe(true);
    expect(validateBulletinUrlForDateCode(invalidUrl, dateCode)).toBe(false);
  });

  it("checkRateLimit isolates keys and enforces thresholds", async () => {
    const testKey1 = "test-rate-key-1";
    const testKey2 = "test-rate-key-2";

    // Key 1: 10 calls allowed
    for (let i = 0; i < 10; i++) {
      expect(await checkRateLimit(testKey1, 10)).toBe(true);
    }
    // 11th call denied
    expect(await checkRateLimit(testKey1, 10)).toBe(false);

    // Key 2 is independent and still allowed
    expect(await checkRateLimit(testKey2, 10)).toBe(true);
  });

  it("mergeScrapedQuotes updates matching stock quotes accurately", () => {
    const seed = DEFAULT_BRVM_30_STOCKS.map((s) =>
      processStockDividends(s as unknown as Parameters<typeof processStockDividends>[0])
    );
    const scraped = [
      {
        symbol: "SNTS",
        name: "Sonatel Sénégal",
        country: "sn",
        currentPrice: 32000,
        high: 32500,
        low: 31800,
        variation: 2.5,
      },
    ];

    const merged = mergeScrapedQuotes(seed, scraped, DEFAULT_SYMBOL_SECTOR_MAP);
    const snts = merged.find((s) => s.symbol === "SNTS");

    expect(snts?.currentPrice).toBe(32000);
    expect(snts?.source).toBe("scraped");
  });

  it("lastUpdated only changes when scraped data is applied (audit M-01)", () => {
    vi.setSystemTime(new Date("2026-11-30T12:00:00.000Z"));
    const base = {
      name: "Sonatel Sénégal",
      symbol: "SNTS",
      country: "sn",
      sector: "Télécommunications",
      currentPrice: 3500,
      high: 3500,
      low: 3500,
      variation: 0,
      dividends: [],
      streak: 0,
      latestDividend: 0,
      lastUpdated: "2026-09-28T10:00:00.000Z",
      source: "scraped" as const,
    };
    const other = { ...base, name: "Orange CI", symbol: "ORAC", country: "ci" };

    // Plain processing keeps the stored value.
    expect(processStockDividends(base).lastUpdated).toBe("2026-09-28T10:00:00.000Z");
    // A stock never synchronized stays without date.
    expect(buildSeedState(null).stocks.every((s) => s.lastUpdated === "")).toBe(true);

    // Only the matched stock receives the synchronization date.
    const syncedAt = "2026-11-30T11:59:00.000Z";
    const merged = mergeScrapedQuotes(
      [base, other],
      [{ symbol: "SNTS", country: "sn", currentPrice: 3600, high: 3600, low: 3575, variation: 0.7 }],
      DEFAULT_SYMBOL_SECTOR_MAP,
      syncedAt
    );
    expect(merged.find((s) => s.symbol === "SNTS")?.lastUpdated).toBe(syncedAt);
    expect(merged.find((s) => s.symbol === "ORAC")?.lastUpdated).toBe("2026-09-28T10:00:00.000Z");

    // Reconciliation keeps the stored value.
    const reconciled = reconcileState({ stocks: [base], lastSync: "", compositionVersion: "191-2026" });
    expect(reconciled.stocks.find((s) => s.symbol === "SNTS")?.lastUpdated).toBe("2026-09-28T10:00:00.000Z");
  });
});
