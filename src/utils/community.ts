import type { PostSubject, ReportReason } from "@/lib/brvm/types";
import { formatIndexValue, formatPrice, formatSessionDate } from "./formatters";

/** Indices a post can be about, with their usual name. */
export const INDEX_SUBJECTS: readonly { code: string; label: string }[] = [
  { code: "BRVM30", label: "Indice BRVM 30" },
  { code: "BRVMC", label: "Indice BRVM Composite" },
  { code: "BRVMPR", label: "Indice BRVM Prestige" },
];

/** Name of the index of a code; undefined for a stock. */
export const indexLabel = (code: string): string | undefined => INDEX_SUBJECTS.find((s) => s.code === code)?.label;

/** Price kept with a post ("25 000 FCFA au 24/12/2026"); null when it was unknown. */
export function subjectPrice({ code, price, priceDate }: PostSubject): string | null {
  if (price === null || !priceDate) return null;
  return `${indexLabel(code) ? `${formatIndexValue(price)} points` : formatPrice(price)} au ${formatSessionDate(priceDate)}`;
}

/** Turns the start of a Markdown text into plain text for the feed. */
export function plainExcerpt(markdown: string): string {
  return markdown
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*`~|]+|__/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reasons of a report, as members and operators read them. */
export const REPORT_REASONS: Readonly<Record<ReportReason, string>> = {
  spam: "Publicité ou arnaque",
  abuse: "Insulte, menace ou harcèlement",
  misinformation: "Fausse information ou manipulation de cours",
  personal_data: "Données personnelles",
  other: "Autre motif",
};
