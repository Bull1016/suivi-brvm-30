// @vitest-environment node
import fs from "fs";
import path from "path";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { parseCompanyPage } from "../lib/brvm/scrape";
import { mergeSikaFinancials } from "../lib/brvm/fundamentals/import";
import { adjustFinancialPeriod } from "../lib/brvm/fundamentals/adjust";
import { analyzeFundamentals } from "../lib/brvm/fundamentals/ratios";
import { buildFundamentalSnapshot, normalizeSnapshots, SNAPSHOT_VERSION, type FundamentalSnapshot } from "../lib/brvm/fundamentals/snapshot";
import type { FundamentalsResponse, MarketProfile } from "../lib/brvm/types";

const NOW = "2026-12-04T10:00:00.000Z";

/** SNTS served the way the API does, from the captured Sika company page, at 4 100 FCFA. */
function snts(): FundamentalsResponse {
  const company = parseCompanyPage(fs.readFileSync(path.join(__dirname, "fixtures", "sika-societe-SNTS.html"), "utf-8"));
  if (!company) throw new Error("fixture");
  const financials = mergeSikaFinancials([], company.years, "SNTS", [], NOW).map((p) => adjustFinancialPeriod(p, "SNTS", []));
  const market: MarketProfile = {
    sharesOutstanding: company.sharesOutstanding,
    floatPct: company.floatPct,
    shareholders: company.shareholders,
    executives: company.executives,
    high52w: 4710,
    low52w: 2440,
    avgVolume: null,
    avgVolumeSessions: 0,
    beta1y: 1.38,
    fetchedAt: NOW,
  };
  const marketCap = 4_100_000;
  return {
    success: true,
    symbol: "SNTS",
    name: "Sonatel",
    country: "sn",
    grid: "Télécommunications",
    status: "available",
    currentPrice: 4100,
    marketCap,
    market,
    financials,
    dividendEvents: [{ exDate: "2026-05-22", amount: 1740, basis: "net", basisUnverified: true, netAdjustedAmount: 1740, adjustmentFactor: 1 }],
    corporateActions: [],
    qualitative: null,
    analysis: analyzeFundamentals({ grid: "Télécommunications", price: 4100, marketCap, market, financials, qualitative: null }),
  };
}

/** Minimal snapshot with the given ratios, for the normalization. */
function snap(symbol: string, grid: string, ratios: Record<string, number | null>): FundamentalSnapshot {
  const base = buildFundamentalSnapshot(snts(), NOW);
  return { ...base, symbol, grid, ratios };
}

describe("Fundamental snapshot (plan phase 8)", () => {
  it("gathers ratios, trends, dividends, valuation, completeness and data quality", () => {
    const s = buildFundamentalSnapshot(snts(), NOW);
    expect(s).toMatchObject({ version: SNAPSHOT_VERSION, symbol: "SNTS", grid: "Télécommunications", asOf: NOW, latestYear: 2025, price: 4100 });
    expect(s.ratios.per).toBe(9.91);
    expect(s.ratios.netMargin).toBe(21.51);
    expect(s.ratios.roe).toBeNull();
    expect(s.ratios.fcfYield).toBeNull();
    expect(s.trends.revenue).toEqual({ cagr: 9.56, lastGrowth: 8.26, upYears: 4, downYears: 0 });
    expect(s.trends.equity).toEqual({ cagr: null, lastGrowth: null, upYears: 0, downYears: 0 });
    expect(s.dividends).toEqual({ paidYears: 5, observedYears: 5 });
    // Telecom defaults: PER 11 × 413,59 = 4 549; Gordon 174 × 1,03 / 0,09 = 1 991; mean 3 270, i.e. −20,2 % of 4 100.
    expect(s.valuation).toEqual({ methodsComputed: 2, methodsTotal: 4, synthesisGapPct: -20.2 });
    expect(s.completeness.score).toBe(50);
    expect(s.completeness.missingEssentials).toEqual([1, 8, 9, 10, 14]);
    expect(s.dataQuality).toEqual({ unverifiedDividendEvents: 1, sikaDiscrepancies: 0, unknownScopes: 5, hasValidatedProfile: false });
  });

  it("ranks the directed ratios within each grid, 1 being the best", () => {
    const normalized = normalizeSnapshots([
      snap("A", "Télécommunications", { per: 10, roe: 20, payout: 50 }),
      snap("B", "Télécommunications", { per: 10, roe: 10, payout: 80 }),
      snap("C", "Télécommunications", { per: 5, roe: null }),
      snap("D", "Services Financiers", { per: 30 }),
    ]);
    // PER: lower is better; A and B tie on the two worst positions.
    expect(normalized.get("C")?.per).toBe(1);
    expect(normalized.get("A")?.per).toBe(0.25);
    expect(normalized.get("B")?.per).toBe(0.25);
    // ROE: higher is better, missing values stay null.
    expect(normalized.get("A")?.roe).toBe(1);
    expect(normalized.get("B")?.roe).toBe(0);
    expect(normalized.get("C")?.roe).toBeNull();
    // A single value in its grid gets 0,5; a ratio without direction is not normalized.
    expect(normalized.get("D")?.per).toBe(0.5);
    expect(normalized.get("A")?.payout).toBeUndefined();
  });
});

describe("Snapshot services", () => {
  beforeEach(() => {
    for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) vi.stubEnv(name, "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("builds one snapshot per stock of the composition, normalized, and none for an unknown symbol", async () => {
    vi.resetModules();
    const service = await import("../lib/brvm/service");
    const all = await service.fundamentalSnapshots();
    expect(all).toHaveLength(30);
    expect(all.every((s) => s.normalized !== undefined)).toBe(true);
    expect(await service.fundamentalSnapshot("ZZZZ")).toBeNull();
    expect((await service.fundamentalSnapshot("boab"))?.grid).toBe("Services Financiers");
  });
});
