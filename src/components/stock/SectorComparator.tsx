import React from "react";
import { BarChartHorizontal, X } from "lucide-react";
import type { SectorPeer, SectorPeersResponse } from "@/lib/brvm/types";
import { useModalDialog } from "../../hooks/useModalDialog";
import { stockPageUrl } from "../../utils/route";
import { formatNumber, NOT_PROVIDED } from "../../utils/fundamentalsFormat";

/** Metric compared across the sector. */
export type ComparedMetric = "per" | "beta";

const METRICS: Record<ComparedMetric, { title: string; label: string; unit: string; value: (p: SectorPeer) => number | null }> = {
  per: { title: "PER", label: "PER", unit: " x", value: (p) => p.per },
  beta: { title: "bêta 1 an", label: "Bêta 1 an", unit: "", value: (p) => p.beta1y },
};

/** Button opening a sector comparator; sized as a 44 px target without growing its row. */
export const CompareButton: React.FC<{ metric: ComparedMetric; onOpen: (metric: ComparedMetric) => void }> = ({ metric, onOpen }) => (
  <button
    type="button"
    onClick={() => onOpen(metric)}
    aria-label={`Comparer le ${METRICS[metric].title} aux sociétés du même secteur`}
    title={`Comparer le ${METRICS[metric].title} au secteur`}
    aria-haspopup="dialog"
    className="-my-3 ml-1 inline-flex h-11 w-11 items-center justify-center align-middle text-ink/70 hover:text-ink cursor-pointer"
  >
    <span className="inline-flex h-6 w-6 items-center justify-center border border-ink bg-white hover:bg-slate-50">
      <BarChartHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
    </span>
  </button>
);

/** Formats a compared value ("16,01 x", "0,2"); null → "non renseigné". */
function formatValue(metric: ComparedMetric, value: number | null): string {
  return value === null ? NOT_PROVIDED : `${formatNumber(value)}${METRICS[metric].unit}`;
}

/** Sector reference lines shown above the table. */
function referenceLines(metric: ComparedMetric, data: SectorPeersResponse): { label: string; value: string; detail: string }[] {
  const a = data.aggregates;
  if (metric === "per") {
    return [
      {
        label: "PER du secteur",
        value: formatValue("per", a.per),
        detail: `capitalisation totale / bénéfices totaux, sur ${a.perCount} société(s) au PER significatif`,
      },
      { label: "PER médian", value: formatValue("per", a.medianPer), detail: "" },
    ];
  }
  return [
    { label: "Bêta médian du secteur", value: formatValue("beta", a.medianBeta), detail: `sur ${a.betaCount} société(s)` },
    { label: "Bêta pondéré par la capitalisation", value: formatValue("beta", a.weightedBeta), detail: "" },
  ];
}

/** Table of the sector's stocks, sorted by value (missing ones last), the current stock highlighted. */
const PeersTable: React.FC<{ metric: ComparedMetric; data: SectorPeersResponse }> = ({ metric, data }) => {
  const read = METRICS[metric].value;
  const rows = [...data.peers].sort((x, y) => {
    const a = read(x);
    const b = read(y);
    if (a === null || b === null) return a === null ? (b === null ? 0 : 1) : -1;
    return a - b;
  });
  const max = Math.max(0, ...rows.map((p) => Math.abs(read(p) ?? 0)));
  const reference = metric === "per" ? data.aggregates.per : data.aggregates.medianBeta;
  return (
    <table className="w-full border-collapse">
      <caption className="sr-only">
        {METRICS[metric].label} des sociétés du secteur {data.sector}
      </caption>
      <thead>
        <tr className="bg-ink text-paper">
          <th scope="col" className="py-2 px-2 text-left font-bold uppercase">
            Société
          </th>
          <th scope="col" className="py-2 px-2 text-right font-bold uppercase">
            {METRICS[metric].label}
          </th>
          <th scope="col" className="py-2 px-2 w-2/5">
            <span className="sr-only">Barre</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const value = read(p);
          const current = p.symbol === data.symbol;
          const width = value !== null && max > 0 ? `${(Math.abs(value) / max) * 100}%` : "0%";
          const note = metric === "per" && value === null && p.perNote ? p.perNote : null;
          return (
            <tr key={p.symbol} className={`border-t border-ink/10 ${current ? "bg-amber-50 font-bold" : ""}`} aria-current={current ? "true" : undefined}>
              <th scope="row" className="py-1.5 px-2 text-left font-normal">
                {current ? (
                  <span className="font-bold">{p.symbol}</span>
                ) : (
                  <a href={stockPageUrl(p.symbol)} className="font-bold underline hover:no-underline">
                    {p.symbol}
                  </a>
                )}
                <span className="block font-sans text-ink/80">{p.name}</span>
              </th>
              <td className={`py-1.5 px-2 text-right tabular-nums whitespace-nowrap ${value === null ? "italic text-ink/60 font-normal" : ""}`}>
                {note ?? formatValue(metric, value)}
                {metric === "per" && value !== null && p.perYear !== null && <span className="block font-normal text-ink/60">exercice {p.perYear}</span>}
              </td>
              <td className="py-1.5 px-2" aria-hidden="true">
                <div className="h-3 bg-ink/5">
                  <div className={`h-3 ${current ? "bg-amber-500" : "bg-ink/60"}`} style={{ width }} />
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
      {reference !== null && max > 0 && (
        <tfoot>
          <tr className="border-t-2 border-ink">
            <th scope="row" className="py-1.5 px-2 text-left font-bold uppercase">
              {metric === "per" ? "Secteur" : "Médiane"}
            </th>
            <td className="py-1.5 px-2 text-right tabular-nums font-bold">{formatValue(metric, reference)}</td>
            <td className="py-1.5 px-2" aria-hidden="true">
              <div className="h-3 bg-ink/5">
                <div className="h-3 bg-purple-600" style={{ width: `${Math.min(100, (Math.abs(reference) / max) * 100)}%` }} />
              </div>
            </td>
          </tr>
        </tfoot>
      )}
    </table>
  );
};

/**
 * Modal comparing the PER or the beta of a stock with the other stocks of its sector in the
 * BRVM 30, with the sector's own figure (aggregate PER, median and weighted beta).
 */
export const SectorComparator: React.FC<{
  metric: ComparedMetric | null;
  data: SectorPeersResponse | null;
  isLoading: boolean;
  error: string | null;
  onClose: () => void;
}> = ({ metric, data, isLoading, error, onClose }) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  useModalDialog(metric !== null, dialogRef, closeButtonRef, onClose);

  if (metric === null) return null;

  return (
    <>
      <div className="fixed inset-0 bg-scrim/60 z-40" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="sector-comparator-title"
        tabIndex={-1}
        className="fixed z-50 inset-x-3 top-1/2 -translate-y-1/2 mx-auto max-w-2xl max-h-[90vh] overflow-y-auto bg-white border-4 border-ink shadow-[6px_6px_0px_var(--color-ink)] font-mono text-xs text-ink"
      >
        <div className="p-4 sm:p-5 border-b-2 border-ink flex items-center justify-between gap-2 bg-paper/40">
          <h2 id="sector-comparator-title" className="text-sm font-black uppercase tracking-wider">
            {METRICS[metric].label} — secteur {data?.sector ?? ""}
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Fermer la comparaison"
            className="h-11 w-11 shrink-0 inline-flex items-center justify-center border-2 border-ink bg-white hover:bg-slate-50 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          {isLoading && !data && <p role="status">Chargement de la comparaison…</p>}
          {error && (
            <p role="alert" className="text-rose-800">
              {error}
            </p>
          )}
          {data && (
            <>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
                {referenceLines(metric, data).map((line) => (
                  <div key={line.label} className="border-b border-ink/10 py-1">
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink/80">{line.label}</dt>
                      <dd className="font-bold text-right">{line.value}</dd>
                    </div>
                    {line.detail && <p className="text-ink/60">{line.detail}</p>}
                  </div>
                ))}
              </dl>
              <div className="overflow-x-auto">
                <PeersTable metric={metric} data={data} />
              </div>
              <p className="text-ink/70">
                {metric === "per"
                  ? "PER calculé sur le cours actuel et le dernier exercice annuel de chaque société ; les sociétés en perte n'ont pas de PER significatif."
                  : "Bêta sur 1 an publié par Sika Finance."}{" "}
                Seules les valeurs de l'indice BRVM 30 sont comparées.
              </p>
            </>
          )}
        </div>
      </div>
    </>
  );
};
