import React from "react";
import { ArrowLeft, Check, ExternalLink, KeyRound } from "lucide-react";
import type { BRVMResponse, PendingComposition, StockData } from "@/lib/brvm/types";
import { diffComposition } from "./CompositionUpdateBanner";
import { apiErrorMessage } from "../utils/api";
import { AdminModeration } from "./admin/AdminModeration";
import { AdminFundamentals } from "./admin/AdminFundamentals";

/**
 * Operator page (/admin): reviews the composition candidate extracted from the official
 * avis and activates it, moderates the community, and enters the fundamental analysis data (plan phase 3), with the
 * ADMIN_TOKEN. The token stays in the page state only and is never stored.
 */
export const AdminPage: React.FC = () => {
  const [candidate, setCandidate] = React.useState<PendingComposition | null>(null);
  const [stocks, setStocks] = React.useState<StockData[]>([]);
  const [compositionVersion, setCompositionVersion] = React.useState<string>("");
  const [isLoading, setIsLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [token, setToken] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [message, setMessage] = React.useState<{ text: string; ok: boolean } | null>(null);

  const load = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/brvm30/stocks", { cache: "no-store" });
      const data: BRVMResponse = await res.json();
      if (!res.ok || !data.success) throw new Error(apiErrorMessage(data, "Chargement impossible."));
      setCandidate(data.compositionUpdate ?? null);
      setStocks(data.stocks);
      setCompositionVersion(data.compositionVersion ?? "");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Chargement impossible.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  const confirm = async () => {
    if (!candidate) return;
    setIsSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch("/api/brvm30/confirm-composition", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: candidate.id }),
      });
      const data = await res.json();
      const ok = res.ok && Boolean(data.success);
      setMessage({ text: apiErrorMessage(data, ok ? "Composition confirmée." : "Confirmation refusée."), ok });
      if (ok) await load();
    } catch {
      setMessage({ text: "Erreur réseau lors de la confirmation.", ok: false });
    } finally {
      setIsSubmitting(false);
    }
  };

  const diff = candidate ? diffComposition(candidate, stocks) : null;

  return (
    <div className="min-h-screen bg-paper text-ink font-sans antialiased pb-12">
      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-8 space-y-6 font-mono text-xs">
        <a href="/" className="inline-flex min-h-[44px] items-center gap-1 underline hover:no-underline">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Retour au tableau
        </a>

        <header className="space-y-1">
          <h1 className="text-xl font-bold uppercase tracking-wider font-sans">Administration — BRVM 30</h1>
          <p className="text-ink/80">
            Composition active : {compositionVersion ? `avis n°${compositionVersion}` : "inconnue"}
          </p>
        </header>

        <div className="flex flex-col gap-1 max-w-md">
          <label htmlFor="admin-token">Jeton opérateur</label>
          <div className="relative">
            <KeyRound className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-ink/60" aria-hidden="true" />
            <input
              id="admin-token"
              type="password"
              autoComplete="off"
              placeholder="Jeton opérateur"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="w-full h-11 bg-white border-2 border-ink pl-9 pr-2 outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {isLoading && <p role="status">Chargement…</p>}
        {loadError && (
          <p role="alert" className="text-rose-800">
            {loadError}
          </p>
        )}

        {!isLoading && !loadError && !candidate && (
          <p className="border-2 border-ink bg-white p-3">Aucune composition n'est en attente de confirmation.</p>
        )}

        {candidate && diff && (
          <section
            aria-labelledby="candidate-title"
            className="bg-amber-50 border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-3 sm:p-4 space-y-3"
          >
            <h2 id="candidate-title" className="font-bold uppercase tracking-wider">
              Candidate — avis n°{candidate.avis} du {candidate.date}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="border border-ink/30 bg-white p-2">
                <p className="font-bold uppercase text-emerald-800">Entrants ({diff.entrants.length})</p>
                <p className="break-words">{diff.entrants.map((s) => s.symbol).join(", ") || "Aucun"}</p>
              </div>
              <div className="border border-ink/30 bg-white p-2">
                <p className="font-bold uppercase text-rose-800">Sortants ({diff.leavers.length})</p>
                <p className="break-words">{diff.leavers.map((s) => s.symbol).join(", ") || "Aucun"}</p>
              </div>
            </div>
            <a
              href={candidate.archivedPdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1 underline hover:no-underline"
            >
              Contrôler l'avis officiel avant de confirmer
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>

            <form
              className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center"
              onSubmit={(e) => {
                e.preventDefault();
                confirm();
              }}
            >
              <button
                type="submit"
                disabled={isSubmitting || token.trim() === ""}
                className="h-11 px-3.5 bg-ink text-paper border-2 border-ink font-bold uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Check className="w-4 h-4" aria-hidden="true" />
                {isSubmitting ? "Confirmation…" : "Confirmer"}
              </button>
            </form>
          </section>
        )}

        {message && (
          <p role="status" className={message.ok ? "text-emerald-800" : "text-rose-800"}>
            {message.text}
          </p>
        )}

        <AdminModeration token={token} />

        {!isLoading && !loadError && <AdminFundamentals stocks={stocks} token={token} />}
      </main>
    </div>
  );
};
