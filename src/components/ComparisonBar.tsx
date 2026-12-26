import React from "react";
import { Columns3, X } from "lucide-react";
import type { StockData } from "@/lib/brvm/types";
import { simulatorUrl } from "../utils/route";
import { MAX_COMPARED, MIN_TO_COMPARE } from "../hooks/useComparison";

interface ComparisonBarProps {
  compared: StockData[];
  canCompare: boolean;
  onRemove: (symbol: string) => void;
  onClear: () => void;
  onOpen: () => void;
}

/** Bottom bar listing the stocks selected for comparison (FEAT-11); hidden when empty. */
export const ComparisonBar: React.FC<ComparisonBarProps> = ({ compared, canCompare, onRemove, onClear, onOpen }) => {
  if (compared.length === 0) return null;

  return (
    <section
      aria-label="Comparateur"
      className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 w-[calc(100%-1.5rem)] max-w-3xl bg-white border-2 border-ink shadow-[4px_4px_0px_var(--color-ink)] p-3 flex flex-wrap items-center gap-2 font-mono text-xs text-ink"
    >
      <span className="font-bold uppercase tracking-wider">
        Comparateur ({compared.length}/{MAX_COMPARED})
      </span>
      <ul className="flex flex-wrap gap-1.5 flex-1">
        {compared.map((stock) => (
          <li key={stock.symbol} className="inline-flex items-center gap-1 bg-paper/60 border border-ink px-2 py-1">
            <span className="font-bold">{stock.symbol}</span>
            <button
              type="button"
              onClick={() => onRemove(stock.symbol)}
              aria-label={`Retirer ${stock.symbol} du comparateur`}
              className="p-1 -m-1 hover:text-rose-700 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClear}
          className="h-9 px-3 border-2 border-ink bg-white hover:bg-slate-50 font-bold uppercase tracking-wider cursor-pointer"
        >
          Vider
        </button>
        <a
          href={simulatorUrl(compared.map((stock) => stock.symbol))}
          className="h-9 px-3 border-2 border-ink bg-white hover:bg-slate-50 font-bold uppercase tracking-wider inline-flex items-center"
        >
          Simuler
        </a>
        <button
          type="button"
          onClick={onOpen}
          disabled={!canCompare}
          title={canCompare ? undefined : `Sélectionnez au moins ${MIN_TO_COMPARE} titres`}
          className="h-9 px-3 border-2 border-ink bg-ink text-paper font-bold uppercase tracking-wider inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Columns3 className="w-4 h-4" aria-hidden="true" />
          <span>Comparer</span>
        </button>
      </div>
      {!canCompare && (
        <p className="w-full text-ink/80">
          Ajoutez au moins {MIN_TO_COMPARE} titres depuis leur fiche pour les comparer.
        </p>
      )}
    </section>
  );
};
