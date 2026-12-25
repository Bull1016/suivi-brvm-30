import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import { StockDetailDrawer } from "../src/components/StockDetailDrawer";
import type { BulletinSource, StockData } from "../lib/brvm/types";

const STOCK: StockData = {
  symbol: "SNTS",
  name: "Sonatel",
  country: "sn",
  sector: "Télécommunications",
  currentPrice: 25000,
  high: 25100,
  low: 24900,
  variation: 0.5,
  dividends: [],
  streak: 0,
  dividendStatus: "aucun",
  latestDividend: null,
  lastUpdated: "2026-12-01T01:00:00.000Z",
  source: "scraped",
};

/** Renders the open drawer with the given description props. */
function renderDrawer(description: string | null, sources: BulletinSource[], extra: Partial<React.ComponentProps<typeof StockDetailDrawer>> = {}) {
  return render(
    <StockDetailDrawer
      selectedStock={STOCK}
      onClose={() => undefined}
      companyDescription={description}
      companyDescriptionSources={sources}
      isFetchingDescription={false}
      isUpdatingDividends={false}
      dividendUpdateMsg={null}
      onSyncDividends={() => undefined}
      lastYear={2025}
      isCompared={false}
      isComparisonFull={false}
      onToggleCompare={() => undefined}
      isFavorite={false}
      onToggleFavorite={vi.fn()}
      {...extra}
    />
  );
}

beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Company description in the drawer (audit M-06)", () => {
  it("lists the sources as external links next to the AI notice", () => {
    const sources = [
      { title: "Sonatel", uri: "https://www.sonatel.sn" },
      { title: "Wikipédia", uri: "https://fr.wikipedia.org/wiki/Sonatel" },
    ];
    const { getByText, getByRole } = renderDrawer("Opérateur de télécommunications.", sources);

    expect(getByText("Opérateur de télécommunications.")).toBeTruthy();
    expect(getByText("Généré par IA — peut contenir des erreurs")).toBeTruthy();
    const links = within(getByRole("list", { name: "Sources de la description" })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(sources.map((s) => s.uri));
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });

  it("shows 'no description' when there is no sourced description", () => {
    const { getByText, queryByText, queryByRole } = renderDrawer(null, []);
    expect(getByText("Aucune description disponible pour cette entreprise.")).toBeTruthy();
    expect(queryByText("Généré par IA — peut contenir des erreurs")).toBeNull();
    expect(queryByRole("list", { name: "Sources de la description" })).toBeNull();
  });
});

describe("Description origin (Tonen comment: description from Sika)", () => {
  it("labels a Sika presentation as such, without the AI warning", () => {
    const sika = [{ title: "Sika Finance — fiche société", uri: "https://www.sikafinance.com/marches/societe/SNTS.sn" }];
    const { getByText, queryByText } = renderDrawer("Présentation de Sonatel.", sika, { companyDescriptionOrigin: "sika" });
    expect(getByText("Présentation Sika Finance")).toBeTruthy();
    expect(queryByText(/Généré par IA/)).toBeNull();
    cleanup();
    expect(renderDrawer("Texte IA.", sika).getByText(/Généré par IA/)).toBeTruthy();
  });
});
