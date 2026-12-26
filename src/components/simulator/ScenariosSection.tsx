import React from "react";
import { formatPercent, formatSessionDate } from "../../utils/formatters";
import { MIN_SCENARIOS, type Scenarios } from "../../utils/simulation";
import { GlossaryHint } from "../GlossaryHint";
import { formatAmount } from "./ReplaySection";

/** Durations offered: the history (about five years) holds too few longer periods. */
export const SCENARIO_YEARS = [1, 2, 3] as const;

const CASES = [
  { id: "best", label: "Favorable", detail: "meilleure période" },
  { id: "median", label: "Médian", detail: "au milieu du classement" },
  { id: "worst", label: "Défavorable", detail: "pire période" },
] as const;

/** Reliability in words, from the number of periods that do not overlap. */
export function reliability(distinct: number): string {
  if (distinct >= 4) return "correcte";
  return distinct >= 2 ? "limitée" : "faible";
}

interface ScenariosSectionProps {
  years: number;
  onYearsChange: (years: number) => void;
  scenarios: Scenarios;
}

/** Section "Scénarios": the same plan started on each month of the history. */
export const ScenariosSection: React.FC<ScenariosSectionProps> = ({ years, onYearsChange, scenarios }) => {
  const id = React.useId();
  const { count, distinct, losses, cases } = scenarios;
  const duration = `${years} an${years > 1 ? "s" : ""}`;
  return (
    <section aria-labelledby={`${id}-title`} className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5 space-y-4">
      <h2 id={`${id}-title`} className="text-sm font-black uppercase tracking-wider font-sans">
        Et en commençant à un autre moment ?
      </h2>
      <p>Le même placement, démarré chaque mois de l'historique et gardé pendant la durée choisie.</p>
      <div role="group" aria-label="Durée du placement" className="flex gap-1.5">
        {SCENARIO_YEARS.map((y) => (
          <button
            key={y}
            type="button"
            onClick={() => onYearsChange(y)}
            aria-pressed={years === y}
            className={`h-11 px-3 border-2 border-ink font-bold cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
              years === y ? "bg-ink text-paper" : "bg-white hover:bg-slate-50"
            }`}
          >
            {y} an{y > 1 ? "s" : ""}
          </button>
        ))}
      </div>
      {!cases ? (
        <p role="status">
          {count === 0 ? "Aucune période" : `Seulement ${count} période${count > 1 ? "s" : ""}`} de {duration} dans l'historique commun à ces titres : il en faut au
          moins {MIN_SCENARIOS} pour en tirer des scénarios. Choisissez une durée plus courte ou retirez le titre coté le plus récemment.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <caption className="sr-only">Scénarios sur {duration}</caption>
              <thead>
                <tr className="bg-ink text-paper uppercase">
                  <th scope="col" className="p-2">Scénario</th>
                  <th scope="col" className="p-2 text-right">Valeur finale</th>
                  <th scope="col" className="p-2 text-right">Gain</th>
                  <th scope="col" className="p-2 text-right">Pire baisse</th>
                  <th scope="col" className="p-2">Période</th>
                </tr>
              </thead>
              <tbody>
                {CASES.map((c) => {
                  const outcome = cases[c.id];
                  return (
                    <tr key={c.id} className="border-b border-ink/10">
                      <th scope="row" className="p-2">
                        {c.label}
                        <span className="block font-normal text-ink/70">{c.detail}</span>
                      </th>
                      <td className="p-2 text-right font-bold tabular-nums whitespace-nowrap">{formatAmount(outcome.value)}</td>
                      <td className="p-2 text-right font-bold tabular-nums whitespace-nowrap">{formatPercent(outcome.gainPct)}</td>
                      <td className="p-2 text-right tabular-nums whitespace-nowrap">{formatPercent(outcome.maxDrawdown)}</td>
                      <td className="p-2 tabular-nums">
                        {formatSessionDate(outcome.start)} – {formatSessionDate(outcome.end)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p>
            <strong>{losses === 0 ? "Aucune" : losses}</strong> des {count} périodes testées {losses > 1 ? "se sont terminées" : "s'est terminée"} en perte.
          </p>
          <p>
            <strong>Fiabilité {reliability(distinct)}</strong>
            <GlossaryHint id="scenarios" /> : {count} périodes testées, mais elles se chevauchent ; {distinct} seulement {distinct > 1 ? "tiennent" : "tient"} bout à
            bout dans l'historique. Toutes viennent des mêmes années récentes : une crise plus ancienne ou à venir peut donner bien pire.
          </p>
        </>
      )}
    </section>
  );
};
