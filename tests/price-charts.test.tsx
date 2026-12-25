import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { FundamentalsResponse, PricePoint, StockData } from "../lib/brvm/types";
import { comparableSessions } from "../src/components/ComparisonChart";
import { LineChart } from "../src/components/chart/LineChart";
import { mapColor, MarketMap } from "../src/components/MarketMap";
import { HistorySection, historyRows } from "../src/components/stock/HistorySection";
import { nearestIndex, niceTicks } from "../src/utils/chartScale";
import { squarify } from "../src/utils/treemap";

afterEach(cleanup);

/** Closes every third day from 2025-11-01 to 2026-12-24, rising by 1 FCFA. */
const POINTS: PricePoint[] = Array.from({ length: 140 }, (_, i) => [
  new Date(Date.parse("2025-11-01") + i * 3 * 86_400_000).toISOString().slice(0, 10),
  1000 + i,
  10,
]);

describe("Chart scales", () => {
  it("gives round ticks and the nearest date", () => {
    expect(niceTicks(0, 100)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(5, 5)).toEqual([5]);
    expect(nearestIndex([0, 10, 20], 14)).toBe(1);
    expect(nearestIndex([0, 10, 20], 99)).toBe(2);
    expect(nearestIndex([0, 10, 20], -5)).toBe(0);
  });
});

describe("LineChart", () => {
  it("reads the values with the arrow keys", () => {
    const { getByRole } = render(
      <LineChart
        label="Cours"
        series={[{ id: "A", label: "A", color: "red", points: [{ date: "2026-12-23", value: 100 }, { date: "2026-12-24", value: 110 }] }]}
        formatValue={(v) => `${v} FCFA`}
        markers={[{ date: "2026-12-23", text: "Dividende détaché : 5 FCFA net" }]}
      />
    );
    const chart = getByRole("group", { name: /Cours/ });
    fireEvent.keyDown(chart, { key: "End" });
    expect(getByRole("status").textContent).toContain("24/12/2026110 FCFA");
    fireEvent.keyDown(chart, { key: "ArrowLeft" });
    expect(getByRole("status").textContent).toContain("100 FCFA");
    expect(getByRole("status").textContent).toContain("Dividende détaché");
    fireEvent.keyDown(chart, { key: "Escape" });
    expect(getByRole("status").textContent).toBe("");
  });
});

describe("Comparable sessions", () => {
  it("starts every line on the same date and names the histories that are too short", () => {
    const { start, aligned, missing } = comparableSessions({ A: POINTS, B: POINTS.filter((_, i) => i % 2 === 0), C: POINTS.slice(-3) }, "y1");
    expect(missing).toEqual(["C"]);
    expect(aligned.A[0][0]).toBe(start);
    expect(aligned.B[0][0]).toBe(start);
  });

  it("leaves out a stock without any history", () => {
    expect(comparableSessions({ A: POINTS, B: [] }, "all").missing).toEqual(["B"]);
  });
});

describe("HistorySection", () => {
  const data = {
    symbol: "SNTS",
    dividendEvents: [{ exDate: "2026-06-01", amount: 50, basis: "net", netAdjustedAmount: 50, adjustmentFactor: 1 }],
  } as unknown as FundamentalsResponse;
  const answer = (points: PricePoint[]) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ success: true, symbol: "SNTS", points, risk: null }))));
  beforeEach(() => answer(POINTS));
  afterEach(() => vi.unstubAllGlobals());

  it("shows one year by default and disables the ranges not covered", async () => {
    const { findByRole, getByRole, getByText } = render(<HistorySection data={data} />);
    const oneYear = await findByRole("button", { name: "1 an" });
    expect(oneYear.getAttribute("aria-pressed")).toBe("true");
    expect((getByRole("button", { name: "5 ans" }) as HTMLButtonElement).disabled).toBe(true);
    expect(getByText("1 dividende net, même période")).toBeTruthy();
  });

  it("explains an empty history instead of drawing it", async () => {
    answer([]);
    const { findByText, queryByRole } = render(<HistorySection data={data} />);
    expect(await findByText(/Pas encore d'historique/)).toBeTruthy();
    expect(queryByRole("button", { name: "1 an" })).toBeNull();
  });

  it("reports a failed load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const { getByRole } = render(<HistorySection data={data} />);
    await waitFor(() => expect(getByRole("status").textContent).toContain("indisponible"));
  });

  it("keeps the last session of each month in a long table", () => {
    const rows = historyRows(POINTS);
    expect(rows).toHaveLength(new Set(POINTS.map(([d]) => d.slice(0, 7))).size);
    expect(rows[0]).toEqual(POINTS[POINTS.length - 1]);
    expect(historyRows(POINTS.slice(0, 5))).toHaveLength(5);
  });
});

describe("Market map", () => {
  it("gives each item an area proportional to its size, inside the frame", () => {
    const cells = squarify([6, 6, 4, 3, 2, 2, 1, 0], (n) => n, 600, 400);
    expect(cells).toHaveLength(7);
    for (const c of cells) {
      expect(c.width * c.height).toBeCloseTo((c.item / 24) * 240_000);
      expect(c.x + c.width).toBeLessThanOrEqual(600.001);
      expect(c.y + c.height).toBeLessThanOrEqual(400.001);
    }
  });

  it("says how many stocks have no known market cap", () => {
    const stock = (symbol: string, marketCap: number | null) => ({ symbol, name: symbol, variation: 1.5, marketCap }) as unknown as StockData;
    const onSelectStock = vi.fn();
    const { getByRole, getByText } = render(<MarketMap stocks={[stock("SNTS", 400_000), stock("NONE", null)]} onSelectStock={onSelectStock} />);
    expect(getByText(/1 titre sans capitalisation connue/)).toBeTruthy();
    fireEvent.click(getByRole("button", { name: /SNTS.*\+1,50 %/ }));
    expect(onSelectStock).toHaveBeenCalledOnce();
  });

  it("does not color an unknown change", () => {
    expect(mapColor(null, 5)).toBe("var(--map-none)");
    expect(mapColor(-10, 5)).toContain("--map-down) 100%");
  });
});
