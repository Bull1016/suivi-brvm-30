// @vitest-environment node
import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchBRVMSectors, scrapeSikaQuotes, scrapeStockDividends } from "../lib/brvm/scrape";

/** Reads a reduced HTML capture stored in tests/fixtures. */
function fixture(name: string): string {
  return fs.readFileSync(path.join(__dirname, "fixtures", name), "utf-8");
}

/** Replaces global fetch with a router that serves fixtures by URL. */
function stubFetch(routes: Record<string, string>) {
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});

describe("Scrapers on real HTML captures (tests/fixtures)", () => {
  it("scrapeSikaQuotes reads the share table and ignores index rows", async () => {
    stubFetch({ "https://www.sikafinance.com/marches/aaz": fixture("sika-aaz.html") });

    const quotes = await scrapeSikaQuotes();

    expect(quotes.map((q) => `${q.symbol}.${q.country}`)).toEqual([
      "SDSC.ci",
      "BOAB.bj",
      "ETIT.tg",
      "SVOC.ci",
      "SNTS.sn",
      "SHEC.ci",
    ]);
    expect(quotes.find((q) => q.symbol === "SNTS")).toEqual({
      symbol: "SNTS",
      country: "sn",
      currentPrice: 3600,
      high: 3600,
      low: 3575,
      variation: 0.7,
    });
    expect(quotes.find((q) => q.symbol === "SDSC")).toMatchObject({
      currentPrice: 2725,
      high: 2740,
      low: 2725,
      variation: -1.09,
    });
  });

  it("scrapeSikaQuotes rejects a non-OK response", async () => {
    stubFetch({});
    await expect(scrapeSikaQuotes()).rejects.toThrow("HTTP status 404");
  });

  it("scrapeStockDividends maps the dividend table onto the five-year window", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T12:00:00.000Z"));
    stubFetch({ "https://www.sikafinance.com/marches/cotation_SNTS.sn": fixture("sika-cotation.html") });

    const dividends = await scrapeStockDividends("SNTS", "sn");

    expect(dividends).toEqual([
      { year: 2025, amount: 174, paid: true },
      { year: 2024, amount: 165.5, paid: true },
      { year: 2023, amount: 157.5, paid: true },
      { year: 2022, amount: 150, paid: true },
      { year: 2021, amount: 140, paid: true },
    ]);
  });

  it("scrapeStockDividends fails when the page has no dividend table", async () => {
    stubFetch({ "https://www.sikafinance.com/marches/cotation_SNTS.sn": "<html><body></body></html>" });
    await expect(scrapeStockDividends("SNTS", "sn")).rejects.toThrow("Aucun tableau de dividendes");
  });

  it("fetchBRVMSectors maps the symbols of a parsed sector page", async () => {
    const calls = stubFetch({ "https://www.brvm.org/fr/cours-actions/198": fixture("brvm-secteur.html") });

    const map = await fetchBRVMSectors();

    expect(calls).toHaveLength(7);
    expect(map.BBGC).toBe("Services Financiers");
    expect(map.BICB).toBe("Services Financiers");
    expect(map.BOAB).toBe("Services Financiers");
    // Symbols absent from the scraped pages keep their composition sector.
    expect(map.SNTS).toBe("Télécommunications");
  });

  it("fetchBRVMSectors throws when no sector page can be parsed", async () => {
    stubFetch({});
    await expect(fetchBRVMSectors()).rejects.toThrow("Aucune page de secteur");
  });

  it("scrapeOfficialBulletins extracts dated BOC links, newest first", async () => {
    stubFetch({ "https://www.brvm.org/fr/bulletins-officiels-de-la-cote": fixture("brvm-bulletins.html") });
    const { scrapeOfficialBulletins } = await import("../lib/brvm/bulletins");

    const bulletins = await scrapeOfficialBulletins();

    expect(bulletins).toEqual([
      {
        dateCode: "20261127",
        dateStr: "27/11/2026",
        url: "https://www.brvm.org/sites/default/files/boc_20261127_2.pdf",
      },
      {
        dateCode: "20261126",
        dateStr: "26/11/2026",
        url: "https://www.brvm.org/sites/default/files/boc_20261126_2.pdf",
      },
      {
        dateCode: "20261118",
        dateStr: "18/11/2026",
        url: "https://www.brvm.org/sites/default/files/boc_20261118.pdf",
      },
    ]);
  });

  it("scrapeOfficialBulletins throws when no source page answers", async () => {
    stubFetch({});
    const { scrapeOfficialBulletins } = await import("../lib/brvm/bulletins");
    await expect(scrapeOfficialBulletins()).rejects.toThrow("Aucune source de bulletin");
  });
});
