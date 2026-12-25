import React from "react";
import { X } from "lucide-react";
import type { StockData } from "@/lib/brvm/types";
import { COUNTRIES_MAP, DIVIDEND_STATUS_LABELS } from "../constants/brvmData";
import { formatPrice, formatVariation, formatYield, MISSING_VALUE } from "../utils/formatters";
import { ComparisonChart } from "./ComparisonChart";
import { useModalDialog } from "../hooks/useModalDialog";
import { useComparedPer, type ComparedPer } from "../hooks/useComparedPer";
import { formatWithUnit } from "../utils/fundamentalsFormat";

interface ComparisonPanelProps {
  isOpen: boolean;
  compared: StockData[];
  onClose: () => void;
}

/** Text of a compared PER: "12,5 x", "chargement…", "non significatif" or "—". */
export function formatComparedPer(per: ComparedPer | undefined): string {
  if (!per || per.status === "loading") return "chargement…";
  if (per.status === "error" || per.value === null) return per.status === "ready" && per.note ? "non significatif" : MISSING_VALUE;
  return formatWithUnit(per.value, "x");
}

/** Compared rows: label and value of each stock (unknown values shown as "—"). */
const ROWS: { label: string; value: (stock: StockData, per: Record<string, ComparedPer>) => string }[] = [
  { label: "Cours", value: (s) => formatPrice(s.currentPrice) },
  { label: "Variation", value: (s) => formatVariation(s.variation) },
  { label: "PER", value: (s, per) => formatComparedPer(per[s.symbol]) },
  { label: "Plus haut", value: (s) => formatPrice(s.high) },
  { label: "Plus bas", value: (s) => formatPrice(s.low) },
  { label: "Secteur", value: (s) => s.sector || MISSING_VALUE },
  { label: "Pays", value: (s) => COUNTRIES_MAP[s.country]?.name ?? MISSING_VALUE },
  { label: "Dernier dividende", value: (s) => formatPrice(s.latestDividend) },
  { label: "Rendement net", value: (s) => formatYield(s.dividendYield) },
  { label: "Statut dividende", value: (s) => (s.dividendStatus ? DIVIDEND_STATUS_LABELS[s.dividendStatus] : MISSING_VALUE) },
  { label: "Série", value: (s) => `${s.streak} an${s.streak > 1 ? "s" : ""}` },
];

/** Modal table comparing 2 to 3 stocks side by side (FEAT-11). */
export const ComparisonPanel: React.FC<ComparisonPanelProps> = ({ isOpen, compared, onClose }) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  useModalDialog(isOpen, dialogRef, closeButtonRef, onClose);
  const perBySymbol = useComparedPer(
    compared.map((s) => s.symbol),
    isOpen
  );

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 bg-scrim/60 z-40" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="comparison-title"
        tabIndex={-1}
        className="fixed z-50 inset-x-3 top-1/2 -translate-y-1/2 mx-auto max-w-3xl max-h-[90vh] overflow-y-auto bg-white border-4 border-ink shadow-[6px_6px_0px_var(--color-ink)] font-mono text-xs text-ink"
      >
        <div className="p-4 sm:p-5 border-b-2 border-ink flex items-center justify-between bg-paper/40">
          <h2 id="comparison-title" className="text-sm font-black uppercase tracking-wider">
            Comparaison de {compared.length} titres
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Fermer la comparaison"
            className="h-11 w-11 inline-flex items-center justify-center border-2 border-ink bg-white hover:bg-slate-50 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto p-4 sm:p-5">
          <table className="w-full min-w-[480px] border-collapse">
            <caption className="sr-only">Comparaison des titres sélectionnés</caption>
            <thead>
              <tr>
                <th scope="col" className="text-left p-2 border-b-2 border-ink">
                  <span className="sr-only">Critère</span>
                </th>
                {compared.map((stock) => (
                  <th key={stock.symbol} scope="col" className="text-left p-2 border-b-2 border-ink align-bottom">
                    <span className="block font-black text-sm">{stock.symbol}</span>
                    <span className="block font-sans font-semibold text-ink/80">{stock.name}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.label} className="border-b border-ink/20">
                  <th scope="row" className="text-left p-2 font-bold uppercase tracking-wider text-ink/80 whitespace-nowrap">
                    {row.label}
                  </th>
                  {compared.map((stock) => (
                    <td key={stock.symbol} className="p-2 font-bold">
                      {row.value(stock, perBySymbol)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="p-4 sm:p-5 border-t-2 border-ink">
          <ComparisonChart symbols={compared.map((s) => s.symbol)} />
        </div>
      </div>
    </>
  );
};
