import React from "react";
import type { PricePoint } from "@/lib/brvm/types";
import { formatPercent, formatPrice, formatSessionDate } from "../../utils/formatters";
import { formatNumber } from "../../utils/fundamentalsFormat";
import { followIndex, type Simulation } from "../../utils/simulation";
import { LineChart, type ChartSeries } from "../chart/LineChart";
import { GlossaryHint } from "../GlossaryHint";

/** Rounded amount: the cents of a simulation mean nothing. */
export const formatAmount = (value: number): string => formatPrice(Math.round(value));

const compactAmount = (value: number): string => new Intl.NumberFormat("fr-FR", { notation: "compact", maximumFractionDigits: 2 }).format(value);

/** One figure of the result. */
const Figure: React.FC<{ label: string; hint?: string; value: string; detail?: string }> = ({ label, hint, value, detail }) => (
  <div className="border-b border-ink/10 py-1">
    <dt className="text-ink/80">
      {label}
      {hint && <GlossaryHint id={hint} />}
    </dt>
    <dd className="text-sm font-bold tabular-nums">
      {value}
      {detail && <span className="block text-xs font-normal text-ink/70">{detail}</span>}
    </dd>
  </div>
);

interface ReplaySectionProps {
  result: Simulation | null;
  index: readonly PricePoint[];
  /** Earliest and latest start dates (YYYY-MM-DD). */
  first: string;
  last: string;
  start: string;
  onStartChange: (date: string) => void;
}

/** Section "Rejeu du passé": what the plan would have become since a date. */
export const ReplaySection: React.FC<ReplaySectionProps> = ({ result, index, first, last, start, onStartChange }) => {
  const id = React.useId();
  const benchmark = React.useMemo(() => (result ? followIndex(result.timeline, index) : null), [result, index]);
  const series = React.useMemo<ChartSeries[]>(
    () =>
      result
        ? [
            { id: "plan", label: "Votre placement", color: "var(--chart-1)", points: result.timeline },
            ...(benchmark ? [{ id: "index", label: "BRVM 30", color: "var(--chart-2)", points: benchmark }] : []),
            {
              id: "invested",
              label: "Sommes versées",
              color: "var(--color-ink)",
              isReference: true,
              points: result.timeline.map(({ date, invested }) => ({ date, value: invested })),
            },
          ]
        : [],
    [result, benchmark]
  );
  const benchmarkEnd = benchmark?.at(-1)?.value;
  // The table keeps the last session of each month, newest first.
  const rows = (result?.timeline ?? [])
    .map((point, i) => ({ ...point, index: benchmark?.[i].value ?? null }))
    .filter((point, i, all) => i === all.length - 1 || all[i + 1].date.slice(0, 7) !== point.date.slice(0, 7))
    .reverse();
  const unbought = result?.positions.filter((p) => p.shares === 0).map((p) => p.symbol) ?? [];

  return (
    <section aria-labelledby={`${id}-title`} className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5 space-y-4">
      <h2 id={`${id}-title`} className="text-sm font-black uppercase tracking-wider font-sans">
        Rejeu du passé
      </h2>
      <div>
        <label htmlFor={`${id}-start`} className="font-bold">
          Début du placement
        </label>
        <input
          id={`${id}-start`}
          type="date"
          min={first}
          max={last}
          value={start}
          onChange={(e) => e.target.value && onStartChange(e.target.value)}
          className="block h-11 border-2 border-ink bg-white px-2 font-bold"
        />
        <p className="text-ink/70">Historique commun à ces titres : à partir du {formatSessionDate(first)}.</p>
      </div>
      {!result ? (
        <p role="status">Choisissez une date de début entre le {formatSessionDate(first)} et la veille de la dernière séance ({formatSessionDate(last)}).</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2">
            <Figure label="Valeur finale" value={formatAmount(result.value)} detail={`pour ${formatAmount(result.invested)} versés`} />
            <Figure label="Gain ou perte" value={formatAmount(result.value - result.invested)} detail={formatPercent(result.gainPct)} />
            <Figure
              label="Par an"
              hint="annualizedReturn"
              value={result.annualizedPct === null ? "—" : formatPercent(result.annualizedPct)}
              detail={result.annualizedPct === null ? "moins d'un an" : undefined}
            />
            <Figure label="Pire baisse" hint="maxDrawdown" value={formatPercent(result.maxDrawdown)} />
            <Figure label="Dividendes nets reçus" value={formatAmount(result.dividends)} />
            <Figure label="Frais de courtage" value={formatAmount(result.fees)} />
            <Figure label="Liquidités restantes" value={formatAmount(result.cash)} />
            <Figure
              label="Même placement au BRVM 30"
              value={benchmarkEnd === undefined ? "—" : formatAmount(benchmarkEnd)}
              detail={benchmarkEnd === undefined ? "indice non disponible à cette date" : `${formatPercent((benchmarkEnd / result.invested - 1) * 100)}, hors dividendes et frais`}
            />
          </dl>
          {unbought.length > 0 && (
            <p role="status" className="font-bold">
              Aucune action achetée pour {unbought.join(", ")} : la somme prévue ne suffit pas pour une action entière.
            </p>
          )}
          <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Courbes">
            {series.map((s) => (
              <li key={s.id} className="flex items-center gap-1.5">
                <svg width="20" height="4" aria-hidden="true">
                  <line x1="0" x2="20" y1="2" y2="2" stroke={s.color} strokeWidth="3" strokeDasharray={s.isReference ? "5 4" : undefined} />
                </svg>
                {s.label}
              </li>
            ))}
          </ul>
          <LineChart
            label={`Valeur du placement du ${formatSessionDate(result.start)} au ${formatSessionDate(result.end)}`}
            series={series}
            formatValue={formatAmount}
            formatTick={compactAmount}
          />
          <p className="text-ink/80">
            Actions détenues au {formatSessionDate(result.end)} :{" "}
            {result.positions.map((p) => `${formatNumber(p.shares, 0)} ${p.symbol} (${formatAmount(p.value)})`).join(", ")}.
          </p>
          <details>
            <summary className="min-h-[44px] inline-flex items-center font-bold underline cursor-pointer">Voir les valeurs mois par mois</summary>
            <div className="overflow-x-auto max-h-96">
              <table className="w-full text-right border-collapse">
                <caption className="sr-only">Valeur du placement en fin de mois</caption>
                <thead>
                  <tr className="bg-ink text-paper uppercase">
                    <th scope="col" className="p-2 text-left">Séance</th>
                    <th scope="col" className="p-2">Versé</th>
                    <th scope="col" className="p-2">Placement</th>
                    <th scope="col" className="p-2">BRVM 30</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.date} className="border-b border-ink/10 tabular-nums">
                      <th scope="row" className="p-2 text-left font-normal">{formatSessionDate(row.date)}</th>
                      <td className="p-2">{formatNumber(row.invested, 0)}</td>
                      <td className="p-2 font-bold">{formatNumber(row.value, 0)}</td>
                      <td className="p-2">{row.index === null ? "—" : formatNumber(row.index, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
};
