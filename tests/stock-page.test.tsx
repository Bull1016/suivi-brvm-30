import fs from "fs";
import path from "path";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { StockPage } from "../src/components/stock/StockPage";
import { FundamentalsSummary } from "../src/components/stock/FundamentalsSummary";
import { resolveRoute, stockPageUrl } from "../src/utils/route";
import { parseCompanyPage } from "../lib/brvm/scrape";
import { mergeSikaFinancials } from "../lib/brvm/fundamentals/import";
import { adjustFinancialPeriod } from "../lib/brvm/fundamentals/adjust";
import { applyManualPeriod } from "../lib/brvm/fundamentals/manual";
import { analyzeFundamentals } from "../lib/brvm/fundamentals/ratios";
import { sectorAggregates } from "../lib/brvm/fundamentals/peers";
import type { FundamentalsResponse, MarketProfile, SectorPeer, SectorPeersResponse, ServedFinancialPeriod } from "../lib/brvm/types";

const NOW = "2026-12-03T02:00:00.000Z";

/** Builds a served response the way the API does, from periods and market data. */
function response(
  base: Pick<FundamentalsResponse, "symbol" | "name" | "country" | "grid" | "currentPrice">,
  financials: ServedFinancialPeriod[],
  market: MarketProfile | null
): FundamentalsResponse {
  const shares = market?.sharesOutstanding ?? null;
  const marketCap = base.currentPrice !== null && shares !== null ? Math.round((base.currentPrice * shares) / 1_000_000) : null;
  return {
    success: true,
    ...base,
    status: market || financials.length > 0 ? "available" : "pending",
    marketCap,
    market,
    financials,
    dividendEvents: [],
    corporateActions: [],
    qualitative: null,
    analysis: analyzeFundamentals({ grid: base.grid, price: base.currentPrice, marketCap, market, financials, qualitative: null }),
  };
}

/** BOAB from the captured Sika company page (bank grid, real data). */
function boab(): FundamentalsResponse {
  const company = parseCompanyPage(fs.readFileSync(path.join(__dirname, "fixtures", "sika-societe-BOAB.html"), "utf-8"));
  if (!company) throw new Error("fixture");
  const financials = mergeSikaFinancials([], company.years, "BOAB", [], NOW).map((p) => adjustFinancialPeriod(p, "BOAB", []));
  const market: MarketProfile = {
    sharesOutstanding: company.sharesOutstanding,
    floatPct: company.floatPct,
    shareholders: company.shareholders,
    executives: company.executives,
    high52w: 10_400,
    low52w: 5350,
    avgVolume: 3091,
    avgVolumeSessions: 20,
    beta1y: null,
    fetchedAt: NOW,
  };
  const data = response({ symbol: "BOAB", name: "Bank Of Africa Bénin", country: "bj", grid: "Services Financiers", currentPrice: 9000 }, financials, market);
  data.dividendEvents = [
    { exDate: "2026-05-22", paymentDate: "2026-05-26", amount: 585, basis: "net", netAdjustedAmount: 585, adjustmentFactor: 1 },
    { exDate: "2023-05-23", paymentDate: "2023-05-25", amount: 627, basis: "net", basisUnverified: true, netAdjustedAmount: 627, adjustmentFactor: 1 },
  ];
  return data;
}

/** Industrial stock with a manual balance sheet (entered values, never invented market data). */
function industrial(): FundamentalsResponse {
  const applied = applyManualPeriod(
    [],
    {
      year: 2025,
      period: "FY",
      scope: "consolidated",
      values: {
        "income.revenue": 100_000,
        "income.netIncome": 8_000,
        "income.ebitda": 15_000,
        "balance.totalAssets": 120_000,
        "balance.totalLiabilities": 120_000,
        "balance.equity": 40_000,
        "balance.financialDebt": 20_000,
        "perShare.eps": 2000,
      },
    },
    "TEST",
    NOW
  );
  if (!applied.ok) throw new Error(applied.message);
  const actions = [{ symbol: "TEST", date: "2026-06-01", factor: 2, label: "Attribution gratuite" }];
  const financials = applied.value.financials.map((p) => adjustFinancialPeriod(p, "TEST", actions));
  return response({ symbol: "TEST", name: "Industrie Test", country: "ci", grid: "Industriels", currentPrice: null }, financials, null);
}

/** Serves one response (or a 404) for GET /api/brvm30/fundamentals/:symbol. */
function stubApi(body: FundamentalsResponse | null) {
  // The secondary views (sector, history, bulletins) are unavailable in these tests.
  const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
    url.includes("view=") ? new Response("{}", { status: 503 }) : body ? new Response(JSON.stringify(body), { status: 200 }) : new Response(JSON.stringify({ success: false, message: "Action non trouvée." }), { status: 404 })
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Routing (plan phase 5)", () => {
  it("resolves /action/<SYMB>, /admin and the home page", () => {
    expect(resolveRoute("/action/snts")).toEqual({ page: "stock", symbol: "SNTS" });
    expect(resolveRoute("/action/BOAB/")).toEqual({ page: "stock", symbol: "BOAB" });
    expect(resolveRoute("/admin/")).toEqual({ page: "admin" });
    expect(resolveRoute("/")).toEqual({ page: "home" });
    expect(resolveRoute("/action/a/b")).toEqual({ page: "home" });
    expect(resolveRoute("/action/%E0%A4%A")).toEqual({ page: "stock", symbol: "%E0%A4%A" });
    expect(stockPageUrl("SNTS")).toBe("/action/SNTS");
  });

  it("rewrites /action/:symbol to the SPA on Vercel", () => {
    const vercel = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf-8"));
    expect(vercel.rewrites).toContainEqual({ source: "/action/:symbol", destination: "/index.html" });
  });
});

describe("Stock page /action/<SYMB>", () => {
  it("shows 'Titre introuvable' for a symbol outside the index", async () => {
    stubApi(null);
    const { findByRole } = render(<StockPage symbol="ZZZZ" />);
    expect(await findByRole("heading", { name: "Titre introuvable" })).toBeTruthy();
  });

  it("lists the discussions on the stock only while the community is open", async () => {
    const analysis = stubApi(response({ symbol: "SHEC", name: "Vivo Energy CI", country: "ci", grid: "Énergie", currentPrice: null }, [], null));
    const post = { id: "4", title: "Que vaut Vivo ?", excerpt: "", subject: null, author: null, isMine: false, createdAt: NOW, editedAt: null, commentCount: 1, score: 2, myVote: 0 };
    let isOpen = true;
    vi.stubGlobal("fetch", async (url: string) => {
      if (url === "/api/community/me") return Response.json({ success: true, isOpen, methods: { google: true, email: false }, profile: null });
      if (url === "/api/community/posts?subject=SHEC&limit=3") return Response.json({ success: true, posts: [post], nextCursor: null });
      return analysis(url);
    });
    const { findByRole, unmount } = render(<StockPage symbol="SHEC" />);
    const section = within(await findByRole("region", { name: "Discussions" }));
    expect((await section.findByRole("link", { name: "Que vaut Vivo ?" })).getAttribute("href")).toBe("/communaute/4");
    expect(section.getByRole("link", { name: "Poser une question" }).getAttribute("href")).toBe("/communaute?titre=SHEC&publier=1");
    unmount();
    isOpen = false;
    const closed = render(<StockPage symbol="SHEC" />);
    await closed.findByRole("region", { name: "Complétude" });
    expect(closed.queryByRole("region", { name: "Discussions" })).toBeNull();
  });

  it("shows a stock without data as pending, with 'non renseigné' and nothing invented", async () => {
    const fetchMock = stubApi(response({ symbol: "SHEC", name: "Vivo Energy CI", country: "ci", grid: "Énergie", currentPrice: null }, [], null));
    const { findByRole, getByRole, getAllByText } = render(<StockPage symbol="SHEC" />);
    expect(await findByRole("heading", { level: 1, name: "Vivo Energy CI" })).toBeTruthy();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/brvm30/fundamentals/SHEC");
    expect(getAllByText("Données en attente").length).toBeGreaterThan(0);
    const market = within(getByRole("region", { name: "Bourse" }));
    expect(market.getAllByText("non renseigné")).toHaveLength(8);
    expect(within(getByRole("region", { name: "Ratios" })).getByText(/ratios non renseignés/)).toBeTruthy();
    // Only the sector is known (item 2 partial): 0,5 point out of 15.
    expect(within(getByRole("region", { name: "Complétude" })).getByText("3 %")).toBeTruthy();
  });

  it("shows a bank with its grid, Sika provenance, computed ratios and dividends to check", async () => {
    stubApi(boab());
    const { findByRole, getByRole } = render(<StockPage symbol="BOAB" />);
    await findByRole("heading", { level: 1, name: "Bank Of Africa Bénin" });

    const market = within(getByRole("region", { name: "Bourse" }));
    expect(market.getByText("365 049 MFCFA")).toBeTruthy();

    const finances = within(getByRole("region", { name: "Finances" }));
    const table = finances.getByRole("table", { name: "Comptes annuels" });
    expect(within(table).getByRole("rowheader", { name: /Produit net bancaire/ })).toBeTruthy();
    expect(within(table).getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Poste",
      "2021non précisé",
      "2022non précisé",
      "2023non précisé",
      "2024non précisé",
      "2025non précisé",
    ]);
    expect(within(table).getAllByText("Sika").length).toBeGreaterThan(0);

    const ratios = within(getByRole("region", { name: "Ratios" }));
    const latest = ratios.getByRole("table", { name: /Exercice 2025/ });
    const roeRow = within(latest).getByRole("rowheader", { name: "ROE" }).closest("tr") as HTMLElement;
    expect(roeRow.textContent).toMatch(/non renseigné \(manque : capitaux propres\)/);
    const perRow = within(latest).getByRole("rowheader", { name: "PER" }).closest("tr") as HTMLElement;
    expect(perRow.textContent).toMatch(/18,16 x/);
    expect(within(latest).queryByRole("rowheader", { name: "Marge brute" })).toBeNull();

    const dividends = within(getByRole("region", { name: "Dividendes" }));
    expect(dividends.getByText("à vérifier")).toBeTruthy();
  });

  it("shows an industrial stock with manual and adjusted values, and missing market data", async () => {
    stubApi(industrial());
    const { findByRole, getByRole } = render(<StockPage symbol="TEST" />);
    await findByRole("heading", { level: 1, name: "Industrie Test" });
    const table = within(getByRole("region", { name: "Finances" })).getByRole("table", { name: "Comptes annuels" });
    const epsRow = within(table).getByRole("rowheader", { name: /Bénéfice par action/ }).closest("tr") as HTMLElement;
    // 2 000 FCFA entered on the old base, divided by the bonus issue factor 2.
    expect(epsRow.textContent).toMatch(/1\s000Ajusté/);
    const revenueRow = within(table).getByRole("rowheader", { name: /Chiffre d'affaires/ }).closest("tr") as HTMLElement;
    expect(revenueRow.textContent).toMatch(/Saisie/);
    const latest = within(getByRole("region", { name: "Ratios" })).getByRole("table", { name: /Exercice 2025/ });
    expect(within(latest).getAllByRole("rowheader")[0].textContent).toBe("Marge d'EBITDA");
    const perRow = within(latest).getByRole("rowheader", { name: "PER" }).closest("tr") as HTMLElement;
    expect(perRow.textContent).toMatch(/manque : cours/);
  });
});

describe("Drawer summary", () => {
  it("shows market cap, PER and yield with a link to the full page", async () => {
    stubApi(boab());
    const { getByRole, findByText } = render(<FundamentalsSummary symbol="BOAB" />);
    expect(await findByText("18,16 x")).toBeTruthy();
    await waitFor(() => expect(getByRole("link", { name: /Analyse complète/ }).getAttribute("href")).toBe("/action/BOAB"));
  });
});

/** Three banks of the sector: BOAB from the fixture, one cheaper, one loss-making without beta. */
const BANK_PEERS: SectorPeer[] = [
  { symbol: "BOAB", name: "Bank Of Africa Bénin", country: "bj", marketCap: 365_049, per: 18.16, perYear: 2025, beta1y: 0.4 },
  { symbol: "SGBC", name: "Société Générale CI", country: "ci", marketCap: 1_000_000, per: 10, perYear: 2025, beta1y: 0.8 },
  { symbol: "BICC", name: "BICI CI", country: "ci", marketCap: 200_000, per: null, perNote: "non significatif (résultat net)", perYear: 2025, beta1y: null },
];

describe("Sector comparators (PER, beta)", () => {
  it("computes the sector PER from caps and PERs, and medians, leaving missing values out", () => {
    expect(sectorAggregates(BANK_PEERS)).toEqual({ per: 11.37, perCount: 2, medianPer: 14.08, medianBeta: 0.6, weightedBeta: 0.69, betaCount: 2 });
    expect(sectorAggregates([])).toEqual({ per: null, perCount: 0, medianPer: null, medianBeta: null, weightedBeta: null, betaCount: 0 });
  });

  it("opens the PER and beta comparators from their icons, loading the peers once", async () => {
    const data = boab();
    const peers: SectorPeersResponse = { success: true, symbol: "BOAB", sector: "Services Financiers", peers: BANK_PEERS, aggregates: sectorAggregates(BANK_PEERS), positions: {} };
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.includes("view=notices") ? new Response("{}", { status: 503 }) : new Response(JSON.stringify(url.includes("view=peers") ? peers : data), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
    const { findByRole, getByRole, queryByRole } = render(<StockPage symbol="BOAB" />);
    await findByRole("heading", { level: 1, name: "Bank Of Africa Bénin" });

    fireEvent.click(getByRole("button", { name: /Comparer le PER/ }));
    const dialog = within(await findByRole("dialog", { name: /PER — secteur Services Financiers/ }));
    await dialog.findByText("PER du secteur");
    expect(dialog.getAllByText("11,37 x")).toHaveLength(2);
    const rows = dialog.getAllByRole("row").slice(1);
    expect(rows.map((r) => r.querySelector("th")?.textContent)).toEqual([
      "SGBCSociété Générale CI",
      "BOABBank Of Africa Bénin",
      "BICCBICI CI",
      "Secteur",
    ]);
    expect(rows[1].getAttribute("aria-current")).toBe("true");
    expect(rows[2].textContent).toMatch(/non significatif/);
    expect(dialog.getByRole("link", { name: "SGBC" }).getAttribute("href")).toBe("/action/SGBC");

    fireEvent.click(dialog.getByRole("button", { name: "Fermer la comparaison" }));
    expect(queryByRole("dialog")).toBeNull();

    fireEvent.click(getByRole("button", { name: /Comparer le bêta/ }));
    const betaDialog = within(await findByRole("dialog", { name: /Bêta 1 an/ }));
    expect(betaDialog.getByText("Bêta médian du secteur")).toBeTruthy();
    expect(betaDialog.getAllByText("0,6")).toHaveLength(2);
    expect(fetchMock.mock.calls.filter(([url]) => url.includes("view=peers"))).toHaveLength(1);
  });
});

describe("Comparator on the stock page (Tonen comments)", () => {
  it("keeps the table's selection and adds the stock from its page", async () => {
    window.sessionStorage.setItem("brvm:comparison", JSON.stringify(["SNTS"]));
    const quoted = (symbol: string, name: string, country: string) => ({
      symbol, name, country, sector: "Énergie", currentPrice: 1000, high: 1000, low: 1000, variation: 0,
      dividends: [], streak: 0, latestDividend: null, lastUpdated: NOW, source: "scraped",
    });
    const page = response({ symbol: "SHEC", name: "Vivo Energy CI", country: "ci", grid: "Énergie", currentPrice: null }, [], null);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url === "/api/brvm30/stocks"
          ? new Response(JSON.stringify({ success: true, stocks: [quoted("SHEC", "Vivo Energy CI", "ci"), quoted("SNTS", "Sonatel", "sn")] }))
          : url.includes("view=")
            ? new Response("{}", { status: 503 })
            : new Response(JSON.stringify(page))
      )
    );

    const { findByRole, getByRole } = render(<StockPage symbol="SHEC" />);
    const bar = within(await findByRole("region", { name: "Comparateur" }));
    expect(bar.getByText("Comparateur (1/3)")).toBeTruthy();

    fireEvent.click(await findByRole("button", { name: "Ajouter au comparateur" }));
    expect(bar.getByText("Comparateur (2/3)")).toBeTruthy();
    expect(getByRole("button", { name: "Retirer du comparateur" })).toBeTruthy();
    expect((bar.getByRole("button", { name: "Comparer" }) as HTMLButtonElement).disabled).toBe(false);
    expect(JSON.parse(window.sessionStorage.getItem("brvm:comparison")!)).toEqual(["SNTS", "SHEC"]);
    window.sessionStorage.clear();
  });
});
