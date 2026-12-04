// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdapterRequest } from "../lib/brvm/adapters";
import { gridFieldGroups, gridFieldPaths } from "../lib/brvm/fundamentals/grids";
import { adjustFinancialPeriod } from "../lib/brvm/fundamentals/adjust";
import { applyManualPeriod, validateCorporateActionRequest, validateManualPeriod } from "../lib/brvm/fundamentals/manual";
import type { AuditEntry, FinancialPeriod, FundamentalsResponse } from "../lib/brvm/types";

const ADMIN = "admin-token-0123456789";
const TODAY = "2026-12-03";
const NOW = "2026-12-03T10:00:00.000Z";

/** Annual period imported from Sika (BOAB 2025, tests/fixtures/sika-societe-BOAB.html). */
function sikaPeriod(): FinancialPeriod {
  return {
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
    fieldSources: { "income.revenue": "sika", "income.netIncome": "sika", "perShare.eps": "sika", "perShare.dps": "sika" },
    discrepancies: { "income.netIncome": { sika: 20_107, manual: 20_500, detectedAt: NOW } },
    updatedAt: NOW,
  };
}

describe("Grids (D2, D19)", () => {
  it("labels the revenue as PNB for banks only, and adds each grid's own fields", () => {
    expect(gridFieldGroups("Services Financiers")[0].fields[0].label).toMatch(/PNB/);
    expect(gridFieldGroups("Télécommunications")[0].fields[0].label).toBe("Chiffre d'affaires");
    expect(gridFieldPaths("Services Financiers").has("sector.costOfRisk")).toBe(true);
    expect(gridFieldPaths("Télécommunications").has("sector.costOfRisk")).toBe(false);
    expect(gridFieldPaths("Télécommunications").has("sector.subscribers")).toBe(true);
    expect(gridFieldPaths("Énergie").has("balance.totalAssets")).toBe(true);
  });
});

describe("Manual entry validation", () => {
  const valid = { year: 2025, period: "FY", scope: "consolidated", values: { "income.revenue": 51_300 } };

  it("accepts a closed period of the stock's grid", () => {
    const result = validateManualPeriod({ ...valid, documentUrl: "https://www.boabenin.com/rapport-2025.pdf" }, "Services Financiers", TODAY);
    expect(result).toMatchObject({ ok: true, value: { year: 2025, period: "FY", values: { "income.revenue": 51_300 } } });
  });

  it.each([
    [{ ...valid, values: { "sector.subscribers": 1 } }, /Champ inconnu/],
    [{ ...valid, year: 2026, period: "FY" }, /pas encore close/],
    [{ ...valid, year: 2026, period: "Q3" }, null],
    [{ ...valid, scope: "unknown" }, /Périmètre/],
    [{ ...valid, documentUrl: "http://example.com/a.pdf" }, /https/],
    [{ ...valid, values: { "income.revenue": "51300" } }, /Montant invalide/],
    [{ ...valid, values: { "income.revenue": Number.POSITIVE_INFINITY } }, /Montant invalide/],
    [{ ...valid, period: "H2" }, /Période/],
    [null, /Saisie invalide/],
  ])("rejects or accepts %#", (body, error) => {
    const result = validateManualPeriod(body, "Services Financiers", TODAY);
    if (error === null) expect(result.ok).toBe(true);
    else expect(result).toMatchObject({ ok: false, message: expect.stringMatching(error) });
  });

  it("validates corporate actions", () => {
    const symbols = ["SNTS", "BOAB"];
    expect(validateCorporateActionRequest({ kind: "add", symbol: "snts", date: "2026-10-26", factor: 10, label: "Split" }, symbols)).toMatchObject({
      ok: true,
      value: { kind: "add", action: { symbol: "SNTS", factor: 10 } },
    });
    expect(validateCorporateActionRequest({ kind: "add", symbol: "SNTS", date: "2026-02-30", factor: 10, label: "x" }, symbols).ok).toBe(false);
    expect(validateCorporateActionRequest({ kind: "add", symbol: "SNTS", date: "2026-10-26", factor: 1, label: "x" }, symbols).ok).toBe(false);
    expect(validateCorporateActionRequest({ kind: "add", symbol: "ZZZZ", date: "2026-10-26", factor: 10, label: "x" }, symbols).ok).toBe(false);
    expect(validateCorporateActionRequest({ kind: "remove", symbol: "BOAB", date: "2024-11-01" }, symbols).ok).toBe(true);
  });

  it("refuses a corporate action that is not effective yet, but keeps past ones", () => {
    const symbols = ["SNTS"];
    const future = { kind: "add", symbol: "SNTS", date: "2026-12-10", factor: 10, label: "Split annoncé" };
    expect(validateCorporateActionRequest(future, symbols, TODAY)).toMatchObject({ ok: false, message: expect.stringMatching(/future/) });
    expect(validateCorporateActionRequest({ ...future, date: TODAY }, symbols, TODAY).ok).toBe(true);
    expect(validateCorporateActionRequest({ ...future, date: "2026-10-26" }, symbols, TODAY).ok).toBe(true);
    // Removing a wrongly dated action stays possible.
    expect(validateCorporateActionRequest({ kind: "remove", symbol: "SNTS", date: "2026-12-10" }, symbols, TODAY).ok).toBe(true);
  });
});

describe("Manual entry application (D11, D18)", () => {
  it("turns the edited fields into manual values, drops their gap and journals each change", () => {
    const result = applyManualPeriod(
      [sikaPeriod()],
      { year: 2025, period: "FY", scope: "standalone", values: { "income.netIncome": 20_500, "income.revenue": 51_274 } },
      "BOAB",
      NOW
    );
    if (!result.ok) throw new Error(result.message);
    const period = result.value.period;
    expect(period.income.netIncome).toBe(20_500);
    expect(period.fieldSources).toMatchObject({ "income.netIncome": "manual", "income.revenue": "manual", "perShare.eps": "sika" });
    expect(period.discrepancies).toBeUndefined();
    expect(result.value.audit.map((e) => [e.path, e.before, e.after])).toEqual([
      ["financials.2025.FY.scope", "unknown", "standalone"],
      ["financials.2025.FY.income.netIncome", 20_107, 20_500],
      ["financials.2025.FY.income.revenue#source", "sika", "manual"],
    ]);
  });

  it("confirms a Sika per-share amount on the period's share base, so it is adjusted only once", () => {
    const split = [{ symbol: "BOAB", date: "2026-10-26", factor: 10, label: "Test" }];
    const result = applyManualPeriod(
      [sikaPeriod()],
      { year: 2025, period: "FY", scope: "consolidated", values: { "perShare.dps": 585 } },
      "BOAB",
      NOW,
      split
    );
    if (!result.ok) throw new Error(result.message);
    expect(result.value.period.perShare.dps).toBe(5850);
    expect(result.value.period.fieldSources["perShare.dps"]).toBe("manual");
    expect(adjustFinancialPeriod(result.value.period, "BOAB", split).perShare.dps).toBe(585);
    expect(result.value.audit.map((e) => [e.path, e.before, e.after])).toContainEqual(["financials.2025.FY.perShare.dps", 585, 5850]);
  });

  it("clears a manual value with null, so the Sika import can fill it again", () => {
    const first = applyManualPeriod([], { year: 2024, period: "H1", scope: "consolidated", values: { "balance.cash": 1200 } }, "BOAB", NOW);
    if (!first.ok) throw new Error(first.message);
    expect(first.value.period.balance?.totalAssets).toBeNull();
    const second = applyManualPeriod(first.value.financials, { year: 2024, period: "H1", scope: "consolidated", values: { "balance.cash": null } }, "BOAB", NOW);
    if (!second.ok) throw new Error(second.message);
    expect(second.value.period.balance?.cash).toBeNull();
    expect(second.value.period.fieldSources["balance.cash"]).toBeUndefined();
    expect(second.value.audit).toEqual([{ at: NOW, symbol: "BOAB", path: "financials.2024.H1.balance.cash", before: 1200, after: null }]);
  });

  it("refuses an unbalanced balance sheet (tolerance 1 %)", () => {
    const input = { year: 2025, period: "FY" as const, scope: "consolidated" as const, values: { "balance.totalAssets": 1000, "balance.totalLiabilities": 1020 } };
    expect(applyManualPeriod([], input, "BOAB", NOW)).toMatchObject({ ok: false, message: expect.stringMatching(/déséquilibré/) });
    const balanced = { ...input, values: { "balance.totalAssets": 1000, "balance.totalLiabilities": 1005 } };
    expect(applyManualPeriod([], balanced, "BOAB", NOW).ok).toBe(true);
  });
});

/** Minimal Vercel-like response capturing status and JSON body. */
function fakeResponse() {
  const res = {
    statusCode: 0,
    body: undefined as unknown,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    setHeader() {
      return res;
    },
  };
  return res;
}

let ipCounter = 0;

describe("Operator routes", () => {
  type Adapters = typeof import("../lib/brvm/adapters");
  type Store = typeof import("../lib/brvm/store");
  let adapters: Adapters;
  let store: Store;

  /** Calls a route through its Vercel handler. */
  async function call(path: string, req: Partial<AdapterRequest> & { token?: string }) {
    ipCounter += 1;
    const res = fakeResponse();
    const headers: Record<string, string> = { "x-vercel-forwarded-for": `198.51.100.${ipCounter}` };
    if (req.token) headers.authorization = `Bearer ${req.token}`;
    await adapters.toVercelHandler(path)({ method: "GET", query: {}, ...req, headers }, res);
    return res as { statusCode: number; body: Record<string, unknown> };
  }

  beforeEach(async () => {
    vi.stubEnv("ADMIN_TOKEN", ADMIN);
    for (const name of ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN", "KV_REST_API_URL", "KV_REST_API_TOKEN"]) {
      vi.stubEnv(name, "");
    }
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();
    adapters = await import("../lib/brvm/adapters");
    store = await import("../lib/brvm/store");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const entry = { year: 2024, period: "FY", scope: "consolidated", values: { "perShare.dps": 1655, "income.revenue": 1_776_443 } };

  it("refuses a manual entry without the operator token", async () => {
    const res = await call("/api/brvm30/fundamentals/:symbol", { method: "POST", query: { symbol: "SNTS" }, body: entry });
    expect(res.statusCode).toBe(401);
    expect((await store.getStockFundamentals("SNTS")).financials).toBeUndefined();
  });

  it("writes an entry, serves it adjusted once the split is recorded, and journals both", async () => {
    const saved = await call("/api/brvm30/fundamentals/:symbol", { method: "POST", query: { symbol: "SNTS" }, body: entry, token: ADMIN });
    expect(saved.statusCode).toBe(200);
    expect(saved.body.message).toBe("3 modification(s) enregistrée(s).");

    const action = { kind: "add", symbol: "SNTS", date: "2026-10-26", factor: 10, label: "Fractionnement 10 pour 1" };
    expect((await call("/api/brvm30/corporate-actions", { method: "POST", body: action, token: ADMIN })).statusCode).toBe(200);
    expect((await call("/api/brvm30/corporate-actions", { method: "POST", body: action, token: ADMIN })).statusCode).toBe(409);

    const read = await call("/api/brvm30/fundamentals/:symbol", { query: { symbol: "SNTS" } });
    const body = read.body as unknown as FundamentalsResponse;
    expect(body.financials[0].perShare.dps).toBe(165.5);
    expect(body.financials[0].storedPerShare.dps).toBe(1655);

    const journal = await call("/api/brvm30/audit/:symbol", { query: { symbol: "SNTS" }, token: ADMIN });
    const entries = journal.body.entries as AuditEntry[];
    expect(entries.map((e) => e.path)).toEqual([
      "corporateActions.2026-10-26",
      "financials.2024.FY.income.revenue",
      "financials.2024.FY.perShare.dps",
      "financials.2024.FY.scope",
    ]);
    expect((await call("/api/brvm30/audit/:symbol", { query: { symbol: "SNTS" } })).statusCode).toBe(401);

    const removed = await call("/api/brvm30/corporate-actions", {
      method: "POST",
      body: { kind: "remove", symbol: "SNTS", date: "2026-10-26" },
      token: ADMIN,
    });
    expect(removed.statusCode).toBe(200);
    expect(await store.getCorporateActions()).toEqual([]);
  });

  it("answers 400 for an invalid entry and 404 for an unknown stock", async () => {
    const bad = await call("/api/brvm30/fundamentals/:symbol", {
      method: "POST",
      query: { symbol: "SNTS" },
      body: { ...entry, values: { "sector.costOfRisk": 1 } },
      token: ADMIN,
    });
    expect(bad.statusCode).toBe(400);
    const unknown = await call("/api/brvm30/fundamentals/:symbol", { method: "POST", query: { symbol: "ZZZZ" }, body: entry, token: ADMIN });
    expect(unknown.statusCode).toBe(404);
  });

  it("keeps the fundamentals of a stock that leaves the index, and drops its market data", async () => {
    await call("/api/brvm30/fundamentals/:symbol", { method: "POST", query: { symbol: "SNTS" }, body: entry, token: ADMIN });
    const state = await store.getState();
    await store.withStateLock("composition", () =>
      store.saveState({ ...state, compositionVersion: "999-2026", lastAnalyzedAvisUrl: "https://www.brvm.org/a.pdf", stocks: state.stocks.filter((s) => s.symbol !== "SNTS") })
    );
    expect((await store.getState()).stocks.some((s) => s.symbol === "SNTS")).toBe(false);
    expect((await store.getStockFundamentals("SNTS")).financials?.[0].perShare.dps).toBe(1655);
  });
});
