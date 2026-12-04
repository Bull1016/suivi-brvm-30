import React from "react";
import { Save } from "lucide-react";
import type { AccountsScope, PeriodKind, ServedFinancialPeriod } from "@/lib/brvm/types";
import { gridFieldGroups } from "@/lib/brvm/fundamentals/grids";
import { readPeriodField } from "@/lib/brvm/fundamentals/manual";
import { adminCall, parseAmountInput } from "../../utils/adminApi";

/** Labels of the reporting periods. */
export const PERIOD_LABELS: Record<PeriodKind, string> = {
  FY: "Exercice annuel",
  H1: "1er semestre",
  Q1: "1er trimestre",
  Q3: "3e trimestre",
  "9M": "9 mois",
};

/** Labels of the accounts perimeters (D10). */
const SCOPE_LABELS: Record<AccountsScope, string> = {
  consolidated: "Consolidés",
  standalone: "Sociaux",
  unknown: "Non précisé (import Sika)",
};

/** Key of a period in the selector. */
const periodKey = (p: { year: number; period: PeriodKind }) => `${p.year}-${p.period}`;

/** Value shown in an input: stored per-share amounts (base of the period), other fields as stored. */
function initialValue(period: ServedFinancialPeriod | undefined, path: string): string {
  if (!period) return "";
  const value = path.startsWith("perShare.")
    ? period.storedPerShare[path.slice("perShare.".length) as "eps" | "dps"]
    : readPeriodField(period, path);
  return value === null || value === undefined ? "" : String(value).replace(".", ",");
}

/**
 * Manual amount of a discrepancy on the share base of the Sika amount: manual per-share
 * amounts are stored on the base of their period, Sika ones on the current base (D12).
 */
function manualOnSikaBase(period: ServedFinancialPeriod | undefined, path: string, manual: number): number {
  if (!period || !path.startsWith("perShare.") || period.perShareAdjustment === 1) return manual;
  return Math.round((manual / period.perShareAdjustment) * 100) / 100;
}

type Props = {
  symbol: string;
  grid: string;
  financials: ServedFinancialPeriod[];
  token: string;
  onSaved: () => void;
};

/**
 * Manual entry of one reporting period (plan phase 3): fields generated from the stock's
 * grid, Sika values shown with their source and any gap (D11). Only the fields the operator
 * edits are sent; an emptied field clears the manual value.
 */
export const PeriodEditor: React.FC<Props> = ({ symbol, grid, financials, token, onSaved }) => {
  const [selected, setSelected] = React.useState<string>(financials[0] ? periodKey(financials[0]) : "new");
  const [newYear, setNewYear] = React.useState(String(new Date().getFullYear() - 1));
  const [newPeriod, setNewPeriod] = React.useState<PeriodKind>("FY");
  const current = financials.find((p) => periodKey(p) === selected);
  const [scope, setScope] = React.useState<string>("");
  const [documentUrl, setDocumentUrl] = React.useState("");
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [edited, setEdited] = React.useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ text: string; ok: boolean } | null>(null);
  const groups = React.useMemo(() => gridFieldGroups(grid), [grid]);
  /** Period just saved, kept selected while the refreshed list does not hold it yet. */
  const justSaved = React.useRef<string | null>(null);
  /** Stock and period whose values fill the form, to tell a refresh from a period change. */
  const shownKey = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (selected === "new" || financials.some((p) => periodKey(p) === selected)) {
      if (justSaved.current === selected) justSaved.current = null;
      return;
    }
    if (justSaved.current === selected) return;
    setSelected(financials[0] ? periodKey(financials[0]) : "new");
  }, [financials, selected]);

  React.useEffect(() => {
    const key = `${symbol}:${current ? periodKey(current) : "new"}`;
    const refresh = shownKey.current === key;
    shownKey.current = key;
    // A refresh of the same period (e.g. after a corporate action) keeps the fields being edited.
    setValues((previous) => {
      const next: Record<string, string> = {};
      for (const group of groups) {
        for (const f of group.fields) next[f.path] = refresh && edited.has(f.path) ? previous[f.path] ?? "" : initialValue(current, f.path);
      }
      return next;
    });
    if (refresh) return;
    setEdited(new Set());
    setScope(current && current.scope !== "unknown" ? current.scope : "");
    setDocumentUrl(current?.documentUrl ?? "");
  }, [symbol, current, groups, edited]);

  const onChange = (path: string, text: string) => {
    setValues((v) => ({ ...v, [path]: text }));
    setEdited((e) => new Set(e).add(path));
  };

  const save = async () => {
    setMessage(null);
    const payload: Record<string, number | null> = {};
    for (const path of edited) {
      const parsed = parseAmountInput(values[path] ?? "");
      if (parsed !== null && Number.isNaN(parsed)) {
        setMessage({ text: `Montant invalide : ${path}.`, ok: false });
        return;
      }
      payload[path] = parsed;
    }
    const year = current ? current.year : Number(newYear);
    const period = current ? current.period : newPeriod;
    setIsSaving(true);
    const result = await adminCall(`/api/brvm30/fundamentals/${encodeURIComponent(symbol)}`, token, {
      method: "POST",
      body: { year, period, scope, documentUrl: documentUrl.trim(), values: payload },
      fallback: "Enregistrement refusé.",
    });
    setIsSaving(false);
    setMessage({ text: result.message, ok: result.ok });
    if (result.ok) {
      // Saved: the refreshed values replace the form, and the period stays selected.
      setEdited(new Set());
      justSaved.current = `${year}-${period}`;
      setSelected(`${year}-${period}`);
      onSaved();
    }
  };

  return (
    <section aria-labelledby="period-editor-title" className="border-2 border-ink bg-white p-3 space-y-3">
      <h3 id="period-editor-title" className="font-bold uppercase tracking-wider">
        Saisie des comptes (montants en MFCFA)
      </h3>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="period-select">Période</label>
          <select id="period-select"
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className="h-11 bg-white border-2 border-ink px-2"
          >
            {financials.map((p) => (
              <option key={periodKey(p)} value={periodKey(p)}>
                {p.year} — {PERIOD_LABELS[p.period]}
              </option>
            ))}
            <option value="new">Nouvelle période…</option>
          </select>
        </div>
        {selected === "new" && (
          <>
            <label className="flex flex-col gap-1">
              <span>Exercice</span>
              <input
                inputMode="numeric"
                value={newYear}
                onChange={(e) => setNewYear(e.target.value)}
                className="h-11 w-24 bg-white border-2 border-ink px-2"
              />
            </label>
            <div className="flex flex-col gap-1">
              <label htmlFor="period-kind">Type de période</label>
              <select id="period-kind"
                value={newPeriod}
                onChange={(e) => setNewPeriod(e.target.value as PeriodKind)}
                className="h-11 bg-white border-2 border-ink px-2"
              >
                {(Object.keys(PERIOD_LABELS) as PeriodKind[]).map((k) => (
                  <option key={k} value={k}>
                    {PERIOD_LABELS[k]}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
        <div className="flex flex-col gap-1">
          <label htmlFor="period-scope">Périmètre</label>
          <select id="period-scope" value={scope} onChange={(e) => setScope(e.target.value)} className="h-11 bg-white border-2 border-ink px-2">
            <option value="">— Choisir —</option>
            <option value="consolidated">{SCOPE_LABELS.consolidated}</option>
            <option value="standalone">{SCOPE_LABELS.standalone}</option>
          </select>
        </div>
      </div>
      {current?.scope === "unknown" && (
        <p className="text-amber-800">Périmètre {SCOPE_LABELS.unknown.toLowerCase()} : à préciser avant d'enregistrer.</p>
      )}

      <label className="flex flex-col gap-1">
        <span>URL du document source (rapport, état financier)</span>
        <input
          type="url"
          value={documentUrl}
          onChange={(e) => setDocumentUrl(e.target.value)}
          placeholder="https://…"
          className="h-11 bg-white border-2 border-ink px-2"
        />
      </label>

      {groups.map((group) => (
        <fieldset key={group.id} className="border border-ink/30 p-2 space-y-2">
          <legend className="font-bold uppercase px-1">{group.title}</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {group.fields.map((f) => {
              const source = current?.fieldSources[f.path];
              const gap = current?.discrepancies?.[f.path];
              const id = `field-${f.path.replace(".", "-")}`;
              return (
                <div key={f.path} className="flex flex-col gap-1">
                  <label htmlFor={id}>
                    {f.label} <span className="text-ink/60">({f.unit})</span>
                    {source && (
                      <span className={`ml-1 px-1 border ${source === "manual" ? "border-emerald-800 text-emerald-800" : "border-ink/50 text-ink/70"}`}>
                        {source === "manual" ? "Saisie" : "Sika"}
                      </span>
                    )}
                  </label>
                  <input
                    id={id}
                    inputMode="decimal"
                    value={values[f.path] ?? ""}
                    onChange={(e) => onChange(f.path, e.target.value)}
                    className={`h-11 bg-white border-2 px-2 ${edited.has(f.path) ? "border-blue-700" : "border-ink"}`}
                  />
                  {gap && (
                    <span role="note" className="text-amber-800">
                      Écart Sika : {String(gap.sika).replace(".", ",")} (saisie : {String(manualOnSikaBase(current, f.path, gap.manual)).replace(".", ",")})
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}

      <button
        type="button"
        onClick={save}
        disabled={isSaving || token.trim() === "" || scope === ""}
        className="h-11 px-3.5 bg-ink text-paper border-2 border-ink font-bold uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
      >
        <Save className="w-4 h-4" aria-hidden="true" />
        {isSaving ? "Enregistrement…" : "Enregistrer la période"}
      </button>
      {token.trim() === "" && <p className="text-ink/70">Renseignez le jeton opérateur pour enregistrer.</p>}
      {message && (
        <p role="status" className={message.ok ? "text-emerald-800" : "text-rose-800"}>
          {message.text}
        </p>
      )}
    </section>
  );
};
