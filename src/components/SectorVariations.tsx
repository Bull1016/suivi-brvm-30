import React from "react";
import type { StockData } from "@/lib/brvm/types";
import { SECTOR_CONFIG } from "../constants/brvmData";
import { formatSessionDate, formatVariation } from "../utils/formatters";
import { sectorVariations } from "../utils/sectorVariations";

/** Text color of a change. */
function changeColor(variation: number | null): string {
  if (!variation) return "text-ink";
  return variation > 0 ? "text-emerald-800" : "text-rose-800";
}

/** Session change of each sector of the 30 stocks, whatever the filters of the table. */
export const SectorVariations: React.FC<{ stocks: StockData[]; sessionDate?: string | null }> = ({ stocks, sessionDate }) => {
  const sectors = React.useMemo(() => sectorVariations(stocks), [stocks]);
  if (sectors.length === 0) return null;
  // Every bar shares one scale: the largest change fills its half.
  const largest = Math.max(...sectors.map((s) => Math.abs(s.variation ?? 0)));

  return (
    <section aria-labelledby="sectors-title" className="mb-6 bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] font-mono text-xs text-ink">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-ink px-3 py-2 sm:px-4">
        <h2 id="sectors-title" className="font-black uppercase tracking-wider font-sans text-sm">
          Variations par secteur
        </h2>
        <p>{sessionDate ? `Séance du ${formatSessionDate(sessionDate)}` : "Dernière séance"}</p>
      </div>
      <ul className="grid grid-cols-1 gap-x-8 px-3 py-1 sm:px-4 lg:grid-cols-2">
        {sectors.map(({ sector, variation, used, total, up, down }) => (
          <li key={sector} className="border-b border-ink/10 py-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-bold">
                <span aria-hidden="true">{SECTOR_CONFIG[sector]?.icon} </span>
                {sector}
              </span>
              <span className={`font-bold tabular-nums ${changeColor(variation)}`}>{formatVariation(variation)}</span>
            </div>
            <div className="relative my-1 h-2 bg-ink/5" aria-hidden="true">
              <span className="absolute inset-y-0 left-1/2 w-px bg-ink/50" />
              {variation !== null && largest > 0 && (
                <span
                  className={`absolute inset-y-0 ${variation > 0 ? "left-1/2 bg-emerald-700" : "right-1/2 bg-rose-700"}`}
                  style={{ width: `${(Math.abs(variation) / largest) * 50}%` }}
                />
              )}
            </div>
            <p className="text-ink/80">
              {total} titre{total > 1 ? "s" : ""} · {up} en hausse · {down} en baisse
              {used < total && ` · ${used} sur ${total} pris en compte`}
            </p>
          </li>
        ))}
      </ul>
      <p className="px-3 py-2 text-ink/80 sm:px-4">
        Par rapport à la clôture précédente, titres du BRVM 30 pondérés par leur capitalisation. Ce ne sont pas les indices sectoriels officiels de la BRVM.
      </p>
    </section>
  );
};
