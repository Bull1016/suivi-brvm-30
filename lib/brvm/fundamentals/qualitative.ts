/**
 * Qualitative profile (docs/PLAN_ANALYSE_FONDAMENTALE.md, phase 6, D8): parsing of the Gemini
 * answer, sanitizing of an operator's edits, and the diff journaled on validation. Pure functions.
 */
import type { AuditEntry, BulletinSource, QualitativeProfile } from "../types.js";

/** Text fields of the identity block (§1), besides the two years. */
export const IDENTITY_TEXT_FIELDS = ["activities", "marketPosition", "competitors"] as const;
/** Fields of the strategy block (§6). */
export const STRATEGY_FIELDS = [
  "competitiveAdvantage",
  "positioning",
  "competition",
  "dependency",
  "regulation",
  "investments",
  "innovation",
  "governance",
  "risks",
] as const;

/** Longest text kept for one field. */
export const MAX_FIELD_LENGTH = 2000;

/** Profile content without its status and dates. */
export type QualitativeContent = Pick<QualitativeProfile, "identity" | "strategy">;

/** Reports whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Plain text of a field: trimmed, without HTML tags or Markdown markers, bounded; null when empty. */
function cleanText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value
    .replace(/<[^>]*>/g, "")
    .replace(/\[(\d+(?:,\s*\d+)*)\]/g, "")
    .replace(/[*_`#]+/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
  if (text.length === 0 || /^(null|n\/a|non (confirmé|disponible|renseigné))\.?$/i.test(text)) return null;
  return text.slice(0, MAX_FIELD_LENGTH);
}

/** A plausible year (1800 to next year), else null. */
function cleanYear(value: unknown): number | null {
  const year = typeof value === "string" ? Number.parseInt(value, 10) : value;
  const max = new Date().getFullYear() + 1;
  return typeof year === "number" && Number.isInteger(year) && year >= 1800 && year <= max ? year : null;
}

/** Builds a clean profile content from untrusted input (Gemini answer or operator edits). */
export function sanitizeQualitativeContent(input: unknown): QualitativeContent {
  const root = isRecord(input) ? input : {};
  const identity = isRecord(root.identity) ? root.identity : {};
  const strategy = isRecord(root.strategy) ? root.strategy : {};
  return {
    identity: {
      foundedYear: cleanYear(identity.foundedYear),
      listingYear: cleanYear(identity.listingYear),
      activities: cleanText(identity.activities),
      marketPosition: cleanText(identity.marketPosition),
      competitors: cleanText(identity.competitors),
    },
    strategy: Object.fromEntries(STRATEGY_FIELDS.map((f) => [f, cleanText(strategy[f])])) as QualitativeContent["strategy"],
  };
}

/** Reports whether a content holds at least one value. */
export function hasQualitativeContent(content: QualitativeContent): boolean {
  return [...Object.values(content.identity), ...Object.values(content.strategy)].some((v) => v !== null);
}

/**
 * Reads the JSON object of a Gemini answer (plain JSON or inside a ```json block); null when
 * no object can be parsed or when it holds no value.
 */
export function parseQualitativeAnswer(text: string): QualitativeContent | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const candidate = fenced ?? text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  if (!candidate.trim().startsWith("{")) return null;
  try {
    const content = sanitizeQualitativeContent(JSON.parse(candidate));
    return hasQualitativeContent(content) ? content : null;
  } catch {
    return null;
  }
}

/** Keeps the sources the operator kept, among those of the proposal only (no new link). */
export function keptSources(proposed: readonly BulletinSource[], kept: unknown): BulletinSource[] {
  if (!Array.isArray(kept)) return [...proposed];
  const uris = new Set(kept.filter((u): u is string => typeof u === "string"));
  return proposed.filter((s) => uris.has(s.uri));
}

/** Journal entries of a validation: one per field that differs from the published profile. */
export function qualitativeAudit(
  symbol: string,
  before: QualitativeProfile | null,
  after: QualitativeProfile,
  now: string
): AuditEntry[] {
  const entries: AuditEntry[] = [];
  for (const block of ["identity", "strategy"] as const) {
    const next = after[block] as Record<string, unknown>;
    const previous = (before?.[block] ?? {}) as Record<string, unknown>;
    for (const [field, value] of Object.entries(next)) {
      const old = previous[field] ?? null;
      if (old !== value) entries.push({ at: now, symbol, path: `qualitative.${block}.${field}`, before: old, after: value });
    }
  }
  const oldSources = (before?.sources ?? []).map((s) => s.uri);
  const newSources = after.sources.map((s) => s.uri);
  if (JSON.stringify(oldSources) !== JSON.stringify(newSources)) {
    entries.push({ at: now, symbol, path: "qualitative.sources", before: oldSources, after: newSources });
  }
  entries.push({ at: now, symbol, path: "qualitative.status", before: before?.status ?? null, after: "validated" });
  return entries;
}
