import React from "react";
import { Calculator, RefreshCw, FileText, Sparkles } from "lucide-react";
import { formatDate, formatSessionDate } from "../utils/formatters";
import { isMarketOpen } from "../utils/marketStatus";
import { SIMULATOR_PATH } from "../utils/route";
import { ThemeToggle } from "./ThemeToggle";

interface HeaderProps {
  brvm30Url: string;
  isSyncing: boolean;
  lastSync: string;
  /** Session of the quotations (YYYY-MM-DD); null when unknown: the sync time is shown instead. */
  sessionDate: string | null;
  onTriggerSync: () => void;
  /** Sign-in button or avatar of the member, last of the header. */
  account?: React.ReactNode;
}

export const Header: React.FC<HeaderProps> = ({
  brvm30Url,
  isSyncing,
  lastSync,
  sessionDate,
  onTriggerSync,
  account
}) => {
  const syncStamp = lastSync ? formatDate(lastSync) : "En attente";
  const [isOpen, setIsOpen] = React.useState(() => isMarketOpen(new Date()));
  React.useEffect(() => {
    const timer = setInterval(() => setIsOpen(isMarketOpen(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header className="mb-6 bg-white border-2 border-ink shadow-[4px_4px_0px_var(--color-ink)] px-4 sm:px-6 py-4 sm:py-5 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-1">
          <span className="bg-emerald-100 text-ink text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 border border-ink flex items-center space-x-1 font-mono">
            <Sparkles className="w-3 h-3 text-emerald-700" aria-hidden="true" />
            <span>Sika Finance</span>
          </span>
          <span className="text-xs text-ink/70 font-mono">
            {sessionDate ? `Séance du ${formatSessionDate(sessionDate)} · relevé le ${syncStamp}` : `Relevé le ${syncStamp}`}
          </span>
          <span
            className="text-xs font-bold text-ink font-mono inline-flex items-center gap-1.5"
            title="Séance de 9 h à 15 h GMT, du lundi au vendredi. Les fêtes annoncées par avis (Ramadan, Tabaski, Maouloud) et les séances écourtées ne sont pas prises en compte."
          >
            <span className={`w-2 h-2 rounded-full border border-ink ${isOpen ? "bg-emerald-500" : "bg-neutral-400"}`} aria-hidden="true" />
            {isOpen ? "Heures de séance" : "Marché fermé"}
          </span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-black text-ink uppercase tracking-tight italic font-sans">
          Suivi BRVM 30
        </h1>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <ThemeToggle />
        <a
          href={SIMULATOR_PATH}
          className="h-11 inline-flex items-center gap-2 bg-white hover:bg-slate-50 text-ink text-xs font-bold uppercase tracking-wider px-4 border-2 border-ink shadow-[2px_2px_0px_var(--color-ink)] focus-visible:ring-2 focus-visible:ring-emerald-500"
        >
          <Calculator className="w-4 h-4" aria-hidden="true" />
          <span>Simulateur</span>
        </a>
        {brvm30Url && (
          <a
            href={brvm30Url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Télécharger la composition PDF du BRVM 30"
            className="h-11 inline-flex items-center space-x-2 bg-white hover:bg-slate-50 text-ink text-xs font-bold uppercase tracking-wider px-4 border-2 border-ink shadow-[2px_2px_0px_var(--color-ink)] active:translate-x-0.5 active:translate-y-0.5 transition-all focus-visible:ring-2 focus-visible:ring-rose-500"
            id="btn-brvm30-pdf"
          >
            <FileText className="w-4 h-4 text-rose-500" aria-hidden="true" />
            <span className="hidden sm:inline">Composition PDF</span>
          </a>
        )}

        <button
          onClick={onTriggerSync}
          disabled={isSyncing}
          aria-label={isSyncing ? "Synchronisation en cours" : "Synchroniser les cotations"}
          className={`h-11 inline-flex items-center space-x-2 text-xs font-bold uppercase tracking-wider px-5 shadow-[2px_2px_0px_var(--color-ink)] active:translate-x-0.5 active:translate-y-0.5 transition-all focus-visible:ring-2 focus-visible:ring-blue-500 ${
            isSyncing
              ? "bg-blue-100 text-blue-800 border-2 border-blue-800 cursor-not-allowed"
              : "bg-blue-600 hover:bg-blue-700 text-white border-2 border-ink cursor-pointer"
          }`}
          id="btn-sync-all"
        >
          <RefreshCw className={`w-4 h-4 ${isSyncing ? "animate-spin text-blue-900" : "text-white"}`} aria-hidden="true" />
          <span>{isSyncing ? "Sync…" : "Actualiser"}</span>
        </button>
        {account}
      </div>
    </header>
  );
};
