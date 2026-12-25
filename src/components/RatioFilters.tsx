import React from "react";
import { activeRatioFilters, isInvalidBound, RATIO_FILTERS, type Bounds, type RatioBounds, type RatioFilterId } from "../utils/ratioFilters";
import { GlossaryHint } from "./GlossaryHint";

interface RatioFiltersProps {
  bounds: RatioBounds;
  onChange: (id: RatioFilterId, bound: Partial<Bounds>) => void;
  onClear: () => void;
  /** Called when the panel opens, to load the figures. */
  onOpen: () => void;
  /** Number of stocks with each figure, null until loaded. */
  coverage: Record<RatioFilterId, number> | null;
  total: number;
  isLoading: boolean;
  error: string | null;
  onRetry: () => void;
  /** Symbols left out because a filtered figure is unknown. */
  excluded: string[];
}

const NO_BOUND: Bounds = { min: "", max: "" };

/** Collapsible panel of min / max bounds on the ratios of the stocks (FEAT-02). */
export const RatioFilters: React.FC<RatioFiltersProps> = ({ bounds, onChange, onClear, onOpen, coverage, total, isLoading, error, onRetry, excluded }) => {
  const activeCount = activeRatioFilters(bounds).length;
  const [isOpen, setIsOpen] = React.useState(activeCount > 0);
  return (
    <section aria-label="Filtres par ratio" className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] mb-4 sm:mb-6 font-mono text-xs">
      <button
        type="button"
        onClick={() => {
          if (!isOpen) onOpen();
          setIsOpen(!isOpen);
        }}
        aria-expanded={isOpen}
        className="flex min-h-[44px] w-full items-center gap-2 px-3 sm:px-4 font-bold uppercase tracking-wider hover:bg-ink/5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
      >
        <span aria-hidden="true">{isOpen ? "−" : "+"}</span>
        Filtres par ratio{activeCount > 0 && ` (${activeCount})`}
      </button>
      {isOpen && (
        <div className="border-t-2 border-ink p-3 sm:p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-3">
            {RATIO_FILTERS.map((f) => {
              const value = bounds[f.id] ?? NO_BOUND;
              return (
                <fieldset key={f.id} className="min-w-0">
                  <legend className="font-bold">
                    {f.label} <span className="font-normal text-ink/70">({f.unit})</span>
                    {f.glossary && <GlossaryHint id={f.glossary} />}
                  </legend>
                  <div className="flex gap-2">
                    {(["min", "max"] as const).map((side) => (
                      <input
                        key={side}
                        type="text"
                        inputMode="decimal"
                        value={value[side]}
                        onChange={(e) => onChange(f.id, { [side]: e.target.value })}
                        placeholder={side === "min" ? "min." : "max."}
                        aria-label={`${f.label} ${side === "min" ? "minimum" : "maximum"} (${f.unit})`}
                        aria-invalid={isInvalidBound(value[side]) || undefined}
                        className="h-11 w-full min-w-0 border-2 border-ink bg-paper/30 px-2 placeholder-ink/60 outline-none focus:bg-white focus:ring-2 focus:ring-blue-500 aria-invalid:border-rose-600"
                      />
                    ))}
                  </div>
                  {coverage && (
                    <p className={`mt-1 ${coverage[f.id] === 0 ? "text-rose-700" : "text-ink/70"}`}>
                      {coverage[f.id] === 0 ? "Connu pour aucun titre à ce jour" : `Connu pour ${coverage[f.id]} titres sur ${total}`}
                    </p>
                  )}
                </fieldset>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-ink/80">Ratios du dernier exercice annuel publié, au cours actuel. Un titre sans la donnée est exclu, jamais compté comme 0.</p>
            {activeCount > 0 && (
              <button type="button" onClick={onClear} className="min-h-[44px] px-2 font-bold uppercase underline text-rose-700 hover:text-rose-900 cursor-pointer">
                Effacer les ratios
              </button>
            )}
          </div>
        </div>
      )}
      {activeCount > 0 && (isLoading || error || excluded.length > 0) && (
        <div role="status" className="border-t-2 border-ink px-3 sm:px-4 py-2">
          {error ? (
            <>
              {error} Les filtres par ratio ne sont pas appliqués.{" "}
              <button type="button" onClick={onRetry} className="min-h-[44px] font-bold underline cursor-pointer">
                Réessayer
              </button>
            </>
          ) : isLoading ? (
            "Chargement des ratios…"
          ) : (
            `${excluded.length} titre${excluded.length > 1 ? "s" : ""} exclu${excluded.length > 1 ? "s" : ""} faute de donnée : ${excluded.join(", ")}.`
          )}
        </div>
      )}
    </section>
  );
};
