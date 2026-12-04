import React from "react";
import { Check, ExternalLink, Sparkles, X } from "lucide-react";
import type { QualitativeProfile } from "@/lib/brvm/types";
import { adminCall } from "../../utils/adminApi";

/** Labels of the editable fields, identity (§1) then strategy (§6). */
const FIELDS: { block: "identity" | "strategy"; key: string; label: string; year?: boolean }[] = [
  { block: "identity", key: "foundedYear", label: "Année de création", year: true },
  { block: "identity", key: "listingYear", label: "Année d'introduction en bourse", year: true },
  { block: "identity", key: "activities", label: "Activités" },
  { block: "identity", key: "marketPosition", label: "Position sur le marché" },
  { block: "identity", key: "competitors", label: "Principaux concurrents" },
  { block: "strategy", key: "competitiveAdvantage", label: "Avantage concurrentiel" },
  { block: "strategy", key: "positioning", label: "Positionnement" },
  { block: "strategy", key: "competition", label: "Concurrence" },
  { block: "strategy", key: "dependency", label: "Dépendance économique" },
  { block: "strategy", key: "regulation", label: "Réglementation" },
  { block: "strategy", key: "investments", label: "Investissements et perspectives" },
  { block: "strategy", key: "innovation", label: "Innovation" },
  { block: "strategy", key: "governance", label: "Gouvernance" },
  { block: "strategy", key: "risks", label: "Risques" },
];

type Review = { pending: QualitativeProfile | null; published: QualitativeProfile | null };

/** Form values of a profile, by "block.key". */
function toForm(profile: QualitativeProfile): Record<string, string> {
  const values: Record<string, string> = {};
  for (const f of FIELDS) {
    const value = (profile[f.block] as Record<string, unknown>)[f.key];
    values[`${f.block}.${f.key}`] = value === null || value === undefined ? "" : String(value);
  }
  return values;
}

/**
 * Profile content from the form; years are sent as numbers, empty texts as null. A year that
 * is not a whole number in full ("2020abc", "1999,5") is reported in `invalid`.
 */
function fromForm(values: Record<string, string>) {
  const profile: { identity: Record<string, unknown>; strategy: Record<string, unknown> } = { identity: {}, strategy: {} };
  const invalid: string[] = [];
  for (const f of FIELDS) {
    const text = (values[`${f.block}.${f.key}`] ?? "").trim();
    if (text !== "" && f.year && !/^\d{1,4}$/.test(text)) invalid.push(f.label);
    profile[f.block][f.key] = text === "" ? null : f.year ? Number(text) : text;
  }
  return { profile, invalid };
}

/**
 * Review of the AI qualitative profile (plan phase 6, D8): generate a sourced proposal, read
 * and correct it, choose the sources to keep, then validate (published, journaled) or reject.
 */
export const QualitativeReview: React.FC<{ symbol: string; token: string; onPublished: () => void }> = ({ symbol, token, onPublished }) => {
  const [review, setReview] = React.useState<Review | null>(null);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [kept, setKept] = React.useState<Set<string>>(new Set());
  const [busy, setBusy] = React.useState(false);
  const [message, setMessage] = React.useState<{ text: string; ok: boolean } | null>(null);

  React.useEffect(() => {
    setReview(null);
    setMessage(null);
  }, [symbol]);

  const showPending = (pending: QualitativeProfile | null) => {
    setValues(pending ? toForm(pending) : {});
    setKept(new Set(pending?.sources.map((s) => s.uri) ?? []));
  };

  /** Loads the proposal and the published profile; `keepMessage` keeps the result of the last action visible. */
  const load = async (keepMessage = false) => {
    setBusy(true);
    const result = await adminCall<Review & { success: boolean }>(`/api/brvm30/qualitative/${encodeURIComponent(symbol)}`, token, {
      fallback: "Chargement impossible.",
    });
    setBusy(false);
    if (!result.ok || !result.body) {
      setMessage({ text: result.message, ok: false });
      return;
    }
    if (!keepMessage) setMessage(null);
    setReview({ pending: result.body.pending, published: result.body.published });
    showPending(result.body.pending);
  };

  const act = async (body: Record<string, unknown>, fallback: string) => {
    setBusy(true);
    setMessage(null);
    const result = await adminCall(`/api/brvm30/qualitative/${encodeURIComponent(symbol)}`, token, { method: "POST", body, fallback });
    setBusy(false);
    setMessage({ text: result.message, ok: result.ok });
    if (result.ok) {
      if (body.action === "validate") onPublished();
      await load(true);
    }
  };

  const validate = () => {
    const { profile, invalid } = fromForm(values);
    if (invalid.length > 0) {
      setMessage({ text: `Année invalide (nombre entier attendu) : ${invalid.join(", ")}.`, ok: false });
      return;
    }
    void act({ action: "validate", profile, sourceUris: [...kept] }, "Validation refusée.");
  };

  const pending = review?.pending ?? null;
  const disabled = busy || token.trim() === "";

  return (
    <section aria-labelledby="qualitative-title" className="border-2 border-ink bg-white p-3 space-y-3">
      <h3 id="qualitative-title" className="font-bold uppercase tracking-wider">
        Profil qualitatif (IA sourcée + validation)
      </h3>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => load()} disabled={disabled} className="h-11 px-3.5 border-2 border-ink font-bold uppercase disabled:opacity-50">
          {review ? "Actualiser" : "Afficher"}
        </button>
        <button
          type="button"
          onClick={() => act({ action: "generate" }, "Génération refusée.")}
          disabled={disabled}
          className="h-11 px-3.5 bg-ink text-paper border-2 border-ink font-bold uppercase inline-flex items-center gap-2 disabled:opacity-50"
        >
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          {busy ? "Patientez…" : "Générer une proposition"}
        </button>
      </div>

      {review && (
        <p>
          Profil publié :{" "}
          {review.published?.validatedAt ? `validé le ${review.published.validatedAt.slice(0, 10)}` : "aucun"}.
        </p>
      )}

      {review && !pending && <p>Aucune proposition en attente.</p>}

      {pending && (
        <div className="space-y-3">
          <p className="text-amber-800">
            Proposition du {pending.generatedAt.slice(0, 10)}, générée par IA : vérifier chaque point dans les sources avant de valider.
            Un champ vide n'est pas publié.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {FIELDS.map((f) => {
              const id = `qualitative-${f.block}-${f.key}`;
              const key = `${f.block}.${f.key}`;
              return (
                <div key={key} className={`flex flex-col gap-1 ${f.year ? "" : "sm:col-span-2"}`}>
                  <label htmlFor={id}>{f.label}</label>
                  {f.year ? (
                    <input
                      id={id}
                      inputMode="numeric"
                      value={values[key] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                      className="h-11 bg-white border-2 border-ink px-2"
                    />
                  ) : (
                    <textarea
                      id={id}
                      rows={3}
                      value={values[key] ?? ""}
                      onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                      className="bg-white border-2 border-ink p-2"
                    />
                  )}
                </div>
              );
            })}
          </div>

          <fieldset className="border border-ink/30 p-2 space-y-1">
            <legend className="font-bold uppercase px-1">Sources conservées</legend>
            {pending.sources.map((s) => (
              <div key={s.uri} className="flex items-center gap-2 min-h-[44px]">
                <input
                  id={`source-${s.uri}`}
                  type="checkbox"
                  checked={kept.has(s.uri)}
                  onChange={(e) =>
                    setKept((k) => {
                      const next = new Set(k);
                      if (e.target.checked) next.add(s.uri);
                      else next.delete(s.uri);
                      return next;
                    })
                  }
                  className="w-5 h-5"
                />
                <label htmlFor={`source-${s.uri}`} className="break-all">
                  {s.title}
                </label>
                <a href={s.uri} target="_blank" rel="noopener noreferrer" aria-label={`Ouvrir la source ${s.title}`} className="shrink-0">
                  <ExternalLink className="w-4 h-4" aria-hidden="true" />
                </a>
              </div>
            ))}
          </fieldset>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={validate}
              disabled={disabled || kept.size === 0}
              className="h-11 px-3.5 bg-ink text-paper border-2 border-ink font-bold uppercase inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Check className="w-4 h-4" aria-hidden="true" />
              Valider et publier
            </button>
            <button
              type="button"
              onClick={() => act({ action: "reject" }, "Rejet refusé.")}
              disabled={disabled}
              className="h-11 px-3.5 border-2 border-ink font-bold uppercase inline-flex items-center gap-2 disabled:opacity-50"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              Rejeter
            </button>
          </div>
        </div>
      )}

      {message && (
        <p role="status" className={message.ok ? "text-emerald-800" : "text-rose-800"}>
          {message.text}
        </p>
      )}
    </section>
  );
};
