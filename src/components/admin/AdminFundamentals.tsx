import React from "react";
import { History } from "lucide-react";
import type { AuditEntry, StockData } from "@/lib/brvm/types";
import { useFundamentals } from "../../hooks/useFundamentals";
import { adminCall } from "../../utils/adminApi";
import { CorporateActionsEditor } from "./CorporateActionsEditor";
import { PeriodEditor } from "./PeriodEditor";
import { QualitativeReview } from "./QualitativeReview";

/** Short text of a journal value. */
function auditValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

type Props = { stocks: StockData[]; token: string };

/**
 * Fundamental analysis section of /admin (plan phase 3): stock selector, manual entry by
 * period, corporate actions, dividend events to check, and the stock's journal (D18).
 */
export const AdminFundamentals: React.FC<Props> = ({ stocks, token }) => {
  const [symbol, setSymbol] = React.useState("");
  const { data, error, isLoading, reload } = useFundamentals(symbol || null);
  const [journal, setJournal] = React.useState<AuditEntry[] | null>(null);
  const [journalMessage, setJournalMessage] = React.useState<string | null>(null);
  const sorted = React.useMemo(() => [...stocks].sort((a, b) => a.symbol.localeCompare(b.symbol)), [stocks]);

  /** Latest journal request; an older answer (other stock or superseded request) is ignored. */
  const journalRequest = React.useRef({ symbol: "", version: 0 });

  React.useEffect(() => {
    journalRequest.current = { symbol, version: journalRequest.current.version + 1 };
    setJournal(null);
    setJournalMessage(null);
  }, [symbol]);

  const loadJournal = async () => {
    const request = { symbol, version: journalRequest.current.version + 1 };
    journalRequest.current = request;
    setJournalMessage(null);
    const result = await adminCall<{ entries: AuditEntry[] }>(`/api/brvm30/audit/${encodeURIComponent(request.symbol)}`, token, {
      fallback: "Journal indisponible.",
    });
    if (journalRequest.current !== request) return;
    if (result.ok && result.body) setJournal(result.body.entries);
    else setJournalMessage(result.message);
  };

  const onSaved = () => {
    reload();
    if (journal) void loadJournal();
  };

  const unverified = data?.dividendEvents.filter((e) => e.basisUnverified) ?? [];

  return (
    <section aria-labelledby="fundamentals-title" className="border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] bg-paper p-3 sm:p-4 space-y-4">
      <h2 id="fundamentals-title" className="font-bold uppercase tracking-wider">
        Analyse fondamentale — saisie
      </h2>
      <div className="flex flex-col gap-1">
        <label htmlFor="fundamentals-stock">Titre</label>
        <select id="fundamentals-stock" value={symbol} onChange={(e) => setSymbol(e.target.value)} className="h-11 bg-white border-2 border-ink px-2">
          <option value="">— Choisir un titre —</option>
          {sorted.map((s) => (
            <option key={s.symbol} value={s.symbol}>
              {s.symbol} — {s.name}
            </option>
          ))}
        </select>
      </div>

      {isLoading && <p role="status">Chargement…</p>}
      {error && (
        <p role="alert" className="text-rose-800">
          {error}
        </p>
      )}

      {data && data.symbol === symbol && (
        <>
          <p>
            Grille : <strong>{data.grid}</strong> · Pays : {data.country.toUpperCase()}
          </p>
          <PeriodEditor symbol={data.symbol} grid={data.grid} financials={data.financials} token={token} onSaved={onSaved} />
          <CorporateActionsEditor symbol={data.symbol} actions={data.corporateActions} token={token} onSaved={onSaved} />

          <QualitativeReview symbol={data.symbol} token={token} onPublished={onSaved} />

          <section aria-labelledby="events-check-title" className="border-2 border-ink bg-white p-3 space-y-2">
            <h3 id="events-check-title" className="font-bold uppercase tracking-wider">
              Détachements à vérifier
            </h3>
            {unverified.length === 0 ? (
              <p>Aucun : chaque montant importé correspond au dividende net de la page cotation.</p>
            ) : (
              <>
                <p>
                  Ces montants Sika ne correspondent pas au dividende net de l'exercice précédent : opération sur titres manquante ou
                  montant brut d'un pays dont le taux d'IRVM n'est pas connu.
                </p>
                <ul className="list-disc pl-5">
                  {unverified.map((e) => (
                    <li key={e.exDate}>
                      {e.exDate} : {String(e.amount).replace(".", ",")} FCFA (facteur appliqué × {e.adjustmentFactor})
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>

          <section aria-labelledby="journal-title" className="border-2 border-ink bg-white p-3 space-y-2">
            <h3 id="journal-title" className="font-bold uppercase tracking-wider">
              Journal des saisies
            </h3>
            <button
              type="button"
              onClick={loadJournal}
              disabled={token.trim() === ""}
              className="h-11 px-3.5 border-2 border-ink font-bold uppercase tracking-wider flex items-center gap-2 disabled:opacity-50"
            >
              <History className="w-4 h-4" aria-hidden="true" />
              {journal ? "Actualiser le journal" : "Afficher le journal"}
            </button>
            {journalMessage && (
              <p role="alert" className="text-rose-800">
                {journalMessage}
              </p>
            )}
            {journal && journal.length === 0 && <p>Aucune saisie pour ce titre.</p>}
            {journal && journal.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <caption className="sr-only">Journal des saisies de {symbol}</caption>
                  <thead>
                    <tr className="text-left">
                      <th scope="col">Date</th>
                      <th scope="col">Champ</th>
                      <th scope="col">Avant</th>
                      <th scope="col">Après</th>
                    </tr>
                  </thead>
                  <tbody>
                    {journal.map((entry, i) => (
                      <tr key={`${entry.at}-${entry.path}-${i}`} className="border-t border-ink/20 align-top">
                        <td>{entry.at.replace("T", " ").slice(0, 19)}</td>
                        <td className="break-all">{entry.path}</td>
                        <td className="break-all">{auditValue(entry.before)}</td>
                        <td className="break-all">{auditValue(entry.after)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
};
