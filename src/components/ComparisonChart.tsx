import React from "react";
import { continuousSessions, indexTo100, sessionsOfPeriod } from "@/lib/brvm/history";
import type { PricePoint } from "@/lib/brvm/types";
import { usePriceHistories } from "../hooks/usePriceHistories";
import { formatIndexValue, formatPercent, formatSessionDate } from "../utils/formatters";
import type { ChartRange } from "../utils/performance";
import { LineChart, type ChartSeries } from "./chart/LineChart";
import { RangePicker } from "./chart/RangePicker";

/** Index drawn as the reference line. */
const REFERENCE = "BRVM30";

/**
 * Sessions of each code over one range, all starting on the same date so that the base 100 is
 * comparable. A code whose history does not cover the range is listed in `missing`.
 */
export function comparableSessions(histories: Record<string, readonly PricePoint[]>, range: ChartRange) {
  const missing: string[] = [];
  const covered: [string, PricePoint[]][] = [];
  for (const [code, points] of Object.entries(histories)) {
    const sessions = range === "all" ? [...continuousSessions(points)] : sessionsOfPeriod(points, range);
    if (sessions && sessions.length > 1) covered.push([code, sessions]);
    else missing.push(code);
  }
  const start = covered.reduce((latest, [, sessions]) => (sessions[0][0] > latest ? sessions[0][0] : latest), "");
  const aligned: Record<string, PricePoint[]> = {};
  for (const [code, sessions] of covered) {
    // Without a trade on the common start, the last close before it is the base.
    const base = [...sessions].reverse().find(([date]) => date <= start)!;
    const kept: PricePoint[] = [[start, base[1], null], ...sessions.filter(([date]) => date > start)];
    if (kept.length > 1) aligned[code] = kept;
    else missing.push(code);
  }
  return { start, aligned, missing };
}

/** Prices of the compared stocks indexed to 100, with the BRVM 30 as reference (FEAT-06). */
export const ComparisonChart: React.FC<{ symbols: string[] }> = ({ symbols }) => {
  const key = symbols.join(",");
  const states = usePriceHistories([...symbols, REFERENCE]);
  const [chosen, setChosen] = React.useState<ChartRange | null>(null);

  const histories = React.useMemo(
    () =>
      Object.fromEntries(
        [...key.split(","), REFERENCE].map((code) => {
          const state = states[code];
          return [code, state?.status === "ready" ? state.data.points : []] as const;
        })
      ),
    [key, states]
  );
  const isCovered = (range: ChartRange) => {
    const { aligned } = comparableSessions(histories, range);
    return symbols.every((symbol) => aligned[symbol]);
  };
  const range: ChartRange = chosen ?? (isCovered("y1") ? "y1" : "all");
  const { start, aligned, missing } = React.useMemo(() => comparableSessions(histories, range), [histories, range]);
  const series = React.useMemo<ChartSeries[]>(
    () =>
      [...key.split(","), REFERENCE].flatMap((code, i) =>
        aligned[code]
          ? [
              {
                id: code,
                label: code === REFERENCE ? "BRVM 30" : code,
                // The color follows the position of the stock, whatever the others show.
                color: code === REFERENCE ? "var(--color-ink)" : `var(--chart-${i + 1})`,
                isReference: code === REFERENCE,
                points: indexTo100(aligned[code]),
              },
            ]
          : []
      ),
    [key, aligned]
  );

  if (Object.keys(states).length === 0 || Object.values(states).some((s) => s.status === "loading")) {
    return <p role="status">Chargement des historiques…</p>;
  }
  if (series.length === 0) return <p role="status">Historique des cours insuffisant pour tracer la comparaison.</p>;

  return (
    <section aria-labelledby="comparison-chart-title" className="space-y-3">
      <h3 id="comparison-chart-title" className="font-black uppercase tracking-wider">
        Cours en base 100
      </h3>
      <RangePicker value={range} onChange={setChosen} isAvailable={(id) => id === "all" || isCovered(id)} />
      <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Évolution sur la période">
        {series.map((s) => (
          <li key={s.id} className="flex items-center gap-1.5">
            <svg width="20" height="4" aria-hidden="true">
              <line x1="0" x2="20" y1="2" y2="2" stroke={s.color} strokeWidth="3" strokeDasharray={s.isReference ? "5 4" : undefined} />
            </svg>
            <span>{s.label}</span>
            <strong className="tabular-nums">{formatPercent(s.points[s.points.length - 1].value - 100)}</strong>
          </li>
        ))}
      </ul>
      <LineChart
        label={`Cours en base 100 au ${formatSessionDate(start)} : ${series.map((s) => s.label).join(", ")}`}
        series={series}
        formatValue={formatIndexValue}
      />
      <p className="text-ink/80">
        Base 100 au {formatSessionDate(start)}, dividendes non compris.
        {missing.length > 0 && ` Historique insuffisant : ${missing.map((code) => (code === REFERENCE ? "BRVM 30" : code)).join(", ")}.`}
      </p>
    </section>
  );
};
