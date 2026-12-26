import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, within } from "@testing-library/react";
import vercel from "../vercel.json";
import { planErrors, type PlanInput } from "../src/components/simulator/PlanForm";
import { reliability } from "../src/components/simulator/ScenariosSection";
import { SimulatorPage } from "../src/components/simulator/SimulatorPage";
import { resolveRoute, simulatedSymbols, simulatorUrl } from "../src/utils/route";

/** Closes on the first of each month from January 2023, rising by 10 FCFA a month. */
const history = Array.from({ length: 37 }, (_, i) => [new Date(Date.UTC(2023, i, 1)).toISOString().slice(0, 10), 1000 + 10 * i, 5]);
const stock = (symbol: string, name: string) => ({ symbol, name, country: "ci", sector: "Énergie", currentPrice: 1360, dividends: [] });
let events: Record<string, unknown[]>;

beforeEach(() => {
  events = { AAA: [{ exDate: "2024-06-01", netAdjustedAmount: 50 }], BBB: [{ exDate: "2024-06-01", netAdjustedAmount: 50, basisUnverified: true }] };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/stocks")) return new Response(JSON.stringify({ success: true, stocks: [stock("AAA", "Alpha"), stock("BBB", "Bêta")] }));
    if (url.includes("view=market")) {
      return new Response(JSON.stringify({ success: true, stocks: Object.entries(events).map(([symbol, dividendEvents]) => ({ symbol, dividendEvents, ratios: {}, latestYear: 2025, completeness: 50 })) }));
    }
    return new Response(JSON.stringify({ success: true, symbol: "X", points: history, risk: null }));
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("Simulator page", () => {
  it("simulates the stock of the link, with its dividends and scenarios", async () => {
    window.history.replaceState(null, "", "/simulateur?titres=aaa");
    const { findByRole, getByRole } = render(<SimulatorPage />);
    const replay = within(await findByRole("region", { name: "Rejeu du passé" }));
    // 500 shares at 1 000, dividend 25 000 reinvested at 1 170 (21 shares), last close 1 360.
    expect(replay.getByText("708 990 FCFA".replace(" ", "\u202f"), { exact: false, collapseWhitespace: false })).toBeTruthy();
    expect(replay.getByText(/521 AAA/)).toBeTruthy();
    const scenarios = within(getByRole("region", { name: /un autre moment/ }));
    expect(scenarios.getByRole("table").textContent).toMatch(/Favorable.*Médian.*Défavorable/s);
    fireEvent.click(scenarios.getByRole("button", { name: "3 ans" }));
    expect(scenarios.getByText(/Seulement 1 période de 3 ans/)).toBeTruthy();
  });

  it("starts by default with the BRVM 30, or with the stock when it is more recent", async () => {
    vi.mocked(fetch).mockImplementation(async (url) => {
      const isIndex = String(url).includes("/BRVM30");
      if (String(url).includes("view=history")) return new Response(JSON.stringify({ success: true, symbol: "X", points: isIndex ? history.slice(6) : history, risk: null }));
      return new Response(JSON.stringify({ success: true, stocks: [] }));
    });
    window.history.replaceState(null, "", "/simulateur?titres=AAA");
    const { findByLabelText, queryByText } = render(<SimulatorPage />);
    expect(((await findByLabelText("Début du placement")) as HTMLInputElement).value).toBe("2023-07-01");
    expect(queryByText("indice non disponible à cette date")).toBeNull();
  });

  it("says when the dividends of a stock are left out", async () => {
    window.history.replaceState(null, "", "/simulateur?titres=BBB");
    const { findByText } = render(<SimulatorPage />);
    expect(await findByText("Dividendes non comptés pour BBB")).toBeTruthy();
  });

  it("asks for a stock, shares the payments, and blocks an invalid plan", async () => {
    const { findByRole, getByLabelText, getByRole, getByText, queryByRole } = render(<SimulatorPage />);
    expect(getByText("Ajoutez un titre pour lancer la simulation.")).toBeTruthy();
    await findByRole("option", { name: "Alpha (AAA)" });
    fireEvent.change(getByLabelText(/^Titres/), { target: { value: "AAA" } });
    fireEvent.change(getByLabelText(/^Titres/), { target: { value: "BBB" } });
    expect((getByLabelText("Part de AAA en %") as HTMLInputElement).value).toBe("50");
    await findByRole("region", { name: "Rejeu du passé" });
    fireEvent.change(getByLabelText("Part de AAA en %"), { target: { value: "80" } });
    expect(getByRole("alert").textContent).toContain("100 %");
    expect(queryByRole("region", { name: "Rejeu du passé" })).toBeNull();
  });
});

describe("Plan checks", () => {
  const plan: PlanInput = { stocks: [{ symbol: "A", weight: "100" }], initial: "500 000", monthly: "", fee: "1,2", reinvest: true };
  it("accepts French amounts and refuses the rest", () => {
    expect(planErrors(plan)).toEqual([]);
    expect(planErrors({ ...plan, initial: "abc" })).toHaveLength(1);
    expect(planErrors({ ...plan, initial: "-5" })).toHaveLength(1);
    expect(planErrors({ ...plan, initial: "0" })[0]).toContain("Indiquez un montant");
    expect(planErrors({ ...plan, fee: "50" })).toHaveLength(1);
    expect(planErrors({ ...plan, stocks: [{ symbol: "A", weight: "0" }] })).toHaveLength(1);
  });
});

describe("Address of the simulator", () => {
  it("resolves on both servers and carries the stocks", () => {
    expect(resolveRoute("/simulateur/")).toEqual({ page: "simulator" });
    expect(vercel.rewrites.some((r) => r.source === "/simulateur")).toBe(true);
    expect(simulatorUrl(["SNTS", "BOAB"])).toBe("/simulateur?titres=SNTS,BOAB");
    expect(simulatedSymbols("?titres=snts,SNTS,,<x>,BOAB")).toEqual(["SNTS", "BOAB"]);
  });
  it("grades the reliability on distinct periods", () => {
    expect([1, 2, 3, 4].map(reliability)).toEqual(["faible", "limitée", "limitée", "correcte"]);
  });
});
