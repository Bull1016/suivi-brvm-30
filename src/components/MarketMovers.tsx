import React from "react";
import type { StockData } from "@/lib/brvm/types";
import { formatPrice, formatVariation, formatYield } from "../utils/formatters";
import { compareStocks } from "../hooks/useStockFilters";
import { GlossaryHint } from "./GlossaryHint";
import { MarketMap } from "./MarketMap";

/** Number of stocks in each list. */
const LIST_SIZE = 3;

/** Lists of the market panel: best rises, falls and yields, with the market breadth. */
export function marketMovers(stocks: StockData[]) {
  const top = (field: "variation" | "dividendYield", direction: "asc" | "desc", keep: (stock: StockData) => boolean) =>
    stocks.filter(keep).sort((a, b) => compareStocks(a, b, field, direction)).slice(0, LIST_SIZE);
  const quoted = stocks.filter((s) => s.variation !== null);
  return {
    gainers: top("variation", "desc", (s) => (s.variation ?? 0) > 0),
    losers: top("variation", "asc", (s) => (s.variation ?? 0) < 0),
    yields: top("dividendYield", "desc", (s) => (s.dividendYield ?? 0) > 0),
    up: quoted.filter((s) => s.variation! > 0).length,
    down: quoted.filter((s) => s.variation! < 0).length,
    unchanged: quoted.filter((s) => s.variation === 0).length,
  };
}

interface MoverListProps {
  title: string;
  hint?: string;
  stocks: StockData[];
  empty: string;
  value: (stock: StockData) => string;
  detail: (stock: StockData) => string;
  valueClassName: string;
  onSelectStock: (stock: StockData) => void;
}

const MoverList: React.FC<MoverListProps> = ({ title, hint, stocks, empty, value, detail, valueClassName, onSelectStock }) => (
  <div className="p-3 sm:p-4">
    <h3 className="font-bold uppercase tracking-wider text-ink/80">
      {title}
      {hint && <GlossaryHint id={hint} />}
    </h3>
    {stocks.length === 0 ? (
      <p className="py-3 text-ink/70">{empty}</p>
    ) : (
      <ol className="mt-1 divide-y divide-ink/10">
        {stocks.map((stock) => (
          <li key={stock.symbol}>
            <button
              type="button"
              onClick={() => onSelectStock(stock)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 px-1 text-left hover:bg-ink/5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <span className="min-w-0">
                <span className="font-bold text-ink">{stock.symbol}</span>
                <span className="block truncate text-ink/70">{detail(stock)}</span>
              </span>
              <span className={`shrink-0 font-bold tabular-nums ${valueClassName}`}>{value(stock)}</span>
            </button>
          </li>
        ))}
      </ol>
    )}
  </div>
);

/** Rises, falls and best yields among the 30 stocks, whatever the filters of the table. */
export const MarketMovers: React.FC<{ stocks: StockData[]; onSelectStock: (stock: StockData) => void }> = ({ stocks, onSelectStock }) => {
  const movers = React.useMemo(() => marketMovers(stocks), [stocks]);
  const [isMapOpen, setIsMapOpen] = React.useState(false);
  if (stocks.length === 0) return null;
  return (
    <section aria-labelledby="movers-title" className="mb-6 bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] font-mono text-xs text-ink">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-ink px-3 py-2 sm:px-4">
        <h2 id="movers-title" className="font-black uppercase tracking-wider font-sans text-sm">
          La séance en bref
        </h2>
        <p>
          <span className="font-bold text-emerald-800">{movers.up} en hausse</span>
          {" · "}
          <span className="font-bold text-rose-800">{movers.down} en baisse</span>
          {" · "}
          {movers.unchanged} inchangé{movers.unchanged > 1 ? "s" : ""}
        </p>
      </div>
      <div className="grid grid-cols-1 divide-y-2 divide-ink/15 md:grid-cols-3 md:divide-x-2 md:divide-y-0">
        <MoverList title="Plus fortes hausses" stocks={movers.gainers} empty="Aucun titre en hausse." value={(s) => formatVariation(s.variation)} detail={(s) => formatPrice(s.currentPrice)} valueClassName="text-emerald-800" onSelectStock={onSelectStock} />
        <MoverList title="Plus fortes baisses" stocks={movers.losers} empty="Aucun titre en baisse." value={(s) => formatVariation(s.variation)} detail={(s) => formatPrice(s.currentPrice)} valueClassName="text-rose-800" onSelectStock={onSelectStock} />
        <MoverList title="Meilleurs rendements" hint="dividendYield" stocks={movers.yields} empty="Aucun dividende connu." value={(s) => formatYield(s.dividendYield)} detail={(s) => `${formatPrice(s.latestDividend)} net (${s.latestDividendYear ?? "—"})`} valueClassName="text-ink" onSelectStock={onSelectStock} />
      </div>
      <div className="border-t-2 border-ink">
        <button
          type="button"
          onClick={() => setIsMapOpen((open) => !open)}
          aria-expanded={isMapOpen}
          className="flex min-h-[44px] w-full items-center gap-2 px-3 sm:px-4 font-bold uppercase tracking-wider hover:bg-ink/5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
        >
          <span aria-hidden="true">{isMapOpen ? "−" : "+"}</span>
          Carte du marché
        </button>
        {isMapOpen && <MarketMap stocks={stocks} onSelectStock={onSelectStock} />}
      </div>
    </section>
  );
};
