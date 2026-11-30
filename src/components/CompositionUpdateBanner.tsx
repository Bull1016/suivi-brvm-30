import React from "react";
import { AlertTriangle, ExternalLink } from "lucide-react";
import type { CompositionEntry, PendingComposition, StockData } from "@/lib/brvm/types";

/** Entrants and leavers between the served stocks and a candidate composition. */
export function diffComposition(
  candidate: PendingComposition,
  currentStocks: StockData[]
): { entrants: CompositionEntry[]; leavers: StockData[] } {
  const currentSymbols = new Set(currentStocks.map((s) => s.symbol.toUpperCase()));
  const candidateSymbols = new Set(candidate.stocks.map((s) => s.symbol.toUpperCase()));
  return {
    entrants: candidate.stocks.filter((s) => !currentSymbols.has(s.symbol.toUpperCase())),
    leavers: currentStocks.filter((s) => !candidateSymbols.has(s.symbol.toUpperCase())),
  };
}

interface CompositionUpdateBannerProps {
  /** Candidate composition detected from the official avis, awaiting confirmation. */
  compositionUpdate: PendingComposition | null;
  /** Composition currently served, used to display the entrants and leavers. */
  currentStocks: StockData[];
}

/**
 * Public, read-only banner shown when an official avis describes a composition different
 * from the active one. Confirmation happens on the operator page (/admin), never here.
 */
export const CompositionUpdateBanner: React.FC<CompositionUpdateBannerProps> = ({
  compositionUpdate,
  currentStocks,
}) => {
  if (!compositionUpdate) return null;

  const { entrants, leavers } = diffComposition(compositionUpdate, currentStocks);

  return (
    <section
      role="status"
      aria-live="polite"
      className="mb-6 bg-amber-50 border-2 border-[#141414] shadow-[3px_3px_0px_#141414] p-3 sm:p-4 font-mono text-xs space-y-2"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-bold uppercase tracking-wider">
            Nouvelle composition détectée — avis n°{compositionUpdate.avis}
          </p>
          <p className="text-[#141414]/80">
            Datée du {compositionUpdate.date}. La composition active reste affichée jusqu'à
            sa confirmation par un opérateur.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="border border-[#141414]/30 bg-white p-2">
          <p className="font-bold uppercase text-emerald-800">
            Entrants ({entrants.length})
          </p>
          <p className="text-[#141414]/80 break-words">
            {entrants.length > 0 ? entrants.map((s) => s.symbol).join(", ") : "Aucun"}
          </p>
        </div>
        <div className="border border-[#141414]/30 bg-white p-2">
          <p className="font-bold uppercase text-rose-800">Sortants ({leavers.length})</p>
          <p className="text-[#141414]/80 break-words">
            {leavers.length > 0 ? leavers.map((s) => s.symbol).join(", ") : "Aucun"}
          </p>
        </div>
      </div>

      <a
        href={compositionUpdate.archivedPdfUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-[44px] items-center gap-1 underline hover:no-underline"
      >
        Consulter l'avis officiel
        <ExternalLink className="w-3 h-3" aria-hidden="true" />
      </a>

    </section>
  );
};
