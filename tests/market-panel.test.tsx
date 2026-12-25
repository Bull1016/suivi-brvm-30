import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import type { StockData } from "../lib/brvm/types";
import { GlossaryHint } from "../src/components/GlossaryHint";
import { MarketMovers, marketMovers } from "../src/components/MarketMovers";
import { StocksTable } from "../src/components/StocksTable";
import { FAVORITES_STORAGE_KEY, useFavorites } from "../src/hooks/useFavorites";
import { parseTableFilters, serializeTableFilters } from "../src/utils/filterUrl";
import { formatYield } from "../src/utils/formatters";
import { isMarketOpen } from "../src/utils/marketStatus";

function stock(symbol: string, overrides: Partial<StockData> = {}): StockData {
  return {
    symbol, name: `Société ${symbol}`, country: "ci", sector: "Industriels", currentPrice: 1000, high: 1000, low: 1000,
    variation: 0, dividends: [], streak: 0, latestDividend: 0, dividendYield: null, lastUpdated: "", source: "scraped", ...overrides,
  };
}

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe("Market movers", () => {
  const stocks = [
    stock("UP1", { variation: 1 }), stock("UP5", { variation: 5 }), stock("DN2", { variation: -2, dividendYield: 8, latestDividend: 80, latestDividendYear: 2025 }),
    stock("FLAT"), stock("NONE", { variation: null, currentPrice: null, source: "pending" }),
  ];

  it("lists only real rises and falls, and leaves unquoted stocks out of the breadth", () => {
    const movers = marketMovers(stocks);
    expect(movers.gainers.map((s) => s.symbol)).toEqual(["UP5", "UP1"]);
    expect(movers.losers.map((s) => s.symbol)).toEqual(["DN2"]);
    expect(movers.yields.map((s) => s.symbol)).toEqual(["DN2"]);
    expect([movers.up, movers.down, movers.unchanged]).toEqual([2, 1, 1]);
  });

  it("opens the stock that is clicked", () => {
    const onSelectStock = vi.fn();
    const { getByRole } = render(<MarketMovers stocks={stocks} onSelectStock={onSelectStock} />);
    fireEvent.click(getByRole("button", { name: /UP5/ }));
    expect(onSelectStock).toHaveBeenCalledExactlyOnceWith(stocks[1]);
  });
});

describe("Favorites (FEAT-01)", () => {
  it("are kept in the browser and survive unreadable content", () => {
    const { result, unmount } = renderHook(() => useFavorites());
    act(() => result.current.toggleFavorite("SNTS"));
    act(() => result.current.toggleFavorite("ORAC"));
    act(() => result.current.toggleFavorite("SNTS"));
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe('["ORAC"]');
    unmount();
    expect(renderHook(() => useFavorites()).result.current.favorites).toEqual(["ORAC"]);

    window.localStorage.setItem(FAVORITES_STORAGE_KEY, "{broken");
    expect(renderHook(() => useFavorites()).result.current.favorites).toEqual([]);
  });

  it("the star does not open the stock", () => {
    const onSelectStock = vi.fn();
    const onToggleFavorite = vi.fn();
    const { getAllByRole } = render(
      <StocksTable stocks={[stock("SNTS")]} selectedStock={null} onSelectStock={onSelectStock} favorites={["SNTS"]} performancePeriod="ytd"
        onToggleFavorite={onToggleFavorite} sortField="" sortDirection="asc" onSort={vi.fn()} error={null} />
    );
    const stars = getAllByRole("button", { name: "SNTS dans mes titres" });
    // One in the mobile card, one in the desktop row.
    expect(stars).toHaveLength(2);
    for (const star of stars) {
      expect(star.getAttribute("aria-pressed")).toBe("true");
      expect(star.parentElement!.closest('[role="button"]')).toBeNull();
      fireEvent.click(star);
    }
    expect(onToggleFavorite).toHaveBeenCalledTimes(2);
    expect(onSelectStock).not.toHaveBeenCalled();
  });
});

describe("Filters in the URL (FEAT-04)", () => {
  it("round-trips every filter", () => {
    const query = "?q=boa&pays=bj&secteur=Services+Financiers&dividende=regulier&min=2500&max=10000&tri=rendement&ordre=asc&perf=1a";
    expect(serializeTableFilters(parseTableFilters(query))).toBe(query);
    expect(serializeTableFilters(parseTableFilters(""))).toBe("");
  });

  it("ignores unknown or malformed values", () => {
    const query = "?pays=constructor&secteur=toString&dividende=x&min=-5&max=1e9&tri=__proto__&ordre=up";
    expect(parseTableFilters(query)).toEqual(parseTableFilters(""));
  });
});

describe("Market hours", () => {
  it.each([
    ["2026-12-24T09:00:00Z", true],
    ["2026-12-24T14:59:00Z", true],
    ["2026-12-24T15:00:00Z", false],
    ["2026-12-24T08:59:00Z", false],
    ["2026-12-25T10:00:00Z", false], // Christmas
    ["2026-12-26T10:00:00Z", false], // Saturday
    ["2026-04-06T10:00:00Z", false], // Easter Monday
    ["2026-05-14T10:00:00Z", false], // Ascension
    ["2026-05-25T10:00:00Z", false], // Whit Monday
  ])("%s → %s", (date, expected) => expect(isMarketOpen(new Date(date))).toBe(expected));
});

describe("GlossaryHint", () => {
  it("shows the definition on demand and closes on Escape", () => {
    const { getByRole, queryByText } = render(<GlossaryHint id="per" />);
    const button = getByRole("button", { name: "Définition : PER" });
    expect(queryByText(/Cours ÷ bénéfice/)).toBeNull();
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(queryByText(/Cours ÷ bénéfice/)).toBeTruthy();
    fireEvent.keyDown(button, { key: "Escape" });
    expect(queryByText(/Cours ÷ bénéfice/)).toBeNull();
  });

  it("renders nothing for a term without definition", () => {
    expect(render(<GlossaryHint id="toString" />).container.innerHTML).toBe("");
  });
});

it("formats a yield, unknown as a dash", () => {
  expect(formatYield(6.354)).toBe("6,35 %");
  expect(formatYield(null)).toBe("—");
});
