import React from "react";
import type { FundamentalsResponse, RatioPosition, SectorPeersResponse } from "@/lib/brvm/types";
import { formatNumber } from "../../utils/fundamentalsFormat";
import { GlossaryHint } from "../GlossaryHint";
import { Section } from "./StockSections";

/** Ratios of each dimension, in display order; the ones of another grid are simply absent. */
export const DIMENSIONS: readonly { title: string; ratios: string[] }[] = [
  { title: "Rentabilité", ratios: ["roe", "roa", "netMargin", "operatingMargin", "grossMargin", "ebitdaMargin", "costIncome"] },
  { title: "Solidité", ratios: ["gearing", "netDebtToEbitda", "currentRatio", "solvencyRatio", "nplRatio", "costOfRiskRatio"] },
  { title: "Valorisation", ratios: ["per", "pb", "dividendYield"] },
  { title: "Croissance", ratios: ["revenueCagr", "netIncomeCagr"] },
];

const GROWTH_LABELS: Record<string, string> = {
  revenueCagr: "Croissance annuelle du chiffre d'affaires",
  netIncomeCagr: "Croissance annuelle du résultat net",
};

const SIDE_TEXT: Record<NonNullable<RatioPosition["side"]>, string> = {
  better: "▲ mieux placé",
  worse: "▼ moins bien placé",
  equal: "= à la médiane",
};

interface SectorPositionSectionProps {
  data: FundamentalsResponse;
  peers: SectorPeersResponse | null;
  isLoading: boolean;
  error: string | null;
}

/**
 * Section "Secteur": each ratio against the median of the sector, by dimension. There is no
 * overall score: the sectors are too small to rank companies reliably.
 */
export const SectorPositionSection: React.FC<SectorPositionSectionProps> = ({ data, peers, isLoading, error }) => {
  const positions = peers?.positions ?? {};
  const groups = DIMENSIONS.map(({ title, ratios }) => ({
    title,
    rows: ratios.flatMap((id) => {
      const position = positions[id];
      const ratio = data.analysis.latest.find((r) => r.id === id);
      return position ? [{ id, label: GROWTH_LABELS[id] ?? ratio?.label ?? id, unit: ratio?.unit ?? "%", ...position }] : [];
    }),
  })).filter((g) => g.rows.length > 0);

  return (
    <Section id="secteur" title="Position dans le secteur">
      {isLoading && !peers && <p role="status">Chargement de la comparaison…</p>}
      {error && <p role="alert">{error}</p>}
      {peers && groups.length === 0 && (
        <p>Comparaison impossible : moins de 3 valeurs de l'indice publient les mêmes ratios dans le secteur {peers.sector}.</p>
      )}
      {groups.length > 0 && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <caption className="sr-only">Ratios de {data.symbol} et médianes du secteur {data.grid}</caption>
              <thead>
                <tr className="bg-ink text-paper uppercase">
                  <th scope="col" className="px-1 py-2 sm:px-2">Ratio</th>
                  <th scope="col" className="px-1 py-2 sm:px-2 text-right">{data.symbol}</th>
                  <th scope="col" className="px-1 py-2 sm:px-2 text-right">Médiane</th>
                  <th scope="col" className="px-1 py-2 sm:px-2">Position</th>
                </tr>
              </thead>
              {groups.map((group) => (
                <tbody key={group.title}>
                  <tr className="bg-paper/60">
                    <th scope="rowgroup" colSpan={4} className="px-1 py-2 sm:px-2 uppercase">
                      {group.title}
                    </th>
                  </tr>
                  {group.rows.map((row) => (
                    <tr key={row.id} className="border-t border-ink/10">
                      <th scope="row" className="px-1 py-2 sm:px-2 font-normal">
                        {row.label}
                        <GlossaryHint id={row.id} />
                      </th>
                      <td className="px-1 py-2 sm:px-2 text-right font-bold tabular-nums whitespace-nowrap">
                        {formatNumber(row.value)} {row.unit}
                      </td>
                      <td className="px-1 py-2 sm:px-2 text-right tabular-nums whitespace-nowrap">
                        {formatNumber(row.median)} {row.unit}
                        <span className="block text-ink/70">{row.count} sociétés</span>
                      </td>
                      <td className={`px-1 py-2 sm:px-2 ${row.side === "better" ? "text-emerald-800" : row.side === "worse" ? "text-rose-800" : ""}`}>
                        {row.side ? SIDE_TEXT[row.side] : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          <p className="text-ink/80">
            « Mieux placé » suit le sens habituel du ratio : une marge plus haute, une dette ou un PER plus bas que la médiane. Un PER bas peut aussi
            signaler un risque. Seules les valeurs du BRVM 30 sont comparées, sur leur dernier exercice publié ; un ratio connu pour moins de 3 sociétés
            n'est pas affiché.
          </p>
        </>
      )}
    </Section>
  );
};
