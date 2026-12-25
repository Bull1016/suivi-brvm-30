import type { FundamentalsResponse, RatioPosition } from "@/lib/brvm/types";
import { formatNumber } from "./fundamentalsFormat";

/** Amount in MFCFA, in words ("394 milliards de FCFA"). */
function amountInWords(value: number): string {
  const abs = Math.abs(value);
  return abs >= 1000 ? `${formatNumber(abs / 1000, 1)} milliards de FCFA` : `${formatNumber(abs, 0)} millions de FCFA`;
}

/** Year-on-year change in words; "" when unknown. */
function changeInWords(growth: number | null): string {
  if (growth === null) return "";
  if (Math.abs(growth) < 1) return ", stable sur un an";
  return `, en ${growth > 0 ? "hausse" : "baisse"} de ${formatNumber(Math.abs(growth), 0)} % sur un an`;
}

/**
 * Two or three sentences on a stock, written by rules from its own ratios and the median of
 * its sector: no AI, no opinion. A sentence whose figures are missing is left out.
 */
export function buildBrief(data: FundamentalsResponse, positions: Record<string, RatioPosition> = {}): string[] {
  const { latestYear, latest, history } = data.analysis;
  if (latestYear === null) return [];
  const ratio = (id: string) => latest.find((r) => r.id === id)?.value ?? null;
  const line = (id: string) => history.find((l) => l.id === id);
  const sentences: string[] = [];

  const netIncome = line("netIncome")?.values.find((v) => v.year === latestYear)?.value ?? null;
  if (netIncome !== null && netIncome > 0) {
    const growth = line("netIncome")?.growth.find((g) => g.year === latestYear)?.value ?? null;
    const roe = ratio("roe");
    sentences.push(
      `En ${latestYear}, le bénéfice net atteint ${amountInWords(netIncome)}${changeInWords(growth)}${
        roe !== null ? `, soit ${formatNumber(roe, 1)} % des capitaux propres` : ""
      }.`
    );
  } else if (netIncome !== null) {
    sentences.push(netIncome === 0 ? `En ${latestYear}, le résultat net est nul.` : `En ${latestYear}, la société a perdu ${amountInWords(netIncome)}.`);
  }

  const per = ratio("per");
  if (per !== null) {
    const sector = positions.per;
    sentences.push(
      `Au cours actuel, l'action se paie ${formatNumber(per, 1)} fois le bénéfice ${latestYear}${
        sector ? `, contre ${formatNumber(sector.median, 1)} fois en médiane pour les ${sector.count} sociétés comparables de son secteur` : ""
      }.`
    );
  }

  const dividendYield = ratio("dividendYield");
  if (dividendYield !== null) {
    const known = (line("dps")?.values ?? []).filter((v) => v.value !== null);
    const paid = known.filter((v) => (v.value ?? 0) > 0).length;
    const regularity = known.length > 1 ? ` ; un dividende a été versé pour ${paid} des ${known.length} derniers exercices connus` : "";
    sentences.push(
      dividendYield > 0
        ? `Le dividende net de ${latestYear} représente ${formatNumber(dividendYield, 1)} % du cours${regularity}.`
        : `Aucun dividende n'a été versé pour ${latestYear}${regularity}.`
    );
  }
  return sentences;
}
