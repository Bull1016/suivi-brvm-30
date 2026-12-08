// @vitest-environment node
import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  frenchDateToIso,
  parseCompanyPage,
  parseEventsPage,
  parseFrenchNumber,
  parseHistoryPage,
  parseQuoteProfile,
  scrapeStockFundamentals,
  type ScrapedFundamentals,
  type SikaCompanyPage,
} from "../lib/brvm/scrape";
import {
  buildFundamentalsImport,
  check52WeekRange,
  checkCompanyYears,
  classifyDividendEvents,
  mergeSikaFinancials,
} from "../lib/brvm/fundamentals/import";
import type { CorporateAction, DividendHistory, FinancialPeriod, FundamentalsResponse } from "../lib/brvm/types";

/** Reads a reduced HTML capture stored in tests/fixtures. */
function fixture(name: string): string {
  return fs.readFileSync(path.join(__dirname, "fixtures", name), "utf-8");
}

/** Company page of a fixture stock, parsed. */
function company(symbol: string): SikaCompanyPage {
  const parsed = parseCompanyPage(fixture(`sika-societe-${symbol}.html`));
  if (!parsed) throw new Error(`fixture ${symbol} not parsed`);
  return parsed;
}

/** Replaces global fetch with a router that serves fixtures by URL. */
function stubFetch(routes: Record<string, string>): string[] {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL) => {
      const url = String(input);
      calls.push(url);
      const body = routes[url];
      return body === undefined
        ? new Response("not found", { status: 404 })
        : new Response(body, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
    })
  );
  return calls;
}

const SIKA = "https://www.sikafinance.com/marches";
const SNTS_SPLIT: CorporateAction = { symbol: "SNTS", date: "2026-10-26", factor: 10, label: "Fractionnement 10 pour 1" };
/** BOAB 1-for-1 bonus issue of 2024; the exact date is still to be read on the BRVM avis (phase 0, §10.4). */
const BOAB_BONUS: CorporateAction = { symbol: "BOAB", date: "2024-11-01", factor: 2, label: "Attribution gratuite 1 pour 1" };

/** Quote page dividends (net, current share base), as stored by the dividend sync. */
function quoteDividends(amounts: Record<number, number>): DividendHistory[] {
  return Object.entries(amounts).map(([year, amount]) => ({ year: Number(year), amount, paid: amount > 0 }));
}

const NO_PAGES: ScrapedFundamentals = { company: null, quote: null, history: null, events: null, errors: [] };

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Sika fundamental parsers on real captures (tests/fixtures)", () => {
  it("reads French numbers and dates", () => {
    expect(parseFrenchNumber("1 334 874")).toBe(1334874);
    expect(parseFrenchNumber(" 22,47%")).toBe(22.47);
    expect(parseFrenchNumber("-2,73%")).toBe(-2.73);
    expect(parseFrenchNumber("")).toBeNull();
    expect(frenchDateToIso("du 22/05/2026 au 26/05/2026")).toBe("2026-05-22");
  });

  it("reads the SNTS company page (telecoms)", () => {
    const snts = company("SNTS");
    expect(snts.sharesOutstanding).toBe(1_000_000_000);
    expect(snts.floatPct).toBe(22.47);
    expect(snts.shareholders[0]).toEqual({ name: "FRANCE TELECOM", pct: 42.3 });
    expect(snts.executives).toContain("Directeur Général : Brelotte BA");
    expect(snts.years.map((y) => y.year)).toEqual([2021, 2022, 2023, 2024, 2025]);
    expect(snts.years.at(-1)).toEqual({ year: 2025, revenue: 1_923_122, netIncome: 413_588, eps: 413.59, dps: 174 });
  });

  it("reads the BOAB (bank, revenue = PNB) and SPHC (consumer staples) company pages", () => {
    expect(company("BOAB").years.at(-1)).toEqual({ year: 2025, revenue: 51_274, netIncome: 20_107, eps: 495.73, dps: 585 });
    expect(company("BOAB").sharesOutstanding).toBe(40_561_048);
    expect(company("SPHC").years.at(-1)?.dps).toBe(430.32);
    expect(company("SPHC").shareholders.map((s) => s.pct)).toEqual([68, 18, 14]);
  });

  it("finds the key figure rows by label, whatever their order", () => {
    const html = fixture("sika-societe-SNTS.html");
    const $rows = html.match(/<tr class="alri">[\s\S]*?<\/tr>/g) ?? [];
    const reordered = html.replace($rows.slice(1).join("\n"), [...$rows.slice(1)].reverse().join("\n"));
    expect(reordered).not.toBe(html);
    expect(parseCompanyPage(reordered)?.years.at(-1)).toEqual(company("SNTS").years.at(-1));
  });

  it("reads the 1-year range and beta of the quote page", () => {
    expect(parseQuoteProfile(fixture("sika-cotation.html"))).toEqual({ high52w: 4710, low52w: 2440, beta1y: 1.38 });
    expect(parseQuoteProfile("<html><body><p>rien</p></body></html>")).toBeNull();
  });

  it("averages the volume over the sessions of the history page", () => {
    expect(parseHistoryPage(fixture("sika-historiques-SNTS.html"))).toEqual({ avgVolume: 176_947, sessions: 20 });
    expect(parseHistoryPage(fixture("sika-historiques-BOAB.html"))).toEqual({ avgVolume: 3091, sessions: 20 });
    expect(parseHistoryPage(fixture("sika-events-SNTS.html"))).toBeNull();
  });

  it("keeps only the dividend detachments of the events page, with ex-date and payment date", () => {
    const events = parseEventsPage(fixture("sika-events-SNTS.html"));
    expect(events).toHaveLength(5);
    expect(events?.[0]).toEqual({ exDate: "2026-05-22", paymentDate: "2026-05-26", amount: 1740 });
    expect(parseEventsPage(fixture("sika-events-SPHC.html"))?.[1]).toEqual({
      exDate: "2025-07-15",
      paymentDate: "2025-07-17",
      amount: 323.84,
    });
    expect(parseEventsPage(fixture("sika-historiques-SNTS.html"))).toBeNull();
  });

  it("returns null when a detachment row cannot be read, [] when the table lists none", () => {
    const page = (rows: string) =>
      `<table id="tblev"><tr><th>Date</th><th>Evénement</th><th>Commentaires</th></tr>${rows}</table>`;
    const unreadable = "<tr><td>Du 22/05/2026 au 26/05/2026</td><td>Détachement du dividende</td><td>Montant : -</td></tr>";
    const other = "<tr><td>29/10/2026</td><td>Résultat 3ème trimestre</td><td></td></tr>";
    expect(parseEventsPage(page(unreadable + other))).toBeNull();
    expect(parseEventsPage(page(other))).toEqual([]);
  });
});

describe("Block checks", () => {
  it("accepts the three captured company pages", () => {
    for (const symbol of ["SNTS", "BOAB", "SPHC"]) expect(checkCompanyYears(company(symbol))).toBeNull();
  });

  it("rejects an EPS that does not match net income / shares, and missing years", () => {
    const snts = company("SNTS");
    // EPS on the pre-split base (10 times too high) must be caught.
    const stale = { ...snts, years: snts.years.map((y) => (y.year === 2025 ? { ...y, eps: 4135.9 } : y)) };
    expect(checkCompanyYears(stale)).toMatch(/BNPA 2025/);
    const gap = { ...snts, years: snts.years.filter((y) => y.year !== 2023) };
    expect(checkCompanyYears(gap)).toMatch(/non consécutives/);
  });

  it("checks low ≤ price ≤ high on the 1-year range", () => {
    expect(check52WeekRange(4710, 2440, 4100)).toBeNull();
    expect(check52WeekRange(4710, 2440, null)).toBeNull();
    expect(check52WeekRange(4710, 2440, 42_500)).toMatch(/hors de la fourchette/);
    expect(check52WeekRange(2440, 4710, null)).toMatch(/supérieur/);
  });
});

describe("Merge with manual entries (D11)", () => {
  const NOW = "2026-12-03T02:00:00.000Z";

  it("creates the annual periods from Sika, perimeter unknown", () => {
    const periods = mergeSikaFinancials([], company("SNTS").years, "SNTS", [], NOW);
    expect(periods).toHaveLength(5);
    expect(periods[4]).toMatchObject({ year: 2025, period: "FY", scope: "unknown", perShare: { eps: 413.59, dps: 174 } });
    expect(periods[4].income.revenue).toBe(1_923_122);
    expect(periods[4].fieldSources["income.revenue"]).toBe("sika");
  });

  it("never overwrites a manual value, and keeps a gap above 1 % for /admin", () => {
    const [base] = mergeSikaFinancials([], company("BOAB").years.slice(-1), "BOAB", [], NOW);
    const manual: FinancialPeriod = {
      ...base,
      scope: "standalone",
      income: { ...base.income, revenue: 52_000, netIncome: 20_110 },
      fieldSources: { ...base.fieldSources, "income.revenue": "manual", "income.netIncome": "manual" },
    };
    const [merged] = mergeSikaFinancials([manual], company("BOAB").years.slice(-1), "BOAB", [], NOW);
    expect(merged.scope).toBe("standalone");
    expect(merged.income.revenue).toBe(52_000);
    expect(merged.income.netIncome).toBe(20_110);
    expect(merged.discrepancies).toEqual({ "income.revenue": { sika: 51_274, manual: 52_000, detectedAt: NOW } });
  });

  it("compares a manual per-share amount on the current share base", () => {
    const years = company("SNTS").years.filter((y) => y.year === 2024);
    const [base] = mergeSikaFinancials([], years, "SNTS", [], NOW);
    const manual: FinancialPeriod = {
      ...base,
      perShare: { eps: 3937, dps: 1655 },
      fieldSources: { ...base.fieldSources, "perShare.eps": "manual", "perShare.dps": "manual" },
    };
    const [withSplit] = mergeSikaFinancials([manual], years, "SNTS", [SNTS_SPLIT], NOW);
    expect(withSplit.perShare).toEqual({ eps: 3937, dps: 1655 });
    expect(withSplit.discrepancies).toBeUndefined();
    const [withoutSplit] = mergeSikaFinancials([manual], years, "SNTS", [], NOW);
    expect(Object.keys(withoutSplit.discrepancies ?? {})).toEqual(["perShare.eps", "perShare.dps"]);
  });
});

describe("Tax basis of the dividend events (D20)", () => {
  it("detects the SPHC 2026 gross amount (489) and the net ones", () => {
    const events = parseEventsPage(fixture("sika-events-SPHC.html")) ?? [];
    const classified = classifyDividendEvents(
      events,
      quoteDividends({ 2025: 430.32, 2024: 324, 2023: 65, 2022: 294.3, 2021: 365.4 }),
      "SPHC",
      "ci",
      []
    );
    expect(classified.map((e) => [e.exDate.slice(0, 4), e.basis, e.basisUnverified ?? false])).toEqual([
      ["2026", "gross", false],
      ["2025", "net", false],
      ["2024", "net", false],
      ["2022", "net", false],
    ]);
  });

  it("flags SNTS events until the split is recorded, then reads them as net", () => {
    const events = parseEventsPage(fixture("sika-events-SNTS.html")) ?? [];
    const dividends = quoteDividends({ 2025: 174, 2024: 165.5, 2023: 157.5, 2022: 150, 2021: 140 });
    expect(classifyDividendEvents(events, dividends, "SNTS", "sn", []).every((e) => e.basisUnverified)).toBe(true);
    const withSplit = classifyDividendEvents(events, dividends, "SNTS", "sn", [SNTS_SPLIT]);
    expect(withSplit.every((e) => e.basis === "net" && !e.basisUnverified)).toBe(true);
  });

  it("flags the BOAB events the bonus issue does not explain (phase 0, §10.4)", () => {
    const events = parseEventsPage(fixture("sika-events-BOAB.html")) ?? [];
    const dividends = quoteDividends({ 2025: 585, 2024: 468, 2023: 353, 2022: 273, 2021: 218 });
    const classified = classifyDividendEvents(events, dividends, "BOAB", "bj", [BOAB_BONUS]);
    expect(classified.map((e) => e.basisUnverified ?? false)).toEqual([false, false, false, true, true]);
  });
});

describe("Import of one stock", () => {
  const stock = { symbol: "SNTS", country: "sn", currentPrice: 4100 };

  it("rejects a block on its own and keeps the stored values", () => {
    const snts = company("SNTS");
    const stale = { ...snts, years: snts.years.map((y) => (y.year === 2025 ? { ...y, eps: 4135.9 } : y)) };
    const previous = {
      market: {
        sharesOutstanding: 100_000_000,
        floatPct: 22,
        shareholders: [],
        executives: null,
        high52w: 47_100,
        low52w: 24_400,
        avgVolume: null,
        avgVolumeSessions: 0,
        beta1y: null,
        fetchedAt: "2026-11-01T00:00:00.000Z",
      },
    };
    const { update, rejected } = buildFundamentalsImport(
      previous,
      { ...NO_PAGES, company: stale, quote: { high52w: 4710, low52w: 2440, beta1y: 1.38 } },
      { ...stock, currentPrice: 42_500 },
      [],
      [],
      "2026-12-03T02:00:00.000Z"
    );
    expect(rejected).toHaveLength(2);
    expect(update.financials).toBeUndefined();
    expect(update.market).toMatchObject({ sharesOutstanding: 100_000_000, high52w: 47_100, low52w: 24_400, beta1y: 1.38 });
  });

  it("downloads the three pages in sequence and isolates a failed one", async () => {
    const calls = stubFetch({
      [`${SIKA}/societe/SNTS.sn`]: fixture("sika-societe-SNTS.html"),
      [`${SIKA}/events/SNTS.sn`]: fixture("sika-events-SNTS.html"),
    });
    const scraped = await scrapeStockFundamentals("SNTS", "sn", { quoteHtml: fixture("sika-cotation.html") });
    expect(calls).toEqual([`${SIKA}/societe/SNTS.sn`, `${SIKA}/historiques/SNTS.sn`, `${SIKA}/events/SNTS.sn`]);
    expect(scraped.company?.sharesOutstanding).toBe(1_000_000_000);
    expect(scraped.quote?.high52w).toBe(4710);
    expect(scraped.history).toBeNull();
    expect(scraped.events).toHaveLength(5);
    expect(scraped.errors).toEqual(["historiques: HTTP 404"]);
  });

  it("skips the pages that cannot finish before the deadline", async () => {
    const calls = stubFetch({});
    const scraped = await scrapeStockFundamentals("SNTS", "sn", { deadline: Date.now() + 1000 });
    expect(calls).toEqual([]);
    expect(scraped.errors).toContain("events: budget de temps atteint");
  });

  it("the Reload button imports the pages, served by GET /api/brvm30/fundamentals/:symbol", async () => {
    for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) {
      vi.stubEnv(name, "");
    }
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-03T10:00:00.000Z"));
    vi.resetModules();
    const store = await import("../lib/brvm/store");
    const service = await import("../lib/brvm/service");
    const state = await store.getState();
    await store.withStateLock("quotations", async () => {
      await store.saveState({
        ...state,
        stocks: state.stocks.map((s) => (s.symbol === "SNTS" ? { ...s, currentPrice: 4100 } : s)),
      });
      await store.saveCorporateActions([SNTS_SPLIT]);
    });
    stubFetch({
      [`${SIKA}/cotation_SNTS.sn`]: fixture("sika-cotation.html"),
      [`${SIKA}/societe/SNTS.sn`]: fixture("sika-societe-SNTS.html"),
      [`${SIKA}/historiques/SNTS.sn`]: fixture("sika-historiques-SNTS.html"),
      [`${SIKA}/events/SNTS.sn`]: fixture("sika-events-SNTS.html"),
    });

    const reload = await service.syncDividendsForSymbol("SNTS");
    expect(reload.status).toBe(200);

    const body = (await service.stockFundamentals("SNTS")).body as FundamentalsResponse;
    vi.useRealTimers();
    expect(body.status).toBe("available");
    expect(body.marketCap).toBe(4_100_000);
    expect(body.market).toMatchObject({ high52w: 4710, low52w: 2440, beta1y: 1.38, avgVolume: 176_947, avgVolumeSessions: 20 });
    expect(body.financials.map((p) => p.year)).toEqual([2025, 2024, 2023, 2022, 2021]);
    expect(body.financials[0].perShare).toEqual({ eps: 413.59, dps: 174 });
    expect(body.dividendEvents[0]).toMatchObject({ exDate: "2026-05-22", amount: 1740, basis: "net", netAdjustedAmount: 174 });
    expect(body.dividendEvents.some((e) => e.basisUnverified)).toBe(false);
    // Ratios are served with the data (plan phase 4).
    expect(body.analysis.latestYear).toBe(2025);
    expect(body.analysis.latest.find((r) => r.id === "per")?.value).toBe(9.91);
    expect(body.analysis.completeness.items).toHaveLength(15);
  });
});
