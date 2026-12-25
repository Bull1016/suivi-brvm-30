import React from "react";
import type { StockData } from "@/lib/brvm/types";
import { useElementWidth } from "../hooks/useElementWidth";
import { formatPercent } from "../utils/formatters";
import { formatWithUnit } from "../utils/fundamentalsFormat";
import { TABLE_PERIODS, type TablePeriod } from "../utils/performance";
import { squarify } from "../utils/treemap";

/** Period of the colors: the last session, or a period of the table. */
type MapPeriod = "session" | TablePeriod;

/** Change giving the full color, per period: a week and five years are not read on one scale. */
const FULL_COLOR_AT: Record<MapPeriod, number> = { session: 5, w1: 8, m1: 15, ytd: 40, y1: 40, y5: 120 };

/** Background of a cell: neutral at 0, then green or red with the size of the change. */
export function mapColor(change: number | null, fullAt: number): string {
  if (change === null) return "var(--map-none)";
  const share = Math.round(Math.min(1, Math.abs(change) / fullAt) * 100);
  return `color-mix(in srgb, var(${change >= 0 ? "--map-up" : "--map-down"}) ${share}%, var(--map-mid))`;
}

/**
 * Market map (FEAT-06): area = market capitalization, color = change over a period. The sign
 * is always written, so the color is never the only clue; the table below gives every value.
 */
export const MarketMap: React.FC<{ stocks: StockData[]; onSelectStock: (stock: StockData) => void }> = ({ stocks, onSelectStock }) => {
  const [period, setPeriod] = React.useState<MapPeriod>("session");
  const { ref, width } = useElementWidth<HTMLDivElement>(900);
  const height = Math.round(Math.max(320, Math.min(460, width * 0.5)));
  const cells = React.useMemo(() => squarify(stocks, (s) => s.marketCap ?? 0, width, height), [stocks, width, height]);
  const leftOut = stocks.length - cells.length;
  const change = (stock: StockData) => (period === "session" ? stock.variation : (stock.performances?.[period] ?? null));

  return (
    <div className="space-y-3 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="map-period">Couleur :</label>
        <select
          id="map-period"
          value={period}
          onChange={(e) => setPeriod(e.target.value as MapPeriod)}
          className="h-11 bg-white border-2 border-ink font-bold px-2 cursor-pointer"
        >
          <option value="session">Variation de la séance</option>
          {TABLE_PERIODS.map((p) => (
            <option key={p.id} value={p.id}>
              Performance, {p.label.toLowerCase()}
            </option>
          ))}
        </select>
      </div>
      <div ref={ref}>
        {cells.length === 0 ? (
          <p>Capitalisations pas encore connues : elles arrivent avec la synchronisation des dividendes de chaque titre.</p>
        ) : (
          <div className="relative" style={{ height }}>
            {cells.map(({ item, x, y, width: w, height: h }) => {
              const value = change(item);
              const text = value === null ? "—" : formatPercent(value);
              return (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => onSelectStock(item)}
                  aria-label={`${item.name} (${item.symbol}) : ${value === null ? "inconnu" : text}, capitalisation ${formatWithUnit(item.marketCap, "MFCFA")}`}
                  title={`${item.name}\n${text}\nCapitalisation : ${formatWithUnit(item.marketCap, "MFCFA")}`}
                  className="absolute overflow-hidden border border-white p-1 text-left text-ink leading-tight cursor-pointer hover:outline-2 hover:-outline-offset-2 hover:outline-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink"
                  style={{ left: x, top: y, width: w, height: h, background: mapColor(value, FULL_COLOR_AT[period]) }}
                >
                  {w >= 40 && h >= 18 && <span className="block font-bold">{item.symbol}</span>}
                  {w >= 58 && h >= 36 && <span className="block tabular-nums">{text}</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
      {cells.length > 0 && (
        <p className="text-ink/80">
          Surface : capitalisation. Couleur : du rouge (baisse) au vert (hausse), pleine à partir de ±{FULL_COLOR_AT[period]} %.
          {leftOut > 0 && ` ${leftOut} titre${leftOut > 1 ? "s" : ""} sans capitalisation connue, non affiché${leftOut > 1 ? "s" : ""}.`}
        </p>
      )}
    </div>
  );
};
