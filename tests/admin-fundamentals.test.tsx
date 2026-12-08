import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, configure, fireEvent, render, waitFor, within } from "@testing-library/react";
import { AdminFundamentals } from "../src/components/admin/AdminFundamentals";
import { parseAmountInput } from "../src/utils/adminApi";
import { QualitativeReview } from "../src/components/admin/QualitativeReview";
import type { FundamentalsResponse, StockData } from "../lib/brvm/types";

// These forms render many fields: under a full parallel run the default waits (1 s per query,
// 5 s per test) are too short.
configure({ asyncUtilTimeout: 10_000 });
vi.setConfig({ testTimeout: 20_000 });

const stock: StockData = {
  name: "Bank of Africa Bénin",
  symbol: "BOAB",
  country: "bj",
  sector: "Services Financiers",
  currentPrice: 9000,
  high: 9000,
  low: 9000,
  variation: 0,
  dividends: [],
  streak: 0,
  latestDividend: null,
  lastUpdated: "",
  source: "scraped",
};

const fundamentals: FundamentalsResponse = {
  success: true,
  symbol: "BOAB",
  name: stock.name,
  country: "bj",
  grid: "Services Financiers",
  status: "available",
  currentPrice: 9000,
  marketCap: 365_049,
  market: null,
  financials: [
    {
      year: 2025,
      period: "FY",
      scope: "unknown",
      income: {
        revenue: 51_274,
        costOfSales: null,
        operatingIncome: null,
        financialResult: null,
        preTaxIncome: null,
        netIncome: 20_107,
        netIncomeGroupShare: null,
        ebitda: null,
        depreciation: null,
      },
      perShare: { eps: 495.73, dps: 585 },
      storedPerShare: { eps: 495.73, dps: 585 },
      perShareAdjustment: 1,
      fieldSources: { "income.revenue": "sika", "income.netIncome": "sika" },
      updatedAt: "2026-12-03T02:00:00.000Z",
    },
  ],
  dividendEvents: [
    { exDate: "2023-05-23", paymentDate: "2023-05-25", amount: 627, basis: "net", basisUnverified: true, netAdjustedAmount: 627, adjustmentFactor: 1 },
  ],
  corporateActions: [],
  qualitative: null,
  analysis: { latestYear: 2025, latest: [], byYear: [], history: [], completeness: { items: [], score: 0 } },
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("parseAmountInput", () => {
  it("reads French amounts", () => {
    expect(parseAmountInput("1 334 874")).toBe(1_334_874);
    expect(parseAmountInput("22,5")).toBe(22.5);
    expect(parseAmountInput("")).toBeNull();
    expect(parseAmountInput("12a")).toBeNaN();
    expect(parseAmountInput("9".repeat(400))).toBeNaN();
  });
});

describe("Admin fundamentals entry (plan phase 3)", () => {
  it("loads a stock, sends only the edited fields with the token, then reloads", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/brvm30/fundamentals/BOAB" && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify(fundamentals), { status: 200 });
      }
      if (url === "/api/brvm30/fundamentals/BOAB" && init?.method === "POST") {
        return new Response(JSON.stringify({ success: true, message: "1 modification(s) enregistrée(s)." }), { status: 200 });
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { getByLabelText, findByText, getByRole, getByText } = render(<AdminFundamentals stocks={[stock]} token="secret-token" />);
    fireEvent.change(getByLabelText("Titre"), { target: { value: "BOAB" } });

    await waitFor(() => expect((getByLabelText(/Produit net bancaire/) as HTMLInputElement).value).toBe("51274"));
    expect(getByText(/2023-05-23 : 627 FCFA/)).toBeTruthy();
    const save = getByRole("button", { name: /Enregistrer la période/ }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fireEvent.change(getByLabelText("Périmètre"), { target: { value: "standalone" } });
    fireEvent.change(getByLabelText(/Coût du risque/), { target: { value: "-1 250,5" } });
    fireEvent.click(save);

    expect(await findByText("1 modification(s) enregistrée(s).")).toBeTruthy();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    expect((post?.[1]?.headers as Record<string, string>).Authorization).toBe("Bearer secret-token");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      year: 2025,
      period: "FY",
      scope: "standalone",
      documentUrl: "",
      values: { "sector.costOfRisk": -1250.5 },
    });
    await waitFor(() =>
      expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/brvm30/fundamentals/BOAB" && !init?.method)).toHaveLength(2)
    );
  });

  it("refuses an invalid amount before calling the server", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(fundamentals), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { getByLabelText, getByRole, findByText } = render(<AdminFundamentals stocks={[stock]} token="secret-token" />);
    fireEvent.change(getByLabelText("Titre"), { target: { value: "BOAB" } });
    await waitFor(() => getByLabelText(/Produit net bancaire/));
    fireEvent.change(getByLabelText("Périmètre"), { target: { value: "consolidated" } });
    fireEvent.change(getByLabelText(/Coût du risque/), { target: { value: "abc" } });
    fireEvent.click(getByRole("button", { name: /Enregistrer la période/ }));
    expect(await findByText(/Montant invalide/)).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);
  });

  it("adds a corporate action", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/brvm30/corporate-actions") {
        return new Response(JSON.stringify({ success: true, message: "Opération enregistrée." }), { status: 200 });
      }
      return new Response(JSON.stringify(fundamentals), { status: 200, headers: init?.headers as HeadersInit });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { getByLabelText, findByRole } = render(<AdminFundamentals stocks={[stock]} token="secret-token" />);
    fireEvent.change(getByLabelText("Titre"), { target: { value: "BOAB" } });
    const section = await findByRole("region", { name: "Opérations sur titres" });
    const scoped = within(section);
    // An unsaved edit of the period form must survive the refresh that follows the action.
    await waitFor(() => expect((getByLabelText(/Produit net bancaire/) as HTMLInputElement).value).toBe("51274"));
    fireEvent.change(getByLabelText(/Coût du risque/), { target: { value: "123" } });
    fireEvent.change(scoped.getByLabelText(/Date d'effet/), { target: { value: "2024-11-01" } });
    fireEvent.change(scoped.getByLabelText(/Facteur/), { target: { value: "2" } });
    fireEvent.change(scoped.getByLabelText("Libellé"), { target: { value: "Attribution gratuite 1 pour 1" } });
    fireEvent.click(scoped.getByRole("button", { name: /Ajouter/ }));
    expect(await scoped.findByText("Opération enregistrée.")).toBeTruthy();
    const post = fetchMock.mock.calls.find(([url]) => url === "/api/brvm30/corporate-actions");
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      symbol: "BOAB",
      kind: "add",
      date: "2024-11-01",
      factor: 2,
      label: "Attribution gratuite 1 pour 1",
    });
    await waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === "/api/brvm30/fundamentals/BOAB")).toHaveLength(2));
    expect((getByLabelText(/Coût du risque/) as HTMLInputElement).value).toBe("123");
  });

  it("keeps a newly created period selected once the refreshed list holds it", async () => {
    let created = false;
    const withNew: FundamentalsResponse = {
      ...fundamentals,
      financials: [...fundamentals.financials, { ...fundamentals.financials[0], year: 2024, scope: "consolidated" }],
    };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        created = true;
        return new Response(JSON.stringify({ success: true, message: "1 modification(s) enregistrée(s)." }), { status: 200 });
      }
      if (url === "/api/brvm30/fundamentals/BOAB") return new Response(JSON.stringify(created ? withNew : fundamentals), { status: 200 });
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const { getByLabelText, getByRole, findByText } = render(<AdminFundamentals stocks={[stock]} token="secret-token" />);
    fireEvent.change(getByLabelText("Titre"), { target: { value: "BOAB" } });
    await waitFor(() => expect((getByLabelText(/Produit net bancaire/) as HTMLInputElement).value).toBe("51274"));
    fireEvent.change(getByLabelText("Période"), { target: { value: "new" } });
    fireEvent.change(getByLabelText("Exercice"), { target: { value: "2024" } });
    fireEvent.change(getByLabelText("Périmètre"), { target: { value: "consolidated" } });
    fireEvent.change(getByLabelText(/Coût du risque/), { target: { value: "10" } });
    fireEvent.click(getByRole("button", { name: /Enregistrer la période/ }));
    expect(await findByText("1 modification(s) enregistrée(s).")).toBeTruthy();
    await waitFor(() => expect((getByLabelText("Période") as HTMLSelectElement).value).toBe("2024-FY"));
  });
});

describe("Qualitative review (plan phase 6)", () => {
  it("loads the proposal, lets the operator edit it and drop a source, then validates", async () => {
    const pending = {
      status: "pending",
      identity: { foundedYear: 1985, listingYear: 1998, activities: "Télécoms.", marketPosition: null, competitors: null },
      strategy: {
        competitiveAdvantage: null,
        positioning: null,
        competition: null,
        dependency: null,
        regulation: null,
        investments: null,
        innovation: null,
        governance: null,
        risks: "Concurrence.",
      },
      sources: [
        { title: "Rapport", uri: "https://www.sonatel.sn/rapport" },
        { title: "Blog", uri: "https://blog.example/x" },
      ],
      generatedAt: "2026-12-04T09:00:00.000Z",
    };
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Response(JSON.stringify({ success: true, message: "Profil validé et publié." }), { status: 200 });
      return new Response(JSON.stringify({ success: true, pending, published: null }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const onPublished = vi.fn();
    const { getByRole, findByLabelText, getByLabelText, findByText } = render(<QualitativeReview symbol="SNTS" token="secret-token" onPublished={onPublished} />);
    fireEvent.click(getByRole("button", { name: "Afficher" }));
    const risks = (await findByLabelText("Risques")) as HTMLTextAreaElement;
    expect(risks.value).toBe("Concurrence.");
    fireEvent.change(getByLabelText("Position sur le marché"), { target: { value: "Leader au Sénégal." } });
    fireEvent.click(getByLabelText("Blog"));
    fireEvent.click(getByRole("button", { name: /Valider et publier/ }));
    expect(await findByText("Profil validé et publié.")).toBeTruthy();
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
    const body = JSON.parse(String(post?.[1]?.body));
    expect(body.action).toBe("validate");
    expect(body.sourceUris).toEqual(["https://www.sonatel.sn/rapport"]);
    expect(body.profile.identity).toMatchObject({ foundedYear: 1985, marketPosition: "Leader au Sénégal.", competitors: null });
    expect(onPublished).toHaveBeenCalled();
  });
});
