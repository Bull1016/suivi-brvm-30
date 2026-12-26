import React from "react";
import { useElementWidth } from "../../hooks/useElementWidth";
import { nearestIndex, niceTicks } from "../../utils/chartScale";
import { formatSessionDate } from "../../utils/formatters";

/** One line of the chart; `points` are sorted by date. */
export interface ChartSeries {
  id: string;
  label: string;
  /** CSS color of the line. */
  color: string;
  isReference?: boolean;
  points: { date: string; value: number }[];
}

interface LineChartProps {
  /** Accessible name: what the chart shows, and over which dates. */
  label: string;
  series: ChartSeries[];
  formatValue: (value: number) => string;
  /** Labels of the value axis; plain numbers by default. */
  formatTick?: (value: number) => string;
  /** Traded shares by date, drawn on their own scale under the lines. */
  volumes?: ReadonlyMap<string, number>;
  /** Events marked on the date axis ("D": dividend), detailed in the tooltip. */
  markers?: { date: string; text: string }[];
}

const plainNumber = (value: number): string => new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(value);

const PLOT_HEIGHT = 220;
const VOLUME_HEIGHT = 44;
const MARGIN = { top: 10, right: 10, bottom: 24, left: 58 };

/**
 * Line chart in inline SVG (no external script: strict CSP), with a crosshair that follows the
 * pointer or the arrow keys. Every value is also given by the table shown next to the chart.
 */
export const LineChart: React.FC<LineChartProps> = ({ label, series, formatValue, formatTick = plainNumber, volumes, markers = [] }) => {
  const { ref, width } = useElementWidth<HTMLDivElement>(640);
  const [active, setActive] = React.useState<number | null>(null);

  const dates = React.useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort(), [series]);
  const times = React.useMemo(() => dates.map((date) => Date.parse(date)), [dates]);
  React.useEffect(() => setActive(null), [dates]);

  const values = series.flatMap((s) => s.points.map((p) => p.value));
  if (dates.length < 2) return null;

  const low = Math.min(...values);
  const high = Math.max(...values);
  const padding = (high - low || high * 0.02) * 0.06;
  const [yMin, yMax] = [low - padding, high + padding];
  const right = width - MARGIN.right;
  const x = (time: number) => MARGIN.left + ((time - times[0]) / (times[times.length - 1] - times[0])) * (right - MARGIN.left);
  const y = (value: number) => MARGIN.top + (1 - (value - yMin) / (yMax - yMin)) * (PLOT_HEIGHT - MARGIN.top);
  const volumeTop = PLOT_HEIGHT + 10;
  const axisY = volumes ? volumeTop + VOLUME_HEIGHT : PLOT_HEIGHT;
  const maxVolume = volumes ? Math.max(1, ...dates.map((d) => volumes.get(d) ?? 0)) : 1;

  const tickCount = Math.max(2, Math.min(6, Math.floor(width / 130)));
  const dateTicks = Array.from({ length: tickCount }, (_, i) => times[0] + ((times[times.length - 1] - times[0]) * i) / (tickCount - 1));
  const isLong = times[times.length - 1] - times[0] > 200 * 86_400_000;
  const tickLabel = (time: number) =>
    new Date(time).toLocaleDateString("fr-FR", isLong ? { month: "short", year: "numeric", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });

  const activeDate = active === null ? null : dates[active];
  // On a day without a trade, a line keeps its last close.
  const activeRows =
    activeDate === null
      ? []
      : series.flatMap((s) => {
          const point = [...s.points].reverse().find((p) => p.date <= activeDate);
          return point ? [{ series: s, point }] : [];
        });
  const activeMarkers = markers.filter((m) => m.date === activeDate);
  const activeX = active === null ? 0 : x(times[active]);

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const position = ((event.clientX - box.left) / box.width) * width;
    const ratio = (position - MARGIN.left) / (right - MARGIN.left);
    setActive(nearestIndex(times, times[0] + ratio * (times[times.length - 1] - times[0])));
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    const last = dates.length - 1;
    const current = active ?? last;
    const step = event.shiftKey ? 20 : 1;
    const next = { ArrowLeft: current - step, ArrowRight: current + step, Home: 0, End: last }[event.key];
    if (event.key === "Escape") setActive(null);
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.max(0, Math.min(last, next)));
  };

  return (
    <div ref={ref} className="relative">
      <div
        role="group"
        aria-label={`${label}. Flèches gauche et droite pour lire les valeurs.`}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
        className="focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
      >
        <svg
          viewBox={`0 0 ${width} ${axisY + MARGIN.bottom}`}
          className="block w-full h-auto touch-pan-y"
          aria-hidden="true"
          onPointerMove={onPointerMove}
          onPointerDown={onPointerMove}
          onPointerLeave={() => setActive(null)}
        >
          {niceTicks(yMin, yMax).map((tick) => (
            <g key={tick}>
              <line x1={MARGIN.left} x2={right} y1={y(tick)} y2={y(tick)} stroke="var(--color-ink)" strokeOpacity={0.12} />
              <text x={MARGIN.left - 6} y={y(tick)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--color-ink)" fillOpacity={0.75}>
                {formatTick(tick)}
              </text>
            </g>
          ))}
          {volumes && (
            <path
              d={dates
                .filter((date) => volumes.has(date))
                .map((date) => `M${x(Date.parse(date)).toFixed(1)},${axisY}v${(-(volumes.get(date)! / maxVolume) * VOLUME_HEIGHT).toFixed(1)}`)
                .join("")}
              stroke="var(--color-ink)"
              strokeOpacity={0.45}
              strokeWidth={Math.max(1, Math.min(8, ((right - MARGIN.left) / dates.length) * 0.6))}
            />
          )}
          {volumes && (
            <text x={MARGIN.left - 6} y={volumeTop + 8} textAnchor="end" fontSize={11} fill="var(--color-ink)" fillOpacity={0.75}>
              Volume
            </text>
          )}
          <line x1={MARGIN.left} x2={right} y1={axisY} y2={axisY} stroke="var(--color-ink)" strokeOpacity={0.5} />
          {dateTicks.map((time, i) => (
            <text
              key={time}
              x={x(time)}
              y={axisY + 16}
              textAnchor={i === 0 ? "start" : i === tickCount - 1 ? "end" : "middle"}
              fontSize={11}
              fill="var(--color-ink)"
              fillOpacity={0.75}
            >
              {tickLabel(time)}
            </text>
          ))}
          {series.map((s) => (
            <path
              key={s.id}
              d={s.points.map((p, i) => `${i ? "L" : "M"}${x(Date.parse(p.date)).toFixed(1)},${y(p.value).toFixed(1)}`).join("")}
              fill="none"
              stroke={s.color}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeDasharray={s.isReference ? "5 4" : undefined}
            />
          ))}
          {markers.map((m) => (
            <g key={m.date} transform={`translate(${x(Date.parse(m.date))},${PLOT_HEIGHT - 9})`}>
              <circle r={8} fill="var(--color-ink)" stroke="var(--color-white)" strokeWidth={2} />
              <text dy="0.35em" textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--color-paper)">
                D
              </text>
            </g>
          ))}
          {activeDate && (
            <g pointerEvents="none">
              <line x1={activeX} x2={activeX} y1={MARGIN.top} y2={axisY} stroke="var(--color-ink)" />
              {activeRows.map(({ series: s, point }) => (
                <circle key={s.id} cx={activeX} cy={y(point.value)} r={4} fill={s.color} stroke="var(--color-white)" strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>
      </div>
      <div
        role="status"
        className={
          activeDate
            ? "absolute top-2 z-10 pointer-events-none border-2 border-ink bg-white p-2 text-xs shadow-[2px_2px_0px_var(--color-ink)]"
            : "sr-only"
        }
        style={activeDate ? (activeX > width / 2 ? { right: width - activeX + 10 } : { left: activeX + 10 }) : undefined}
      >
        {activeDate && (
          <>
            <p className="text-ink/80">{formatSessionDate(activeDate)}</p>
            {activeRows.map(({ series: s, point }) => (
              <p key={s.id} className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="inline-block w-3 h-0.5" style={{ background: s.color }} aria-hidden="true" />
                <strong className="tabular-nums">{formatValue(point.value)}</strong>
                {series.length > 1 && <span className="text-ink/80">{s.label}</span>}
              </p>
            ))}
            {volumes?.has(activeDate) && (
              <p className="text-ink/80">{new Intl.NumberFormat("fr-FR").format(volumes.get(activeDate)!)} titres échangés</p>
            )}
            {activeMarkers.map((m) => (
              <p key={m.text}>{m.text}</p>
            ))}
          </>
        )}
      </div>
    </div>
  );
};
