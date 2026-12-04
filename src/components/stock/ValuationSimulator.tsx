import React from "react";
import { RotateCcw } from "lucide-react";
import type { FundamentalsResponse } from "@/lib/brvm/types";
import {
  defaultAssumptions,
  gridMethods,
  marketEnterpriseValue,
  simulateValuation,
  VERDICT_LABELS,
  VERDICT_THRESHOLD_PCT,
  type ValuationAssumptions,
  type ValuationMethod,
  type Verdict,
} from "@/lib/brvm/fundamentals/valuation";
import { formatNumber, formatWithUnit, NOT_PROVIDED, parseAmountInput } from "../../utils/fundamentalsFormat";
import { Section } from "./StockSections";

/** Editable assumptions, with the methods that use them. */
const FIELDS: { key: keyof ValuationAssumptions; label: string; unit: string; methods: ValuationMethod[] }[] = [
  { key: "costOfEquity", label: "Taux d'actualisation (coût des fonds propres)", unit: "%", methods: ["ddm", "dcf"] },
  { key: "growth", label: "Croissance perpétuelle", unit: "%", methods: ["ddm", "dcf"] },
  { key: "horizon", label: "Horizon du DCF", unit: "ans", methods: ["dcf"] },
  { key: "targetPer", label: "PER cible", unit: "x", methods: ["per"] },
  { key: "targetPb", label: "P/B cible", unit: "x", methods: ["pb"] },
  { key: "targetEvEbitda", label: "EV/EBITDA cible", unit: "x", methods: ["evEbitda"] },
  { key: "targetEvEbit", label: "EV/EBIT cible", unit: "x", methods: ["evEbit"] },
];

const VERDICT_STYLES: Record<Verdict, string> = {
  undervalued: "bg-emerald-100 text-emerald-900 border-emerald-700",
  fair: "bg-paper text-ink border-ink/60",
  overvalued: "bg-rose-100 text-rose-900 border-rose-700",
};

/** Text form of the assumptions (French decimals). */
function toText(a: ValuationAssumptions): Record<string, string> {
  return Object.fromEntries(Object.entries(a).map(([k, v]) => [k, String(v).replace(".", ",")]));
}

/** Signed gap text ("+12,5 %"). */
function gapText(gap: number | null): string {
  return gap === null ? "—" : `${gap > 0 ? "+" : ""}${formatNumber(gap, 1)} %`;
}

/**
 * Valuation simulator (plan phase 7, D5–D7): the grid's methods with assumptions prefilled per
 * grid, recomputed in the browser on every change; nothing is stored or sent.
 */
export const ValuationSimulator: React.FC<{ data: FundamentalsResponse }> = ({ data }) => {
  const methods = React.useMemo(() => gridMethods(data.grid), [data.grid]);
  const defaults = React.useMemo(() => defaultAssumptions(data.grid), [data.grid]);
  const [text, setText] = React.useState<Record<string, string>>(() => toText(defaults));
  const period = data.financials.find((p) => p.period === "FY" && p.year === data.analysis.latestYear) ?? null;
  const fields = FIELDS.filter((f) => f.methods.some((m) => methods.includes(m)));

  const parsed: Partial<ValuationAssumptions> = {};
  const invalid: string[] = [];
  for (const f of fields) {
    const value = parseAmountInput(text[f.key] ?? "");
    if (value === null || Number.isNaN(value) || value < 0 || (f.key === "horizon" && (value < 1 || value > 30))) invalid.push(f.label);
    else parsed[f.key] = value;
  }
  const assumptions: ValuationAssumptions = { ...defaults, ...parsed };
  const simulation = invalid.length === 0 ? simulateValuation({ price: data.currentPrice, sharesOutstanding: data.market?.sharesOutstanding ?? null, period }, assumptions, methods) : null;
  const ev = marketEnterpriseValue(data.marketCap, period);

  return (
    <Section id="valorisation" title="Valorisation">
      <p className="border-2 border-amber-700 bg-amber-50 text-amber-950 p-2 font-bold">
        Simulation à titre indicatif, pas un conseil en investissement. Les hypothèses sont modifiables et ne sont pas enregistrées.
      </p>
      <p className="text-ink/80">
        Méthodes de la grille {data.grid}, sur l'exercice {data.analysis.latestYear ?? NOT_PROVIDED}. Cours actuel :{" "}
        {formatWithUnit(data.currentPrice, "FCFA")} · valeur d'entreprise au cours : {formatWithUnit(ev, "MFCFA")}.
      </p>

      <fieldset className="border border-ink/30 p-2">
        <legend className="font-bold uppercase px-1">Hypothèses</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {fields.map((f) => (
            <div key={f.key} className="flex flex-col gap-1">
              <label htmlFor={`valuation-${f.key}`}>
                {f.label} ({f.unit})
              </label>
              <input
                id={`valuation-${f.key}`}
                inputMode="decimal"
                value={text[f.key] ?? ""}
                onChange={(e) => setText((t) => ({ ...t, [f.key]: e.target.value }))}
                aria-invalid={invalid.includes(f.label)}
                className={`h-11 bg-white border-2 px-2 ${invalid.includes(f.label) ? "border-rose-700" : "border-ink"}`}
              />
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setText(toText(defaults))}
          className="mt-2 h-11 px-3.5 border-2 border-ink font-bold uppercase inline-flex items-center gap-2"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          Valeurs par défaut de la grille
        </button>
      </fieldset>

      {invalid.length > 0 && (
        <p role="alert" className="text-rose-800">
          Hypothèse invalide : {invalid.join(", ")}.
        </p>
      )}
      {simulation?.warnings.map((w) => (
        <p key={w} role="alert" className="text-rose-800">
          {w}
        </p>
      ))}

      {simulation && (
        <div className="overflow-x-auto" aria-live="polite">
          <table className="w-full text-left text-xs border-collapse">
            <caption className="text-left font-bold uppercase pb-1">
              Valeur estimée par action (verdict à ±{VERDICT_THRESHOLD_PCT} % du cours)
            </caption>
            <thead>
              <tr className="bg-ink text-paper">
                <th scope="col" className="py-2 px-2 font-bold uppercase">
                  Méthode
                </th>
                <th scope="col" className="py-2 px-2 font-bold uppercase text-right">
                  Valeur / action
                </th>
                <th scope="col" className="py-2 px-2 font-bold uppercase text-right">
                  Écart
                </th>
                <th scope="col" className="py-2 px-2 font-bold uppercase">
                  Verdict
                </th>
              </tr>
            </thead>
            <tbody>
              {simulation.results.map((r) => (
                <tr key={r.method} className="border-t border-ink/10">
                  <th scope="row" className="py-2 px-2 font-normal align-top">
                    {r.label}
                  </th>
                  <td className="py-2 px-2 text-right tabular-nums align-top">
                    {r.value !== null && r.value > 0 ? (
                      formatWithUnit(r.value, "FCFA")
                    ) : (
                      <span className="italic text-ink/70">
                        {r.note ?? `${NOT_PROVIDED}${r.missing.length > 0 ? ` (manque : ${r.missing.join(", ")})` : ""}`}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2 text-right tabular-nums align-top">{gapText(r.gapPct)}</td>
                  <td className="py-2 px-2 align-top">
                    {r.verdict ? <span className={`inline-block border px-1.5 font-bold ${VERDICT_STYLES[r.verdict]}`}>{VERDICT_LABELS[r.verdict]}</span> : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
            {simulation.synthesis && (
              <tfoot>
                <tr className="border-t-2 border-ink font-bold">
                  <th scope="row" className="py-2 px-2">
                    Synthèse (moyenne de {simulation.synthesis.count} méthode{simulation.synthesis.count > 1 ? "s" : ""})
                  </th>
                  <td className="py-2 px-2 text-right tabular-nums">{formatWithUnit(simulation.synthesis.value, "FCFA")}</td>
                  <td className="py-2 px-2 text-right tabular-nums">{gapText(simulation.synthesis.gapPct)}</td>
                  <td className="py-2 px-2">
                    {simulation.synthesis.verdict ? (
                      <span className={`inline-block border px-1.5 ${VERDICT_STYLES[simulation.synthesis.verdict]}`}>{VERDICT_LABELS[simulation.synthesis.verdict]}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </Section>
  );
};
