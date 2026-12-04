import type { RatioUnit } from "@/lib/brvm/types";

/** Text shown for a value that is not available (plan phase 5). */
export const NOT_PROVIDED = "non renseigné";

/** Formats a number in French with at most `digits` decimals. */
export function formatNumber(value: number, digits = 2): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: digits }).format(value);
}

/** Formats a value with its unit; null → "non renseigné". */
export function formatWithUnit(value: number | null | undefined, unit: RatioUnit | "titres" | "nombre"): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return NOT_PROVIDED;
  switch (unit) {
    case "%":
      return `${formatNumber(value)} %`;
    case "x":
      return `${formatNumber(value)} x`;
    case "FCFA":
      return `${formatNumber(value)} FCFA`;
    case "MFCFA":
      return `${formatNumber(value, 0)} MFCFA`;
    case "jours":
      return `${formatNumber(value, 0)} jours`;
    case "titres":
      return `${formatNumber(value, 0)} titres`;
    default:
      return formatNumber(value);
  }
}

/** Origin of a displayed value. */
export type Provenance = "sika" | "manual" | "computed" | "adjusted";

/** Short label of each origin, shown next to the value. */
export const PROVENANCE_LABELS: Record<Provenance, string> = {
  sika: "Sika",
  manual: "Saisie",
  computed: "Calcul",
  adjusted: "Ajusté",
};
