import React from "react";
import { ArrowRight } from "lucide-react";
import { useFundamentals } from "../../hooks/useFundamentals";
import { formatWithUnit } from "../../utils/fundamentalsFormat";
import { stockPageUrl } from "../../utils/route";

/**
 * Summary of the fundamental analysis shown in the stock drawer (plan phase 5): market cap,
 * PER and dividend yield, with a link to the full page /action/<SYMB>.
 */
export const FundamentalsSummary: React.FC<{ symbol: string }> = ({ symbol }) => {
  const { data, error, isLoading, reload } = useFundamentals(symbol);
  const ratio = (id: string) => data?.analysis.latest.find((r) => r.id === id);
  const per = ratio("per");
  const yieldRatio = ratio("dividendYield");
  const items = [
    { label: "Capitalisation", value: isLoading ? "…" : formatWithUnit(data?.marketCap ?? null, "MFCFA") },
    { label: "PER", value: isLoading ? "…" : per?.note ? "n.s." : formatWithUnit(per?.value ?? null, "x") },
    { label: "Rendement", value: isLoading ? "…" : formatWithUnit(yieldRatio?.value ?? null, "%") },
  ];
  return (
    <div className="border-2 border-ink p-3 space-y-2 shadow-[3px_3px_0px_var(--color-ink)]">
      <h3 className="text-xs font-bold uppercase tracking-wider text-ink/70">Analyse fondamentale</h3>
      {error && !isLoading ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-rose-800">
          <p>Analyse indisponible : {error}</p>
          <button type="button" onClick={reload} className="h-11 px-3.5 border-2 border-ink text-ink font-bold uppercase tracking-wider">
            Réessayer
          </button>
        </div>
      ) : (
        <dl className="grid grid-cols-3 gap-2 text-center">
          {items.map((item) => (
            <div key={item.label}>
              <dt className="text-ink/70 uppercase font-bold">{item.label}</dt>
              <dd className="font-bold tabular-nums mt-0.5">{item.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <a
        href={stockPageUrl(symbol)}
        className="w-full h-11 bg-ink text-paper border-2 border-ink font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 hover:opacity-90"
      >
        Analyse complète
        <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </a>
    </div>
  );
};
