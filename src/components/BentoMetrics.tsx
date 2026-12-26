import React from "react";
import { TrendingUp, TrendingDown, FileText } from "lucide-react";
import type { MarketIndex, MarketIndexCode } from "@/lib/brvm/types";
import { formatIndexValue, formatSessionDate, formatVariation, MISSING_VALUE } from "../utils/formatters";

interface BentoMetricsProps {
  stats: {
    count: number;
    dividendEligibleCount: number;
  };
  /** Market indices of the last session; empty until the first synchronization. */
  indices?: MarketIndex[];
  brvm30Url?: string;
  /** Active composition avis number (e.g. "289-2026"), as returned by /api/brvm30/stocks. */
  compositionVersion?: string;
}

/** Indices shown under the BRVM 30. */
const OTHER_INDICES: { code: MarketIndexCode; label: string }[] = [
  { code: "BRVMC", label: "Composite" },
  { code: "BRVMPR", label: "Prestige" },
];

/** Text color of a variation on the dark card. */
function variationColor(variation: number | null): string {
  if (!variation) return "text-paper/80";
  return variation > 0 ? "text-emerald-400" : "text-rose-400";
}

export const BentoMetrics: React.FC<BentoMetricsProps> = ({ stats, indices = [], brvm30Url, compositionVersion }) => {
  const main = indices.find((i) => i.code === "BRVM30");
  const sessionDate = indices[0]?.date;
  return (
    <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-6 mb-6">
      {/* Card 1: Stocks count */}
      <div className="bg-white border-2 border-ink rounded-none p-4 sm:p-5 shadow-[3px_3px_0px_var(--color-ink)]">
        <span className="text-xs text-ink/80 font-bold uppercase tracking-wider font-mono block">
          Actions Suivies
        </span>
        <h3 className="text-2xl sm:text-3xl font-black font-mono text-ink mt-0.5">
          {stats.count} / 30
        </h3>
        <div className="flex items-center space-x-1 mt-1 text-xs text-ink/80 font-mono">
          <span>
            {compositionVersion
              ? `Composition officielle (Avis ${compositionVersion})`
              : "Composition officielle"}
          </span>
          {brvm30Url && (
            <a
              href={brvm30Url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Voir le PDF officiel BRVM 30"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center text-rose-700 hover:text-rose-900 ml-1 font-bold"
              title={
                compositionVersion
                  ? `Voir l'Avis BRVM n°${compositionVersion}`
                  : "echec de recuperation de la version"
              }
            >
              <FileText className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Card 2: market indices */}
      <div className="bg-ink text-paper border-2 border-ink rounded-none p-4 sm:p-5 shadow-[3px_3px_0px_rgba(0,0,0,0.15)]">
        <h2 className="text-xs text-paper/80 font-bold uppercase tracking-wider font-mono block">
          Indice BRVM 30
        </h2>
        <div className="flex flex-wrap items-baseline mt-0.5 gap-x-2">
          <span className="text-2xl sm:text-3xl font-black font-mono tabular-nums">
            {main ? formatIndexValue(main.value) : MISSING_VALUE}
          </span>
          {main && (
            <span className={`inline-flex items-center gap-1 text-sm font-bold font-mono ${variationColor(main.variation)}`}>
              {formatVariation(main.variation)}
              {main.variation !== null && main.variation > 0 && <TrendingUp className="w-4 h-4" aria-hidden="true" />}
              {main.variation !== null && main.variation < 0 && <TrendingDown className="w-4 h-4" aria-hidden="true" />}
            </span>
          )}
        </div>
        {sessionDate ? (
          <>
            <dl className="mt-1 text-xs font-mono">
              {OTHER_INDICES.map(({ code, label }) => {
                const index = indices.find((i) => i.code === code);
                return (
                  <div key={code} className="flex justify-between gap-2">
                    <dt className="text-paper/80">{label}</dt>
                    <dd className="tabular-nums">
                      {index ? formatIndexValue(index.value) : MISSING_VALUE}{" "}
                      {index && <span className={variationColor(index.variation)}>{formatVariation(index.variation)}</span>}
                    </dd>
                  </div>
                );
              })}
            </dl>
            <p className="text-xs text-paper/80 mt-1 font-mono">Séance du {formatSessionDate(sessionDate)}</p>
            <p className="text-xs text-paper/80 font-mono">Variation sur un jour, depuis la clôture précédente</p>
          </>
        ) : (
          <p className="text-xs text-paper/80 mt-1 font-mono">Indices disponibles après la prochaine synchronisation</p>
        )}
      </div>

      {/* Card 3: Dividends streak counts */}
      <div className="bg-white border-2 border-ink rounded-none p-4 sm:p-5 shadow-[3px_3px_0px_var(--color-ink)]">
        <span className="text-xs text-ink/80 font-bold uppercase tracking-wider font-mono block">
          Payeurs Réguliers
        </span>
        <h3 className="text-2xl sm:text-3xl font-black font-mono text-emerald-700 mt-0.5">
          {stats.dividendEligibleCount}
        </h3>
        <p className="text-xs text-ink/80 mt-1 font-mono">
          Versements continus (≥ 3 ans)
        </p>
      </div>
    </section>
  );
};
