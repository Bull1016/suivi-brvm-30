import React from "react";
import type { MarketFundamentals, StockData } from "@/lib/brvm/types";
import { buildDividendCalendar, type CalendarRow } from "../utils/dividendCalendar";
import { formatPrice, formatSessionDate, formatYield } from "../utils/formatters";
import { NOT_PROVIDED } from "../utils/fundamentalsFormat";
import { stockPageUrl } from "../utils/route";
import { GlossaryHint } from "./GlossaryHint";

interface DividendCalendarProps {
  stocks: StockData[];
  bySymbol: Record<string, MarketFundamentals> | null;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
}

/** Table of detachments. */
const CalendarTable: React.FC<{ rows: CalendarRow[]; caption: string }> = ({ rows, caption }) => (
  <div className="overflow-x-auto">
    <table className="w-full text-left border-collapse">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="bg-ink text-paper uppercase">
          <th scope="col" className="p-2">Détachement</th>
          <th scope="col" className="p-2">Titre</th>
          <th scope="col" className="p-2 text-right">Net / action</th>
          <th scope="col" className="p-2 text-right">Rendement</th>
          <th scope="col" className="p-2">Paiement</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={`${row.stock.symbol}-${row.exDate}`} className="border-b border-ink/10">
            <td className="p-2 tabular-nums whitespace-nowrap">{formatSessionDate(row.exDate)}</td>
            <th scope="row" className="p-2 font-normal">
              <a href={`${stockPageUrl(row.stock.symbol)}#dividendes`} className="inline-flex min-h-[44px] flex-col justify-center underline hover:no-underline">
                <strong>{row.stock.symbol}</strong>
                <span className="hidden sm:inline font-sans text-ink/80">{row.stock.name}</span>
              </a>
            </th>
            <td className="p-2 text-right tabular-nums font-bold whitespace-nowrap">
              {row.amount === null ? <span className="font-normal italic">{NOT_PROVIDED}</span> : formatPrice(row.amount)}
              {row.isUnverified && <span className="block font-normal text-amber-800">à vérifier</span>}
            </td>
            <td className="p-2 text-right tabular-nums whitespace-nowrap">{formatYield(row.yieldPct)}</td>
            <td className="p-2 tabular-nums whitespace-nowrap">{row.paymentDate ? formatSessionDate(row.paymentDate) : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** Dividend calendar of the 30 stocks: upcoming detachments, then past ones year by year (FEAT-07). */
export const DividendCalendar: React.FC<DividendCalendarProps> = ({ stocks, bySymbol, isLoading, error, onRetry }) => {
  const [chosenYear, setChosenYear] = React.useState<string | null>(null);
  const calendar = React.useMemo(
    () => (bySymbol ? buildDividendCalendar(stocks, bySymbol, new Date().toISOString().slice(0, 10)) : null),
    [stocks, bySymbol]
  );
  const years = [...new Set(calendar?.past.map((row) => row.exDate.slice(0, 4)))];
  const year = chosenYear ?? years[0];
  const rows = calendar?.past.filter((row) => row.exDate.startsWith(year)) ?? [];

  return (
    <section aria-labelledby="dividend-calendar-title" className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-3 sm:p-5 mb-8 space-y-4 font-mono text-xs">
      <h2 id="dividend-calendar-title" className="text-sm font-black uppercase tracking-wider font-sans">
        Calendrier des dividendes
        <GlossaryHint id="detachment" />
      </h2>
      {error && (
        <p role="alert">
          {error}{" "}
          <button type="button" onClick={onRetry} className="min-h-[44px] font-bold underline cursor-pointer">
            Réessayer
          </button>
        </p>
      )}
      {isLoading && <p role="status">Chargement du calendrier…</p>}
      {calendar && (
        <>
          <h3 className="font-bold uppercase">À venir ou en attente de paiement</h3>
          {calendar.upcoming.length > 0 ? (
            <CalendarTable rows={calendar.upcoming} caption="Dividendes à venir ou en attente de paiement" />
          ) : (
            <p>Aucun détachement à venir n'est connu à ce jour.</p>
          )}
          {years.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <h3 className="font-bold uppercase">Déjà détachés</h3>
                <label htmlFor="calendar-year" className="sr-only">Année de détachement</label>
                <select
                  id="calendar-year"
                  value={year}
                  onChange={(e) => setChosenYear(e.target.value)}
                  className="h-11 bg-white border-2 border-ink font-bold px-2 cursor-pointer"
                >
                  {years.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <span className="text-ink/80">
                  {rows.length} détachement{rows.length > 1 ? "s" : ""}
                </span>
              </div>
              <CalendarTable rows={rows} caption={`Dividendes détachés en ${year}`} />
            </>
          )}
          <p className="text-ink/80">
            Montants nets par action, ramenés à la base actuelle des titres. Rendement au cours actuel, pour les 12 derniers mois seulement. Source : Sika
            Finance, relue titre par titre sur environ six jours : une annonce récente peut manquer.
            {calendar.unknown.length > 0 && ` Aucun détachement connu pour : ${calendar.unknown.map((s) => s.symbol).join(", ")}.`}
          </p>
        </>
      )}
    </section>
  );
};
