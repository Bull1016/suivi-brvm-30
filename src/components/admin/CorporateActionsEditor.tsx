import React from "react";
import { Plus, Trash2 } from "lucide-react";
import type { CorporateAction } from "@/lib/brvm/types";
import { adminCall, parseAmountInput } from "../../utils/adminApi";

type Props = { symbol: string; actions: CorporateAction[]; token: string; onSaved: () => void };

/**
 * Corporate actions of one stock (D12): split, bonus issue… Per-share amounts dated before
 * an action are divided by its factor on read.
 */
export const CorporateActionsEditor: React.FC<Props> = ({ symbol, actions, token, onSaved }) => {
  const [date, setDate] = React.useState("");
  const [factor, setFactor] = React.useState("");
  const [label, setLabel] = React.useState("");
  const [isSaving, setIsSaving] = React.useState(false);
  const [message, setMessage] = React.useState<{ text: string; ok: boolean } | null>(null);

  const send = async (body: Record<string, unknown>) => {
    setIsSaving(true);
    setMessage(null);
    const result = await adminCall("/api/brvm30/corporate-actions", token, {
      method: "POST",
      body: { symbol, ...body },
      fallback: "Opération refusée.",
    });
    setIsSaving(false);
    setMessage({ text: result.message, ok: result.ok });
    if (result.ok) onSaved();
    return result.ok;
  };

  const add = async () => {
    const value = parseAmountInput(factor);
    if (value === null || Number.isNaN(value)) {
      setMessage({ text: "Facteur invalide.", ok: false });
      return;
    }
    if (await send({ kind: "add", date, factor: value, label })) {
      setDate("");
      setFactor("");
      setLabel("");
    }
  };

  return (
    <section aria-labelledby="corporate-actions-title" className="border-2 border-ink bg-white p-3 space-y-3">
      <h3 id="corporate-actions-title" className="font-bold uppercase tracking-wider">
        Opérations sur titres
      </h3>
      {actions.length === 0 ? (
        <p>Aucune opération enregistrée.</p>
      ) : (
        <table className="w-full border-collapse">
          <caption className="sr-only">Opérations sur titres de {symbol}</caption>
          <thead>
            <tr className="text-left">
              <th scope="col">Date d'effet</th>
              <th scope="col">Facteur</th>
              <th scope="col">Libellé</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {actions.map((a) => (
              <tr key={a.date} className="border-t border-ink/20">
                <td>{a.date}</td>
                <td>× {String(a.factor).replace(".", ",")}</td>
                <td>{a.label}</td>
                <td className="text-right">
                  <button
                    type="button"
                    onClick={() => send({ kind: "remove", date: a.date })}
                    disabled={isSaving || token.trim() === ""}
                    aria-label={`Supprimer l'opération du ${a.date}`}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center disabled:opacity-50"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
        <label className="flex flex-col gap-1">
          <span>Date d'effet (1re séance sur la nouvelle base)</span>
          <input type="date" value={date} disabled={isSaving} onChange={(e) => setDate(e.target.value)} className="h-11 bg-white border-2 border-ink px-2" />
        </label>
        <label className="flex flex-col gap-1">
          <span>Facteur (10 pour un fractionnement 10 pour 1)</span>
          <input
            inputMode="decimal"
            value={factor}
            disabled={isSaving}
            onChange={(e) => setFactor(e.target.value)}
            className="h-11 w-28 bg-white border-2 border-ink px-2"
          />
        </label>
        <label className="flex flex-col gap-1 flex-1">
          <span>Libellé</span>
          <input value={label} disabled={isSaving} onChange={(e) => setLabel(e.target.value)} className="h-11 bg-white border-2 border-ink px-2" />
        </label>
        <button
          type="button"
          onClick={add}
          disabled={isSaving || token.trim() === "" || !date || !factor || !label.trim()}
          className="h-11 px-3.5 bg-ink text-paper border-2 border-ink font-bold uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Ajouter
        </button>
      </div>
      {message && (
        <p role="status" className={message.ok ? "text-emerald-800" : "text-rose-800"}>
          {message.text}
        </p>
      )}
    </section>
  );
};
