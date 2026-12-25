import React from "react";
import { ChevronUp, ChevronDown, ChevronsUpDown, ExternalLink, Info } from "lucide-react";
import type { StockData } from "@/lib/brvm/types";
import { SECTOR_CONFIG } from "../constants/brvmData";
import { formatPrice, formatPercent, formatVariation, formatYield } from "../utils/formatters";
import { TABLE_PERIODS, type TablePeriod } from "../utils/performance";
import { CountryFlag } from "./CountryFlag";
import { FavoriteButton } from "./FavoriteButton";

interface StocksTableProps {
  stocks: StockData[];
  selectedStock: StockData | null;
  onSelectStock: (stock: StockData) => void;
  favorites: readonly string[];
  /** Period of the performance column. */
  performancePeriod: TablePeriod;
  /** Line shown under the name of a stock, by symbol (values of the ratio filters). */
  notes?: Record<string, string>;
  onToggleFavorite: (symbol: string) => void;
  /** Text shown when no stock is listed. */
  emptyMessage?: string;
  sortField: keyof StockData | "";
  sortDirection: "asc" | "desc";
  onSort: (field: keyof StockData) => void;
  error: string | null;
  isLoading?: boolean;
}

/** Default text of an empty table. */
const NO_MATCH_MESSAGE = "Aucun résultat ne correspond à vos filtres.";

export const StocksTable: React.FC<StocksTableProps> = ({
  stocks,
  selectedStock,
  onSelectStock,
  favorites,
  performancePeriod,
  notes = {},
  onToggleFavorite,
  emptyMessage = NO_MATCH_MESSAGE,
  sortField,
  sortDirection,
  onSort,
  error,
  isLoading = false
}) => {
  const periodLabel = TABLE_PERIODS.find((p) => p.id === performancePeriod)!.short;
  const renderSortableHeader = (
    field: keyof StockData,
    label: string,
    cellClassName = "",
    justifyClassName = "justify-start"
  ) => {
    const ariaSort = sortField === field
      ? sortDirection === "asc" ? "ascending" : "descending"
      : "none";

    return (
      <th className={cellClassName} aria-sort={ariaSort}>
        <button
          type="button"
          onClick={() => onSort(field)}
          className={`flex w-full items-center ${justifyClassName} space-x-1 py-3.5 px-4 cursor-pointer select-none hover:bg-neutral-800 transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus:outline-none h-11`}
        >
          <span>{label}</span>
          {sortField === field ? (
            sortDirection === "asc" ? (
              <ChevronUp className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            )
          ) : (
            <ChevronsUpDown className="w-3.5 h-3.5 text-neutral-500" aria-hidden="true" />
          )}
        </button>
      </th>
    );
  };

  return (
    <div className="bg-white border-2 border-ink rounded-none shadow-[6px_6px_0px_var(--color-ink)] overflow-clip mb-8">
      {error && (
        <div className="p-4 text-center bg-rose-50 border-b-2 border-ink">
          <div className="bg-rose-100 border-2 border-ink text-ink px-4 py-3.5 rounded-none inline-flex items-center space-x-2 text-xs font-mono font-bold uppercase tracking-wider max-w-lg shadow-[2px_2px_0px_var(--color-ink)]">
            <Info className="w-5 h-5 flex-shrink-0" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Mobile Card List (screens < 640px) */}
      <div className="block sm:hidden divide-y-2 divide-ink">
        {isLoading ? (
          Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="p-4 bg-ink/5 animate-pulse space-y-2">
              <div className="h-5 bg-ink/10 w-3/4 rounded-none" />
              <div className="h-6 bg-ink/10 w-1/2 rounded-none" />
            </div>
          ))
        ) : stocks.length > 0 ? (
          stocks.map((stock) => {
            const isUp = stock.variation !== null && stock.variation > 0;
            const isDown = stock.variation !== null && stock.variation < 0;
            const isSelected = selectedStock?.symbol === stock.symbol;
            // A ticker awaiting its first synchronization has no market data (see R-01).
            const isPending = stock.source === "pending";

            return (
              // The star is a sibling of the card, not nested in it: a button cannot hold a button.
              <div key={stock.symbol} className={`flex items-center ${isSelected ? "bg-ink/10" : "bg-white"}`}>
              <FavoriteButton symbol={stock.symbol} isFavorite={favorites.includes(stock.symbol)} onToggle={onToggleFavorite} />
              <div
                role="button"
                tabIndex={0}
                aria-label={`Voir les détails de ${stock.name} (${stock.symbol})`}
                onClick={() => onSelectStock(stock)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectStock(stock);
                  }
                }}
                className={`min-w-0 flex-1 py-3 pr-3 cursor-pointer hover:bg-ink/5 transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500 min-h-[48px] ${
                  isSelected ? "font-bold" : ""
                }`}
              >
                {/* Ligne 1 : Nom/symbole à gauche, Prix + variation à droite */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-1.5 min-w-0 flex-1">
                    <CountryFlag code={stock.country} />
                    <span className="font-bold text-xs text-ink truncate font-sans">
                      {stock.name}
                    </span>
                    <span className="bg-ink text-paper px-1.5 py-0.5 font-mono text-[10px] font-bold shrink-0">
                      {stock.symbol}
                    </span>
                  </div>

                  <div className="flex items-center space-x-2 shrink-0 font-mono">
                    <span className="text-sm font-black text-ink tabular-nums">
                      {isPending ? (
                        <span title="Données en attente de synchronisation">—</span>
                      ) : (
                        formatPrice(stock.currentPrice)
                      )}
                    </span>
                    {isPending ? (
                      <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold border bg-paper/50 text-ink/70 border-ink/20" aria-hidden="true">
                        —
                      </span>
                    ) : (
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold border ${
                        isUp
                          ? "bg-emerald-100 text-emerald-800 border-emerald-600"
                          : isDown
                          ? "bg-rose-100 text-rose-800 border-rose-600"
                          : "bg-paper/50 text-ink/70 border-ink/20"
                      }`}
                    >
                      {isUp ? "▲ " : isDown ? "▼ " : ""}{formatVariation(stock.variation)}
                    </span>
                    )}
                  </div>
                </div>

                {/* Ligne 2 : Secteur à gauche, Dividendes / Source à droite */}
                <div className="flex items-center justify-between mt-1 text-[11px] font-mono">
                  <span className="text-ink/70 truncate mr-2">
                    {stock.sector}
                  </span>
                  <div className="flex items-center space-x-1.5 shrink-0">
                    {stock.dividendYield != null && (
                      <span className="text-ink font-bold" title="Rendement net du dernier dividende">
                        Rdt {formatYield(stock.dividendYield)}
                      </span>
                    )}
                    {isPending ? (
                      <span className="text-[10px] bg-sky-100 text-sky-900 border border-sky-600/60 px-1 py-0.2 font-bold uppercase">
                        En attente
                      </span>
                    ) : stock.source === "fallback" ? (
                      <span className="text-[10px] bg-amber-100 text-amber-800 border border-amber-600 px-1 py-0.2 font-bold uppercase">
                        Non actualisé
                      </span>
                    ) : null}
                    <span className="bg-paper/60 text-ink px-1.5 py-0.5 border border-ink/30 font-bold text-[10px]">
                      {stock.dividendStatus === "en_attente" ? (
                        <span className="text-amber-800 font-bold">En attente ({stock.streak}/5)</span>
                      ) : stock.streak >= 3 ? (
                        <span className="text-emerald-800 font-bold">D {stock.streak}/5</span>
                      ) : (
                        <span className="text-ink/70">{stock.streak}/5</span>
                      )}
                    </span>
                  </div>
                </div>
                {notes[stock.symbol] && <p className="mt-1 text-[11px] font-mono font-normal text-ink/80">{notes[stock.symbol]}</p>}
              </div>
              </div>
            );
          })
        ) : (
          <div className="p-8 text-center text-xs font-bold font-mono text-ink/60">
            {emptyMessage}
          </div>
        )}
      </div>

      {/* Desktop Table View (screens ≥ 640px). The header row stays visible while scrolling:
          from xl up the table fits, so nothing clips it and it sticks to the window; below xl the
          table scrolls inside its own box (horizontal scroll kept) and the header sticks there. */}
      <div className="hidden sm:block overflow-auto max-h-[75vh] xl:max-h-none xl:overflow-visible">
        <table className="w-full text-left border-collapse min-w-[1180px]">
          <thead className="sticky top-0 z-10">
            <tr className="bg-ink text-paper text-xs font-bold uppercase tracking-wider border-b-2 border-ink font-mono">
              {renderSortableHeader("symbol", "Symbole", "w-28")}
              {renderSortableHeader("name", "Entreprise", "w-full")}
              {renderSortableHeader("sector", "Secteur BRVM")}
              {renderSortableHeader("currentPrice", "Prix (FCFA)", "w-32", "justify-end")}
              {renderSortableHeader("variation", "Variation", "w-28", "justify-end")}
              {renderSortableHeader("performance", `Perf. ${periodLabel}`, "w-28", "justify-end")}
              {renderSortableHeader("dividendYield", "Rendement", "w-28", "justify-end")}
              {renderSortableHeader("streak", "Dividende (D)", "w-36", "justify-center")}
              <th className="w-28 px-4 text-center">Détails</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ink/15 text-xs font-mono text-ink">
            {isLoading ? (
              Array.from({ length: 8 }).map((_, idx) => (
                <tr key={idx} className="animate-pulse bg-ink/5 h-14">
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-16 rounded-none" /></td>
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-48 rounded-none" /></td>
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-32 rounded-none" /></td>
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-24 ml-auto rounded-none" /></td>
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-20 ml-auto rounded-none" /></td>
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-16 ml-auto rounded-none" /></td>
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-16 ml-auto rounded-none" /></td>
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-24 mx-auto rounded-none" /></td>
                  <td className="py-3 px-4"><div className="h-6 bg-ink/10 w-16 mx-auto rounded-none" /></td>
                </tr>
              ))
            ) : stocks.length > 0 ? (
              stocks.map((stock) => {
                const isUp = stock.variation !== null && stock.variation > 0;
                const isDown = stock.variation !== null && stock.variation < 0;
                // A ticker awaiting its first synchronization has no market data at all:
                // never display an invented price or variation (see R-01).
                const isPending = stock.source === "pending";
                const isEligible = stock.streak >= 3;

                return (
                  <tr
                    key={stock.symbol}
                    className={`hover:bg-ink/5 transition-colors duration-150 h-14 cursor-pointer ${
                      selectedStock?.symbol === stock.symbol ? "bg-ink/10 font-bold" : ""
                    }`}
                    id={`row-${stock.symbol}`}
                    onClick={(event) => {
                      if (event.target instanceof Element && event.target.closest(
                        'a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [contenteditable="true"], [tabindex]'
                      )) return;
                      onSelectStock(stock);
                    }}
                  >
                    {/* Symbol Column */}
                    <td className="py-3 pl-1 pr-4 font-mono font-bold text-slate-900">
                      <div className="flex items-center space-x-1.5">
                        <FavoriteButton symbol={stock.symbol} isFavorite={favorites.includes(stock.symbol)} onToggle={onToggleFavorite} />
                        <span className="bg-ink/5 text-ink px-2 py-1 border border-ink/20 rounded-none text-xs font-bold">
                          {stock.symbol}
                        </span>
                        {stock.source === "pending" ? (
                          <span className="text-[10px] bg-sky-100 text-sky-900 border border-sky-600/60 px-1 py-0.5 rounded-none font-bold uppercase whitespace-nowrap" title="Données en attente de synchronisation">
                            Données en attente
                          </span>
                        ) : stock.source === "fallback" && (
                          <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-600/60 px-1 py-0.5 rounded-none font-bold uppercase whitespace-nowrap" title="Cours non actualisé (donnée de repli)">
                            Non actualisé
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Company Name Column */}
                    <td className="max-w-0 py-3 px-4">
                      <div className="flex items-center space-x-2.5">
                        <CountryFlag code={stock.country} />
                        <span className="text-ink font-bold text-sm leading-tight font-sans truncate">
                          {stock.name}
                        </span>
                      </div>
                      {notes[stock.symbol] && <p className="mt-1 text-[11px] font-normal text-ink/80">{notes[stock.symbol]}</p>}
                    </td>

                    {/* Sector Column */}
                    <td className="py-3 px-4">
                      {stock.sector && SECTOR_CONFIG[stock.sector] ? (
                        <a
                          href={SECTOR_CONFIG[stock.sector].url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center space-x-1 px-2 py-1 text-xs font-bold border shadow-[1px_1px_0px_var(--color-ink)] hover:opacity-80 transition-all ${
                            SECTOR_CONFIG[stock.sector].badgeBg
                          }`}
                          title={`Voir la page officielle BRVM: ${stock.sector}`}
                        >
                          <span>{SECTOR_CONFIG[stock.sector].icon}</span>
                          <span>{stock.sector}</span>
                          <ExternalLink className="w-2.5 h-2.5 ml-1 opacity-60" />
                        </a>
                      ) : (
                        <span className="text-xs text-ink/60 font-mono italic">
                          {stock.sector || "Non spécifié"}
                        </span>
                      )}
                    </td>

                    {/* Current Price Column */}
                    <td className="py-3 px-4 text-right font-mono font-black text-sm text-ink tabular-nums">
                      {isPending ? (
                        <span title="Données en attente de synchronisation">—</span>
                      ) : (
                        formatPrice(stock.currentPrice)
                      )}
                    </td>

                    {/* Variation % Column */}
                    <td className="py-3 px-4 text-right font-mono">
                      {isPending ? (
                        <span className="text-ink/50" aria-hidden="true">—</span>
                      ) : (
                      <span
                        className={`inline-flex items-center space-x-0.5 rounded-none px-2 py-0.5 text-xs font-bold border ${
                          isUp
                            ? "bg-emerald-100 text-emerald-900 border-emerald-600/40"
                            : isDown
                            ? "bg-rose-100 text-rose-900 border-rose-600/40"
                            : "bg-paper/50 text-ink/80 border-ink/10"
                        }`}
                      >
                        <span>{isUp ? "▲ " : isDown ? "▼ " : ""}</span>
                        <span>{formatVariation(stock.variation)}</span>
                      </span>
                      )}
                    </td>

                    {/* Price performance over the chosen period */}
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold whitespace-nowrap">
                      {stock.performance == null ? (
                        <span title="Historique trop court">—</span>
                      ) : (
                        <span className={stock.performance > 0 ? "text-emerald-800" : stock.performance < 0 ? "text-rose-800" : ""}>
                          {formatPercent(stock.performance)}
                        </span>
                      )}
                    </td>

                    {/* Net dividend yield, with the year of the dividend */}
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span className="font-bold">{formatYield(stock.dividendYield)}</span>
                      {stock.dividendYield != null && (
                        <span className="block text-[10px] text-ink/70">div. {stock.latestDividendYear}</span>
                      )}
                    </td>

                    {/* Dividends Badge Score Column */}
                    <td className="py-3 px-4 text-center">
                      {stock.dividendStatus === "en_attente" ? (
                        <div className="inline-flex flex-col items-center">
                          <span className="bg-amber-100 text-amber-900 text-xs font-bold uppercase px-2.5 py-0.5 border border-amber-700 flex items-center space-x-1">
                            <span>En attente</span>
                            <span className="bg-amber-700 text-white font-mono px-1 text-xs">
                              {stock.streak}/5
                            </span>
                          </span>
                        </div>
                      ) : isEligible ? (
                        <div className="inline-flex flex-col items-center">
                          <span className="bg-emerald-100 text-emerald-900 text-xs font-bold uppercase px-2.5 py-0.5 border border-emerald-700 flex items-center space-x-1">
                            <span>D</span>
                            <span className="bg-emerald-700 text-paper font-mono px-1 text-xs">
                              {stock.streak}/5
                            </span>
                          </span>
                          <span className="text-xs text-ink font-mono font-bold mt-0.5 tabular-nums">
                            {formatPrice(stock.latestDividend)}
                          </span>
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-center">
                          <span className="bg-paper/50 text-ink/80 text-xs font-bold px-2 py-0.5 border border-ink/20 font-mono">
                            {stock.dividendStatus === "aucun" || stock.streak === 0 ? "0/5" : `${stock.streak}/5`}
                          </span>
                          <span className="text-[10px] text-ink/70 font-mono uppercase mt-0.5">
                            {stock.dividendStatus === "aucun" ? "Aucun" : stock.dividendStatus === "interrompu" ? "Interrompu" : "Non éligible"}
                          </span>
                        </div>
                      )}
                    </td>

                    {/* Details Action Column */}
                    <td className="py-3 px-4 text-center">
                      <button
                        type="button"
                        onClick={() => onSelectStock(stock)}
                        aria-label={`Voir les détails de ${stock.name} (${stock.symbol})`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 border border-ink px-2 text-xs font-bold hover:bg-ink hover:text-white focus-visible:ring-2 focus-visible:ring-emerald-500 focus:outline-none"
                      >
                        <Info className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Détails</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td
                  colSpan={9}
                  className="py-12 text-center text-ink/70 font-bold uppercase tracking-wider font-sans text-xs"
                >
                  {emptyMessage}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
