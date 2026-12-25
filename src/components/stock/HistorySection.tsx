import React from "react";
import {
  computeTotalReturn,
  continuousSessions,
  periodPerformance,
  sessionsOfPeriod,
  type DividendPayment,
} from "@/lib/brvm/history";
import type { FundamentalsResponse, PricePoint } from "@/lib/brvm/types";
import { usePriceHistories } from "../../hooks/usePriceHistories";
import { formatPercent, formatPrice, formatSessionDate } from "../../utils/formatters";
import { formatNumber, NOT_PROVIDED } from "../../utils/fundamentalsFormat";
import { CHART_RANGES, TABLE_PERIODS, type ChartRange } from "../../utils/performance";
import { LineChart } from "../chart/LineChart";
import { RangePicker } from "../chart/RangePicker";
import { GlossaryHint } from "../GlossaryHint";
import { Section } from "./StockSections";

/** Above this number of sessions, the table keeps the last session of each month. */
const MAX_DAILY_ROWS = 70;

/** Rows of the table equivalent to the chart, newest first. */
export function historyRows(sessions: readonly PricePoint[]): PricePoint[] {
  const rows =
    sessions.length <= MAX_DAILY_ROWS
      ? [...sessions]
      : sessions.filter(([date], i) => i === sessions.length - 1 || sessions[i + 1][0].slice(0, 7) !== date.slice(0, 7));
  return rows.reverse();
}

/** One labelled figure of the section. */
const Figure: React.FC<{ label: string; hint?: string; value: string; detail?: string }> = ({ label, hint, value, detail }) => (
  <div className="border-b border-ink/10 py-1">
    <dt className="text-ink/80">
      {label}
      {hint && <GlossaryHint id={hint} />}
    </dt>
    <dd className="font-bold tabular-nums">
      {value}
      {detail && <span className="block font-normal text-ink/70">{detail}</span>}
    </dd>
  </div>
);

/** Section "Cours": price chart, performances, total return and risk of a stock (FEAT-06). */
export const HistorySection: React.FC<{ data: FundamentalsResponse }> = ({ data }) => {
  const history = usePriceHistories([data.symbol])[data.symbol];
  const [chosen, setChosen] = React.useState<ChartRange | null>(null);
  const points = React.useMemo(() => (history?.status === "ready" ? history.data.points : []), [history]);

  const rangeSessions = React.useCallback(
    (range: ChartRange) => (range === "all" ? [...continuousSessions(points)] : sessionsOfPeriod(points, range)),
    [points]
  );
  const range: ChartRange = chosen ?? (sessionsOfPeriod(points, "y1") ? "y1" : "all");
  const sessions = React.useMemo(() => rangeSessions(range) ?? [], [rangeSessions, range]);
  const series = React.useMemo(
    () => [{ id: data.symbol, label: data.symbol, color: "var(--chart-1)", points: sessions.map(([date, value]) => ({ date, value })) }],
    [data.symbol, sessions]
  );

  if (sessions.length < 2) {
    return (
      <Section id="cours" title="Cours">
        <p role="status">
          {history?.status === "error"
            ? "Historique des cours indisponible pour le moment."
            : history?.status === "ready"
              ? "Pas encore d'historique : il se constitue au fil des synchronisations."
              : "Chargement de l'historique…"}
        </p>
      </Section>
    );
  }

  const [start] = sessions[0];
  const [end, lastClose] = sessions[sessions.length - 1];
  const payments: DividendPayment[] = data.dividendEvents.map((e) => ({
    exDate: e.exDate,
    amount: e.basisUnverified ? null : e.netAdjustedAmount,
  }));
  const totalReturn = computeTotalReturn(sessions, payments);
  const volumes = new Map(sessions.flatMap(([date, , volume]) => (volume === null ? [] : [[date, volume] as const])));
  // A detachment is marked on the first session of its new price.
  const markers = data.dividendEvents.flatMap((e) => {
    const session = e.exDate > start && e.exDate <= end ? sessions.find(([date]) => date >= e.exDate) : undefined;
    const amount = e.netAdjustedAmount === null ? "montant net inconnu" : `${formatPrice(e.netAdjustedAmount)} net`;
    return session ? [{ date: session[0], text: `Dividende détaché : ${amount}` }] : [];
  });
  const risk = history?.status === "ready" ? history.data.risk : null;
  const rows = historyRows(sessions);
  const rangeName = CHART_RANGES.find((r) => r.id === range)!.name.toLowerCase();

  return (
    <Section id="cours" title="Cours">
      <RangePicker value={range} onChange={setChosen} isAvailable={(id) => id === "all" || rangeSessions(id) !== null} />
      <LineChart
        label={`Cours de clôture de ${data.symbol}, du ${formatSessionDate(start)} au ${formatSessionDate(end)}`}
        series={series}
        formatValue={formatPrice}
        volumes={volumes.size > 0 ? volumes : undefined}
        markers={markers}
      />
      <p className="text-ink/80">
        Clôtures ajustées des fractionnements, du {formatSessionDate(start)} au {formatSessionDate(end)}
        {markers.length > 0 && " ; « D » marque un détachement de dividende"}.
      </p>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2">
        <Figure label={`Cours seul, ${rangeName}`} value={formatPercent((lastClose / sessions[0][1] - 1) * 100)} />
        <Figure
          label="Dividendes réinvestis"
          hint="totalReturn"
          value={totalReturn ? formatPercent(totalReturn.value) : NOT_PROVIDED}
          detail={
            totalReturn
              ? `${totalReturn.dividends} dividende${totalReturn.dividends > 1 ? "s" : ""} net${totalReturn.dividends > 1 ? "s" : ""}, même période`
              : "détachements inconnus ou à vérifier"
          }
        />
        {TABLE_PERIODS.map(({ id, label }) => {
          const value = periodPerformance(points, id);
          return <Figure key={id} label={label} value={value === null ? "—" : formatPercent(value)} detail={value === null ? "historique trop court" : undefined} />;
        })}
      </dl>

      <h3 className="font-bold uppercase pt-1">Risque et liquidité</h3>
      {risk ? (
        <>
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-2">
            <Figure label="Volatilité annualisée" hint="volatility" value={`${formatNumber(risk.volatility, 1)} %`} />
            <Figure
              label="Pire baisse"
              hint="maxDrawdown"
              value={formatPercent(risk.maxDrawdown)}
              detail={risk.drawdownFrom && risk.drawdownTo ? `du ${formatSessionDate(risk.drawdownFrom)} au ${formatSessionDate(risk.drawdownTo)}` : undefined}
            />
            <Figure
              label="Séances sans échange"
              hint="untraded"
              value={risk.untradedShare === null ? NOT_PROVIDED : `${formatNumber(risk.untradedShare, 1)} %`}
            />
          </dl>
          <p className="text-ink/70">
            Calculé sur {risk.sessions} séances, du {formatSessionDate(risk.from)} au {formatSessionDate(risk.to)}.
          </p>
        </>
      ) : (
        <p>Historique trop court pour mesurer le risque.</p>
      )}

      <details>
        <summary className="min-h-[44px] flex items-center cursor-pointer font-bold underline">
          Voir les cours en tableau{rows.length < sessions.length && " (dernière séance de chaque mois)"}
        </summary>
        <div className="max-h-80 overflow-auto">
          <table className="w-full text-left border-collapse">
            <caption className="sr-only">Clôtures de {data.symbol}</caption>
            <thead>
              <tr className="border-b-2 border-ink">
                <th scope="col" className="p-2">Séance</th>
                <th scope="col" className="p-2 text-right">Clôture</th>
                <th scope="col" className="p-2 text-right">Titres échangés</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([date, close, volume]) => (
                <tr key={date} className="border-b border-ink/10 tabular-nums">
                  <td className="p-2">{formatSessionDate(date)}</td>
                  <td className="p-2 text-right">{formatPrice(close)}</td>
                  <td className="p-2 text-right">{volume === null ? "—" : formatNumber(volume, 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Section>
  );
};
