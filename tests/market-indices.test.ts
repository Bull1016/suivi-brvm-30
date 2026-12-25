// @vitest-environment node
import fs from "fs";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildMarketIndices, fetchMarketIndices, parseIndexHistory, quotationSessionDate } from "../lib/brvm/scrape";
import { processStockDividends } from "../lib/brvm/process";

const fixture = (name: string) => fs.readFileSync(path.join(__dirname, "fixtures", name), "utf-8");
const history = (code: string) => fixture(`sika-historiques-${code}.html`);

/** Market page holding only the Composite row, with the given last value. */
const marketPage = (last: string) =>
  `<table><tr><td><a href="/marches/cotation_BRVMC">BRVM COMPOSITE</a></td><td>1</td><td>1</td><td>1</td><td>${last}</td><td>-0.69%</td></tr></table>`;

beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Market indices", () => {
  it("ignores the row Sika adds on a public holiday", () => {
    const prestige = parseIndexHistory(history("BRVMPR"));
    expect(prestige[0]).toMatchObject({ date: "2026-12-25", close: 179.74 });

    const indices = buildMarketIndices({ BRVMC: parseIndexHistory(history("BRVMC")), BRVMPR: prestige });
    expect(indices.map((i) => [i.code, i.value, i.date])).toEqual([
      ["BRVMC", 475.96, "2026-12-24"],
      ["BRVMPR", 179.74, "2026-12-24"],
    ]);
    expect(indices[1].variation).toBeCloseTo(-1.2, 1);
  });

  it("ignores a holiday row copied from the previous session, amount included", () => {
    // Seen on 25/12/2026, a few hours after the capture of the fixture.
    const rows = [
      { date: "2026-12-25", close: 475.96, volume: 589554457945 },
      { date: "2026-12-24", close: 475.96, volume: 589554457945 },
      { date: "2026-12-23", close: 479.29, volume: 1240080018221 },
    ];
    const [composite] = buildMarketIndices({ BRVMC: rows });
    expect(composite.date).toBe("2026-12-24");
    expect(composite.variation).toBeCloseTo(-0.69, 2);
  });

  it("computes the variation from the two last closes", () => {
    const rows = [
      { date: "2026-12-24", close: 110, volume: 5 },
      { date: "2026-12-23", close: 100, volume: 5 },
    ];
    expect(buildMarketIndices({ BRVMC: rows })[0].variation).toBeCloseTo(10);
    expect(buildMarketIndices({ BRVMC: rows.slice(0, 1) })[0].variation).toBeNull();
    expect(buildMarketIndices({ BRVM30: rows })).toEqual([]);
  });

  it("leaves out an index whose page fails, without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const code = String(url).split("/").pop()!;
      return code === "BRVM30" ? new Response("", { status: 503 }) : new Response(history(code));
    }));
    expect((await fetchMarketIndices()).map((i) => i.code)).toEqual(["BRVMC", "BRVMPR"]);
  });

  it("dates the quotations only when the market page shows the same session", () => {
    const indices = buildMarketIndices({ BRVMC: parseIndexHistory(history("BRVMC")) });
    expect(quotationSessionDate(marketPage("475.96"), indices)).toBe("2026-12-24");
    expect(quotationSessionDate(marketPage("478.10"), indices)).toBeNull();
    expect(quotationSessionDate("<html></html>", indices)).toBeNull();
    expect(quotationSessionDate(marketPage("475.96"), [])).toBeNull();
  });
});

describe("Indices in the synchronized state", () => {
  it("are served after a sync and keep their date when the next one cannot read them", async () => {
    for (const name of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL", "BRVM_30_AVIS_URL"]) vi.stubEnv(name, "");
    vi.resetModules();
    const stocks = (JSON.parse(fixture("../../data/brvm30-composition.json")) as { stocks: { symbol: string; country: string }[] }).stocks;
    const indices = buildMarketIndices({ BRVMC: parseIndexHistory(history("BRVMC")) });
    const fetchIndices = vi.fn().mockResolvedValueOnce(indices).mockResolvedValue([]);
    vi.doMock("../lib/brvm/scrape", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../lib/brvm/scrape")>()),
      scrapeSikaQuotes: vi.fn(async (page: { html?: string }) => {
        page.html = marketPage("475.96");
        return stocks.map((s) => ({ ...s, currentPrice: 1000, high: 1000, low: 1000, variation: 0 }));
      }),
      fetchBRVMSectors: vi.fn(async () => ({})),
      fetchMarketIndices: fetchIndices,
    }));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T01:00:00Z"));
    const { listStocks, syncQuotations } = await import("../lib/brvm/service");

    expect((await syncQuotations()).status).toBe(200);
    expect(await listStocks()).toMatchObject({ indices, sessionDate: "2026-12-24" });

    vi.setSystemTime(new Date("2026-12-26T01:00:00Z"));
    expect((await syncQuotations()).status).toBe(200);
    expect(await listStocks()).toMatchObject({ indices, sessionDate: null });
    vi.doUnmock("../lib/brvm/scrape");
    vi.unstubAllEnvs();
  });
});

describe("Dividend yield", () => {
  const base = { name: "X", symbol: "X", country: "ci", high: null, low: null, variation: null };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
  });

  it("divides the latest net dividend by the price and gives its year", () => {
    const stock = processStockDividends({ ...base, currentPrice: 2000, dividends: [{ year: 2024, amount: 100, paid: true }] });
    expect(stock).toMatchObject({ latestDividendYear: 2024, dividendYield: 5 });
  });

  it("stays unknown when a split makes the price and the dividend inconsistent", () => {
    const dividends = [{ year: 2025, amount: 1740, paid: true }];
    expect(processStockDividends({ ...base, currentPrice: 4000, dividends }).dividendYield).toBeNull();
    expect(processStockDividends({ ...base, currentPrice: 42500, dividends }).dividendYield).toBeCloseTo(4.09, 2);
  });

  it("stays unknown without a price or a dividend, never 0", () => {
    expect(processStockDividends({ ...base, currentPrice: null, dividends: [{ year: 2025, amount: 100, paid: true }] }).dividendYield).toBeNull();
    expect(processStockDividends({ ...base, currentPrice: 2000, dividends: [] })).toMatchObject({ dividendYield: null, latestDividendYear: null });
  });
});
