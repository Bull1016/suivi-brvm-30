// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { comparableRatios, ratioPositions } from "../lib/brvm/fundamentals/peers";
import { extractPassages, stockAliases } from "../lib/brvm/notices";
import type { FundamentalAnalysis, FundamentalsResponse, MarketFundamentals, StockData } from "../lib/brvm/types";
import { buildBrief } from "../src/utils/brief";
import { buildDividendCalendar } from "../src/utils/dividendCalendar";
import { matchRatios, parseRatioBounds, ratioNote, serializeRatioBounds } from "../src/utils/ratioFilters";
import composition from "../data/brvm30-composition.json";

const stock = (symbol: string, over: Partial<StockData> = {}) =>
  ({ symbol, name: symbol, country: "ci", currentPrice: 1000, marketCap: 50_000, dividendYield: 5, ...over }) as StockData;
const figures = (symbol: string, over: Partial<MarketFundamentals> = {}): MarketFundamentals => ({
  symbol, latestYear: 2025, completeness: 60, ratios: { per: 8, pb: 1.2, roe: 20, netMargin: 15 }, dividendEvents: [], ...over,
});

describe("Ratio filters (FEAT-02)", () => {
  it("applies inclusive bounds, with French decimals", () => {
    expect(matchRatios(stock("A"), figures("A"), { per: { min: "", max: "8" } })).toBe("pass");
    expect(matchRatios(stock("A"), figures("A"), { pb: { min: "1,3", max: "" } })).toBe("fail");
    expect(matchRatios(stock("A"), figures("A"), { marketCap: { min: "50", max: "50" } })).toBe("pass");
  });

  it("reports a missing value instead of reading it as 0", () => {
    const loss = figures("A", { ratios: { per: null, roe: 3 } });
    expect(matchRatios(stock("A"), loss, { per: { min: "", max: "10" } })).toBe("missing");
    expect(matchRatios(stock("A"), undefined, { roe: { min: "", max: "10" } })).toBe("missing");
    expect(matchRatios(stock("A"), loss, { per: { min: "", max: "10" }, roe: { min: "10", max: "" } })).toBe("fail");
  });

  it("ignores an empty or unfinished bound", () => {
    expect(matchRatios(stock("A"), undefined, { per: { min: "-", max: "" } })).toBe("pass");
    expect(ratioNote(stock("A"), figures("A"), {})).toBe("");
    expect(ratioNote(stock("A"), figures("A"), { per: { min: "", max: "10" } })).toBe("PER 8 x");
  });

  it("round-trips through the URL and rejects malformed ranges", () => {
    const query = serializeRatioBounds({ per: { min: "", max: "12,5" }, roe: { min: "15", max: "" } }, "?q=bank");
    expect(query).toBe("?q=bank&per=..12.5&roe=15..");
    expect(parseRatioBounds(query)).toEqual({ per: { min: "", max: "12,5" }, roe: { min: "15", max: "" } });
    expect(parseRatioBounds("?per=abc&roe=..&pb=1..2..3")).toEqual({});
  });
});

describe("Position in the sector", () => {
  it("compares with the median, in the direction of each ratio", () => {
    const sector = [{ per: 8, roe: 20, payout: 50 }, { per: 10, roe: 10, payout: 60 }, { per: 12, roe: 30, payout: 70 }];
    const positions = ratioPositions(sector[0], sector);
    expect(positions.per).toEqual({ value: 8, median: 10, count: 3, side: "better" });
    expect(positions.roe.side).toBe("equal");
    expect(positions.payout.side).toBeNull();
  });

  it("stays silent under three known values", () => {
    expect(ratioPositions({ per: 8 }, [{ per: 8 }, { per: 10 }, { per: null }])).toEqual({});
    expect(ratioPositions({ per: null }, [{ per: 8 }, { per: 10 }, { per: 12 }])).toEqual({});
  });

  it("leaves amounts out and adds the growth rates", () => {
    const analysis = {
      latest: [{ id: "per", unit: "x", value: 8 }, { id: "eps", unit: "FCFA", value: 120 }],
      history: [{ id: "revenue", cagr: { value: 4 } }],
    } as unknown as FundamentalAnalysis;
    expect(comparableRatios(analysis)).toEqual({ per: 8, revenueCagr: 4, netIncomeCagr: null });
  });
});

describe("Dividend calendar (FEAT-07)", () => {
  const bySymbol = {
    A: figures("A", {
      dividendEvents: [
        { exDate: "2027-01-10", netAdjustedAmount: 50 },
        { exDate: "2026-12-20", paymentDate: "2026-12-28", netAdjustedAmount: 40 },
        { exDate: "2026-05-20", netAdjustedAmount: 80, basisUnverified: true },
        { exDate: "2025-05-20", netAdjustedAmount: 70 },
      ],
    }),
    B: figures("B", { dividendEvents: [{ exDate: "2026-06-20", netAdjustedAmount: null }] }),
  };

  it("separates what is still to come from the past", () => {
    const calendar = buildDividendCalendar([stock("A"), stock("B"), stock("C")], bySymbol, "2026-12-25");
    expect(calendar.upcoming.map((r) => r.exDate)).toEqual(["2026-12-20", "2027-01-10"]);
    expect(calendar.past.map((r) => r.exDate)).toEqual(["2026-06-20", "2026-05-20", "2025-05-20"]);
    expect(calendar.unknown.map((s) => s.symbol)).toEqual(["C"]);
  });

  it("gives a yield for the last 12 months only, and never for an unknown amount", () => {
    const { past } = buildDividendCalendar([stock("A"), stock("B")], bySymbol, "2026-12-25");
    expect(past.map((r) => r.yieldPct)).toEqual([null, 8, null]);
    expect(past[1].isUnverified).toBe(true);
  });
});

describe("Brief", () => {
  const data = (over: { netIncome?: number | null; growth?: number | null; per?: number | null; yield?: number | null } = {}) => {
    const value = { netIncome: 394_000, growth: 18.4, per: 9.67, yield: 4.35, ...over };
    return {
      analysis: {
        latestYear: 2025,
        latest: [{ id: "per", value: value.per }, { id: "roe", value: 30 }, { id: "dividendYield", value: value.yield }],
        history: [
          { id: "netIncome", values: [{ year: 2025, value: value.netIncome }], growth: [{ year: 2025, value: value.growth }] },
          { id: "dps", values: [{ year: 2024, value: 100 }, { year: 2025, value: value.yield === 0 ? 0 : 174 }], growth: [] },
        ],
      },
    } as unknown as FundamentalsResponse;
  };

  it("writes three factual sentences, with the sector median when it exists", () => {
    const [income, price, dividend] = buildBrief(data(), { per: { value: 9.67, median: 12, count: 4, side: "better" } });
    expect(income).toBe("En 2025, le bénéfice net atteint 394 milliards de FCFA, en hausse de 18 % sur un an, soit 30 % des capitaux propres.");
    expect(price).toContain("9,7 fois le bénéfice 2025, contre 12 fois en médiane pour les 4 sociétés");
    expect(dividend).toContain("4,4 % du cours ; un dividende a été versé pour 2 des 2 derniers exercices connus");
    expect(buildBrief(data())[1]).not.toContain("médiane");
  });

  it("states a loss and an absent dividend, and skips what is unknown", () => {
    expect(buildBrief(data({ netIncome: -2500, per: null, yield: 0 }))).toEqual([
      "En 2025, la société a perdu 2,5 milliards de FCFA.",
      "Aucun dividende n'a été versé pour 2025 ; un dividende a été versé pour 1 des 2 derniers exercices connus.",
    ]);
    expect(buildBrief(data({ netIncome: null, per: null, yield: null }))).toEqual([]);
  });
});

describe("Notices of the bulletins", () => {
  const all = composition.stocks;
  const aliases = (symbol: string) => stockAliases(all.find((s) => s.symbol === symbol)!, all);

  it("never uses a name shared by several stocks", () => {
    expect(aliases("BOAB")).toEqual(["boab", "bank of africa benin"]);
    expect(aliases("ECOC")).not.toContain("ecobank");
    expect(aliases("SNTS")).toContain("sonatel");
    expect(aliases("SAFC")).toContain("safca");
  });

  it("keeps the announcement lines that name the stock, as plain text", () => {
    const markdown = [
      "## Principales hausses", "- SONATEL SN : +2 %",
      "## Détachements de dividendes et opérations sur titres",
      "- **SONATEL SN** : dividende net de 174 FCFA, [avis](https://x.test)",
      "- BANK OF AFRICA BENIN : assemblée générale",
      "| SNTS | 174 | 26/05/2026 |",
    ].join("\n");
    expect(extractPassages(markdown, aliases("SNTS"))).toEqual(["SONATEL SN : dividende net de 174 FCFA, avis", "SNTS · 174 · 26/05/2026"]);
    expect(extractPassages(markdown, aliases("BOAN"))).toEqual([]);
  });
});

describe("Services", () => {
  beforeEach(() => {
    for (const name of ["UPSTASH_REDIS_REST_URL", "KV_REST_API_URL"]) vi.stubEnv(name, "");
    vi.resetModules();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.doUnmock("../lib/brvm/bulletins");
  });

  it("serves the 30 stocks in one response, unknown figures as null", async () => {
    const { ROUTES } = await import("../lib/brvm/routes");
    const route = ROUTES.find((r) => r.method === "GET" && r.path === "/api/brvm30/fundamentals/:symbol")!;
    const result = await route.handle({ params: { symbol: "ALL" }, query: { view: "market" }, body: undefined, ip: "test" } as never);
    const { stocks } = result.body as { stocks: MarketFundamentals[] };
    expect(result.status).toBe(200);
    expect(stocks).toHaveLength(30);
    expect(stocks[0].ratios.per ?? null).toBeNull();
  });

  it("reads the cached analyses only", async () => {
    const list = [{ dateStr: "24/12/2026", dateCode: "20261224", url: "https://www.brvm.org/a.pdf" }, { dateStr: "23/12/2026", dateCode: "20261223", url: "https://www.brvm.org/b.pdf" }];
    vi.doMock("../lib/brvm/bulletins", async (original) => ({ ...(await original<object>()), scrapeOfficialBulletins: vi.fn(async () => list) }));
    const store = await import("../lib/brvm/store");
    const service = await import("../lib/brvm/service");
    await store.saveBulletinAnalysis("20261224", { analysis: "## Faits saillants\n- SONATEL SN annonce un acompte", sources: [] } as never);
    const { body } = await service.stockNotices("snts");
    expect(body).toMatchObject({ analyzed: 1, listed: 2, notices: [{ date: "24/12/2026", passages: ["SONATEL SN annonce un acompte"] }] });
    expect((await service.stockNotices("NOPE")).status).toBe(404);
  });
});
