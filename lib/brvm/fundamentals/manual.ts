/**
 * Manual entry from /admin (docs/PLAN_ANALYSE_FONDAMENTALE.md, phase 3): validation of the
 * submitted values, application to the stored periods with journal entries (D18), and
 * corporate action validation. Pure functions: the service holds the locks and writes.
 */
import type {
  AccountsScope,
  AuditEntry,
  BalanceSheet,
  CashFlowStatement,
  CorporateAction,
  FinancialPeriod,
  PeriodKind,
} from "../types.js";
import { periodEndDate, shareBaseFactor } from "./adjust.js";
import { gridFieldPaths } from "./grids.js";

/** Accepted reporting periods. */
export const PERIOD_KINDS: readonly PeriodKind[] = ["FY", "H1", "Q1", "Q3", "9M"];
/** Perimeters an operator can choose ("unknown" is reserved to the Sika import). */
export const MANUAL_SCOPES: readonly AccountsScope[] = ["consolidated", "standalone"];
/** Relative gap accepted between total assets and total liabilities (equity included). */
export const BALANCE_TOLERANCE = 0.01;
/** Largest absolute amount accepted, far above any BRVM figure (in MFCFA or FCFA). */
const MAX_ABSOLUTE_VALUE = 1e12;

/** Validated manual entry for one period; `values` maps a field path to a number or null (cleared). */
export type ManualPeriodInput = {
  year: number;
  period: PeriodKind;
  scope: AccountsScope;
  /** undefined: unchanged; null: removed. */
  documentUrl?: string | null;
  values: Record<string, number | null>;
};

/** Validation outcome; `message` is shown to the operator. */
export type Validation<T> = { ok: true; value: T } | { ok: false; message: string };

/** Reports whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Validates a manual entry: known period, closed before `today` (ISO date), perimeter, an
 * https document URL, finite amounts on fields of the stock's grid only.
 */
export function validateManualPeriod(body: unknown, grid: string, today: string): Validation<ManualPeriodInput> {
  if (!isRecord(body)) return { ok: false, message: "Saisie invalide." };
  const { year, period, scope, documentUrl, values } = body;
  const maxYear = Number(today.slice(0, 4));
  if (typeof year !== "number" || !Number.isInteger(year) || year < 2000 || year > maxYear) {
    return { ok: false, message: `Exercice invalide (entre 2000 et ${maxYear}).` };
  }
  if (typeof period !== "string" || !PERIOD_KINDS.includes(period as PeriodKind)) {
    return { ok: false, message: "Période invalide." };
  }
  if (periodEndDate(year, period as PeriodKind) >= today) {
    return { ok: false, message: "La période n'est pas encore close." };
  }
  if (typeof scope !== "string" || !MANUAL_SCOPES.includes(scope as AccountsScope)) {
    return { ok: false, message: "Périmètre invalide : comptes consolidés ou sociaux." };
  }
  let url: string | null | undefined;
  if (documentUrl === null || documentUrl === "") url = null;
  else if (documentUrl !== undefined) {
    if (typeof documentUrl !== "string" || documentUrl.length > 500) return { ok: false, message: "URL du document invalide." };
    try {
      if (new URL(documentUrl).protocol !== "https:") return { ok: false, message: "L'URL du document doit être en https." };
    } catch {
      return { ok: false, message: "URL du document invalide." };
    }
    url = documentUrl;
  }
  if (!isRecord(values)) return { ok: false, message: "Montants invalides." };
  const allowed = gridFieldPaths(grid);
  const checked: Record<string, number | null> = {};
  for (const [path, value] of Object.entries(values)) {
    if (!allowed.has(path)) return { ok: false, message: `Champ inconnu pour la grille ${grid} : ${path}.` };
    if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > MAX_ABSOLUTE_VALUE)) {
      return { ok: false, message: `Montant invalide pour ${path}.` };
    }
    checked[path] = value;
  }
  return {
    ok: true,
    value: { year, period: period as PeriodKind, scope: scope as AccountsScope, documentUrl: url, values: checked },
  };
}

/** Empty balance sheet, so a first balance field creates a complete group. */
function emptyBalance(): BalanceSheet {
  return {
    totalAssets: null,
    fixedAssets: null,
    inventories: null,
    receivables: null,
    cash: null,
    currentAssets: null,
    equity: null,
    financialDebt: null,
    payables: null,
    currentLiabilities: null,
    totalLiabilities: null,
  };
}

/** Empty cash flow statement. */
function emptyCashFlow(): CashFlowStatement {
  return { operating: null, investing: null, financing: null, capex: null };
}

/** Empty period of the given kind. */
function emptyPeriod(input: ManualPeriodInput, now: string): FinancialPeriod {
  return {
    year: input.year,
    period: input.period,
    scope: input.scope,
    income: {
      revenue: null,
      costOfSales: null,
      operatingIncome: null,
      financialResult: null,
      preTaxIncome: null,
      netIncome: null,
      netIncomeGroupShare: null,
      ebitda: null,
      depreciation: null,
    },
    perShare: { eps: null, dps: null },
    fieldSources: {},
    updatedAt: now,
  };
}

/** Reads a numeric field of a period by its path ("income.revenue"). */
export function readPeriodField(period: FinancialPeriod, path: string): number | null {
  const [group, key] = path.split(".");
  const container = (period as unknown as Record<string, Record<string, number | null> | undefined>)[group];
  return container?.[key] ?? null;
}

/** Writes a numeric field of a period by its path, creating a complete group when missing. */
export function writePeriodField(period: FinancialPeriod, path: string, value: number | null): void {
  const [group, key] = path.split(".");
  const target = period as unknown as Record<string, Record<string, number | null> | undefined>;
  const base = target[group] ?? (group === "balance" ? emptyBalance() : group === "cashFlow" ? emptyCashFlow() : {});
  target[group] = { ...base, [key]: value };
}

/** Result of a manual entry: the new period list and its journal entries. */
export type ManualApplication = { financials: FinancialPeriod[]; audit: AuditEntry[]; period: FinancialPeriod };

/**
 * Applies a manual entry: each submitted field becomes "manual" (null clears it, so the Sika
 * import can fill it again), its discrepancy is dropped, and one journal entry is written
 * per change. Rejects an unbalanced balance sheet (tolerance 1 %).
 *
 * Confirming a Sika per-share amount (same value submitted) converts it from the current
 * share base, where Sika serves it, to the base of the period, where manual amounts are
 * stored, so that `adjustFinancialPeriod` does not divide it a second time (`actions`).
 */
export function applyManualPeriod(
  existing: readonly FinancialPeriod[],
  input: ManualPeriodInput,
  symbol: string,
  now: string,
  actions: readonly CorporateAction[] = []
): Validation<ManualApplication> {
  const financials = existing.map((p) => structuredClone(p));
  let period = financials.find((p) => p.year === input.year && p.period === input.period);
  const created = !period;
  period ??= emptyPeriod(input, now);
  const prefix = `financials.${input.year}.${input.period}`;
  const audit: AuditEntry[] = [];
  const log = (path: string, before: unknown, after: unknown) => {
    if (before !== after) audit.push({ at: now, symbol, path: `${prefix}.${path}`, before, after });
  };

  log("scope", created ? null : period.scope, input.scope);
  period.scope = input.scope;
  if (input.documentUrl !== undefined) {
    log("documentUrl", period.documentUrl ?? null, input.documentUrl);
    if (input.documentUrl === null) delete period.documentUrl;
    else period.documentUrl = input.documentUrl;
  }

  const sources = { ...period.fieldSources };
  const discrepancies = { ...period.discrepancies };
  const factor = shareBaseFactor(symbol, periodEndDate(input.year, input.period), actions);
  for (const [path, submitted] of Object.entries(input.values)) {
    const before = readPeriodField(period, path);
    const wasManual = sources[path] === "manual";
    if (before === submitted && (submitted === null || wasManual)) continue;
    let value = submitted;
    if (before === submitted) {
      // Same value as the Sika import: the operator confirms it, only its source changes.
      log(`${path}#source`, sources[path] ?? null, "manual");
      if (path.startsWith("perShare.") && value !== null && factor !== 1) {
        // Sika per-share amounts are on the current share base; manual ones on the period's.
        value = Math.round(value * factor * 100) / 100;
        log(path, before, value);
      }
    } else {
      log(path, before, value);
    }
    writePeriodField(period, path, value);
    if (value === null) delete sources[path];
    else sources[path] = "manual";
    delete discrepancies[path];
  }
  period.fieldSources = sources;
  if (Object.keys(discrepancies).length > 0) period.discrepancies = discrepancies;
  else delete period.discrepancies;

  const assets = period.balance?.totalAssets ?? null;
  const liabilities = period.balance?.totalLiabilities ?? null;
  if (assets !== null && liabilities !== null) {
    const scale = Math.max(Math.abs(assets), Math.abs(liabilities));
    if (scale > 0 && Math.abs(assets - liabilities) / scale > BALANCE_TOLERANCE) {
      return {
        ok: false,
        message: `Bilan déséquilibré : total actif ${assets} pour un total passif ${liabilities} (tolérance 1 %).`,
      };
    }
  }

  if (audit.length > 0) period.updatedAt = now;
  if (created) financials.push(period);
  financials.sort((a, b) => a.year - b.year || a.period.localeCompare(b.period));
  return { ok: true, value: { financials, audit, period } };
}

/** Validated request on the corporate actions list. */
export type CorporateActionRequest =
  | { kind: "add"; action: CorporateAction }
  | { kind: "remove"; symbol: string; date: string };

/** Reports whether an ISO date (YYYY-MM-DD) exists in the calendar. */
function isCalendarDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/**
 * Validates an add or remove request for a stock of the composition (`symbols`). An action
 * is only added once effective (date ≤ `today`, ISO): the price is still on the old share
 * base before, so a future action would distort every current-base amount.
 */
export function validateCorporateActionRequest(
  body: unknown,
  symbols: readonly string[],
  today?: string
): Validation<CorporateActionRequest> {
  if (!isRecord(body)) return { ok: false, message: "Requête invalide." };
  const symbol = typeof body.symbol === "string" ? body.symbol.trim().toUpperCase() : "";
  if (!symbols.includes(symbol)) return { ok: false, message: "Titre inconnu dans l'indice BRVM 30." };
  const date = typeof body.date === "string" ? body.date.trim() : "";
  if (!isCalendarDate(date)) return { ok: false, message: "Date invalide (AAAA-MM-JJ)." };
  if (body.kind === "remove") return { ok: true, value: { kind: "remove", symbol, date } };
  if (body.kind !== "add") return { ok: false, message: "Action inconnue." };
  if (today !== undefined && date > today) {
    return { ok: false, message: "Date d'effet future : enregistrez l'opération une fois effective." };
  }
  const factor = body.factor;
  if (typeof factor !== "number" || !Number.isFinite(factor) || factor <= 0 || factor === 1 || factor > 1000) {
    return { ok: false, message: "Facteur invalide : nombre positif différent de 1 (10 pour un fractionnement 10 pour 1)." };
  }
  const label = typeof body.label === "string" ? body.label.trim() : "";
  if (label.length === 0 || label.length > 120) return { ok: false, message: "Libellé requis (120 caractères au plus)." };
  return { ok: true, value: { kind: "add", action: { symbol, date, factor, label } } };
}
