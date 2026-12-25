import React from "react";
import {
  Building2,
  ExternalLink,
  X,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Columns3
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import type { BulletinSource, CompanyDescriptionOrigin, StockData } from "@/lib/brvm/types";
import { SECTOR_CONFIG, COUNTRIES_MAP } from "../constants/brvmData";
import { TABLE_PERIODS } from "../utils/performance";
import { formatPercent, formatPrice, formatVariation, formatYield } from "../utils/formatters";
import { useModalDialog } from "../hooks/useModalDialog";
import { FavoriteButton } from "./FavoriteButton";
import { GlossaryHint } from "./GlossaryHint";
import { FundamentalsSummary } from "./stock/FundamentalsSummary";

interface StockDetailDrawerProps {
  selectedStock: StockData | null;
  onClose: () => void;
  companyDescription: string | null;
  /** Web sources backing the description; a description is never shown without one (audit M-06). */
  companyDescriptionSources: BulletinSource[];
  /** Sika Finance's presentation or an AI text (default): only the latter carries the AI warning. */
  companyDescriptionOrigin?: CompanyDescriptionOrigin;
  isFetchingDescription: boolean;
  isUpdatingDividends: boolean;
  dividendUpdateMsg: string | null;
  onSyncDividends: (symbol: string) => void;
  lastYear: number;
  /** Whether the stock is in the comparator (FEAT-11). */
  isCompared: boolean;
  /** Whether the comparator already holds its maximum of stocks. */
  isComparisonFull: boolean;
  onToggleCompare: (symbol: string) => void;
  isFavorite: boolean;
  onToggleFavorite: (symbol: string) => void;
}

export const StockDetailDrawer: React.FC<StockDetailDrawerProps> = ({
  selectedStock,
  onClose,
  companyDescription,
  companyDescriptionSources,
  companyDescriptionOrigin = "ai",
  isFetchingDescription,
  isUpdatingDividends,
  dividendUpdateMsg,
  onSyncDividends,
  lastYear,
  isCompared,
  isComparisonFull,
  onToggleCompare,
  isFavorite,
  onToggleFavorite
}) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const isOpen = selectedStock !== null;
  const prefersReducedMotion = typeof window !== "undefined"
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

  useModalDialog(isOpen, dialogRef, closeButtonRef, onClose);

  return (
    <AnimatePresence>
      {selectedStock && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={prefersReducedMotion ? { opacity: 0.6 } : { opacity: 0 }}
            animate={prefersReducedMotion ? { opacity: 0.6 } : { opacity: 0.6 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : undefined}
            onClick={onClose}
            className="fixed inset-0 bg-scrim z-40"
          />

          {/* Panel */}
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-company-title"
            tabIndex={-1}
            initial={prefersReducedMotion ? { x: 0 } : { x: "100%" }}
            animate={prefersReducedMotion ? { x: 0 } : { x: 0 }}
            exit={prefersReducedMotion ? { x: "100%" } : { x: "100%" }}
            transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", damping: 25, stiffness: 200 }}
            className="fixed top-0 right-0 bottom-0 w-full max-w-lg bg-white border-l-4 border-ink shadow-2xl z-50 overflow-y-auto flex flex-col font-mono text-xs text-ink overscroll-contain"
          >
            {/* Drawer Header */}
            <div className="p-5 sm:p-6 border-b-2 border-ink flex items-center justify-between bg-paper/40">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-white border-2 border-ink rounded-none shadow-[2px_2px_0px_var(--color-ink)] text-ink">
                  <Building2 className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    <span className="text-xs bg-ink text-paper px-2 py-0.5 rounded-none font-mono font-bold">
                      {selectedStock.symbol}
                    </span>
                    {selectedStock.source === "pending" ? (
                      <span className="text-xs bg-sky-100 text-sky-900 border border-sky-600 px-1.5 py-0.5 font-bold uppercase">
                        Données en attente
                      </span>
                    ) : selectedStock.source === "fallback" && (
                      <span className="text-xs bg-amber-100 text-amber-900 border border-amber-600 px-1.5 py-0.5 font-bold uppercase">
                        Non actualisé
                      </span>
                    )}
                    <span>{COUNTRIES_MAP[selectedStock.country]?.flag}</span>
                    {selectedStock.sector && SECTOR_CONFIG[selectedStock.sector] && (
                      <a
                        href={SECTOR_CONFIG[selectedStock.sector].url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Voir la page officielle du secteur BRVM: ${selectedStock.sector}`}
                        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center space-x-1 px-2 py-0.5 text-xs font-bold uppercase tracking-tight border shadow-[1px_1px_0px_var(--color-ink)] hover:opacity-80 transition-all focus-visible:ring-2 focus-visible:ring-emerald-500 ${
                          SECTOR_CONFIG[selectedStock.sector].badgeBg
                        }`}
                        title={`Voir la page officielle du secteur BRVM: ${selectedStock.sector}`}
                      >
                        <span>{SECTOR_CONFIG[selectedStock.sector].icon}</span>
                        <span>{selectedStock.sector}</span>
                        <ExternalLink className="w-3 h-3 ml-0.5 opacity-60" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <h2 id="drawer-company-title" className="text-base sm:text-lg font-black text-ink mt-1 leading-tight font-sans uppercase">
                    {selectedStock.name}
                  </h2>
                </div>
              </div>
              <div className="flex shrink-0">
              <FavoriteButton symbol={selectedStock.symbol} isFavorite={isFavorite} onToggle={onToggleFavorite} />
              <button
                ref={closeButtonRef}
                onClick={onClose}
                aria-label="Fermer le panneau de détails"
                className="p-2 text-ink hover:bg-ink/10 rounded-none transition-all focus-visible:ring-2 focus-visible:ring-rose-500 min-h-[44px] min-w-[44px] flex items-center justify-center"
              >
                <X className="w-5 h-5" />
              </button>
              </div>
            </div>

            {/* Drawer Content */}
            <div className="p-5 sm:p-6 flex-1 space-y-5">
              {/* 1. Main Price Block */}
              <div className="bg-paper/30 border-2 border-ink p-5 rounded-none shadow-[3px_3px_0px_var(--color-ink)] flex items-center justify-between">
                <div>
                  <span className="text-xs text-ink/80 font-bold uppercase tracking-wider block">
                    Dernier Cours
                  </span>
                  <span className="text-3xl font-black text-ink font-mono block mt-0.5 tabular-nums">
                    {selectedStock.source === "pending" ? "—" : formatPrice(selectedStock.currentPrice)}
                  </span>
                </div>
                <span
                  className={`text-sm font-mono font-bold px-3 py-1.5 border border-ink/30 rounded-none ${
                    selectedStock.source === "pending"
                      ? "bg-sky-100 text-sky-900"
                      : selectedStock.variation !== null && selectedStock.variation > 0
                      ? "bg-emerald-100 text-emerald-900"
                      : selectedStock.variation !== null && selectedStock.variation < 0
                      ? "bg-rose-100 text-rose-900"
                      : "bg-paper text-ink"
                  }`}
                >
                  {selectedStock.source === "pending" ? (
                    <span title="Données en attente de synchronisation">—</span>
                  ) : (
formatVariation(selectedStock.variation)
                  )}
                </span>
              </div>

              {/* 2. Key Stats Row */}
              <div className="grid grid-cols-3 gap-2 text-center font-mono py-2 border-y border-ink/20 text-xs">
                <div className="border-r border-ink/20 pr-2">
                  <span className="text-xs text-ink/70 uppercase font-bold block">Plus haut</span>
                  <span className="text-xs font-bold text-ink tabular-nums mt-0.5 block">{formatPrice(selectedStock.high)}</span>
                </div>
                <div className="border-r border-ink/20 px-2">
                  <span className="text-xs text-ink/70 uppercase font-bold block">Plus bas</span>
                  <span className="text-xs font-bold text-ink tabular-nums mt-0.5 block">{formatPrice(selectedStock.low)}</span>
                </div>
                <div className="pl-2">
                  <span className="text-xs text-ink/70 uppercase font-bold block">Dividende net ({selectedStock.latestDividendYear ?? lastYear})</span>
                  <span className="text-xs font-bold text-ink tabular-nums mt-0.5 block">{formatPrice(selectedStock.latestDividend)}</span>
                </div>
              </div>

              <div className="text-center">
                <span className="text-ink/80">Rendement net : </span>
                <strong className="tabular-nums">{formatYield(selectedStock.dividendYield)}</strong>
                <GlossaryHint id="dividendYield" />
              </div>

              {/* Price performances, dividends left out */}
              <dl className="flex justify-between border-y border-ink/20 py-2 text-center whitespace-nowrap tracking-tight" aria-label="Performances du cours">
                {TABLE_PERIODS.map((p) => {
                  const value = selectedStock.performances?.[p.id];
                  return (
                    <div key={p.id}>
                      <dt className="text-ink/80">{p.short}</dt>
                      <dd className="font-bold tabular-nums">{value == null ? "—" : formatPercent(value)}</dd>
                    </div>
                  );
                })}
              </dl>

              {/* Fundamental analysis summary + link to /action/<SYMB> (plan phase 5) */}
              <FundamentalsSummary symbol={selectedStock.symbol} />

              {/* 3. Dividend Eligibility Banner */}
              <div
                className={`p-4 rounded-none border-2 flex items-start space-x-3 ${
                  selectedStock.dividendStatus === "en_attente"
                    ? "bg-amber-50 border-amber-600 text-amber-950"
                    : selectedStock.streak >= 3
                    ? "bg-emerald-50 border-emerald-700 text-emerald-950"
                    : "bg-rose-50 border-rose-700 text-rose-950"
                }`}
              >
                <div className="mt-0.5 flex-shrink-0">
                  {selectedStock.dividendStatus === "en_attente" ? (
                    <Clock className="w-5 h-5 text-amber-700" />
                  ) : selectedStock.streak >= 3 ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                  ) : (
                    <XCircle className="w-5 h-5 text-rose-700" />
                  )}
                </div>
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wide">
                    {selectedStock.dividendStatus === "en_attente"
                      ? `Mention : Publication ${lastYear} en attente`
                      : selectedStock.streak >= 3
                      ? "Mention : Éligible Dividendes (Payeur Régulier)"
                      : "Mention : Non Éligible (Cycle < 3 ans)"}
                  </h4>
                  <p className="text-xs mt-1 leading-relaxed">
                    {selectedStock.dividendStatus === "en_attente"
                      ? `L'assemblée générale pour ${lastYear} n'a pas encore publié les chiffres. Historique régulier sur la période précédente : ${selectedStock.streak} an(s).`
                      : selectedStock.streak >= 3
                      ? `Cette entreprise verse des dividendes réguliers depuis ${selectedStock.streak} ans consécutifs.`
                      : selectedStock.dividends.find((d) => d.year === lastYear)?.paid === false
                      ? `Aucun dividende versé en ${lastYear}.`
                      : `Cycle continu de versement consécutif à partir de ${lastYear} : ${selectedStock.streak} an(s).`}
                  </p>
                </div>
              </div>

              {/* 4. Dividend History Table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-ink/70">
                    Historique complet (5 ans)
                  </h3>
                  <span className="text-xs bg-ink text-paper font-bold px-2.5 py-0.5 rounded-none">
                    Score : {selectedStock.streak}/5
                  </span>
                </div>

                <div className="border-2 border-ink rounded-none overflow-hidden shadow-[3px_3px_0px_var(--color-ink)]">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-ink text-paper uppercase font-bold text-xs">
                        <th className="py-2.5 px-3">Année</th>
                        <th className="py-2.5 px-3 text-center">Statut de versement</th>
                        <th className="py-2.5 px-3 text-right">Montant net / Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/10">
                      {selectedStock.dividends.map((div) => (
                        <tr key={div.year} className="hover:bg-slate-50 transition-colors">
                          <td className="py-2.5 px-3 font-bold text-ink font-mono">
                            {div.year}
                          </td>
                          <td className="py-2.5 px-3 text-center">
                            {div.paid ? (
                              <span className="inline-flex items-center bg-emerald-100 text-emerald-900 border border-emerald-700 text-xs font-bold px-2 py-0.5 font-mono">
                                Versé
                              </span>
                            ) : div.year === lastYear && selectedStock.dividendStatus === "en_attente" ? (
                              <span className="inline-flex items-center bg-amber-100 text-amber-900 border border-amber-700 text-xs font-bold px-2 py-0.5 font-mono">
                                En attente
                              </span>
                            ) : (
                              <span className="inline-flex items-center bg-rose-100 text-rose-900 border border-rose-700 text-xs font-bold px-2 py-0.5 font-mono">
                                Non versé
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-bold text-ink tabular-nums">
                            {div.paid ? formatPrice(div.amount) : "0 FCFA"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 5. Company Description Box */}
              <div className="bg-white border-2 border-ink p-4 rounded-none shadow-[3px_3px_0px_var(--color-ink)] text-xs">
                <div className="flex flex-wrap items-center justify-between gap-1 mb-2">
                  <h4 className="text-xs text-ink/70 font-bold uppercase tracking-wider font-mono">
                    Description de l'entreprise
                  </h4>
                  {!isFetchingDescription && companyDescription && companyDescriptionSources.length > 0 && (
                    companyDescriptionOrigin === "sika" ? (
                      <span className="text-xs bg-paper/60 text-ink border border-ink font-mono font-bold px-2 py-0.5">
                        Présentation Sika Finance
                      </span>
                    ) : (
                      <span className="text-xs bg-purple-100 text-purple-900 border border-purple-700 font-mono font-bold px-2 py-0.5">
                        Généré par IA — peut contenir des erreurs
                      </span>
                    )
                  )}
                </div>
                {isFetchingDescription ? (
                  <div className="flex items-center space-x-2 text-ink/80 py-2">
                    <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    <span className="font-mono text-xs">Chargement de la description…</span>
                  </div>
                ) : companyDescription ? (
                  <>
                    <p className="text-ink font-sans leading-relaxed text-xs whitespace-pre-line">
                      {companyDescription}
                    </p>
                    {companyDescriptionSources.length > 0 && (
                      <div className="mt-3 pt-2 border-t border-ink/20">
                        <p className="text-xs text-ink/70 font-bold uppercase tracking-wider font-mono mb-1">
                          Sources
                        </p>
                        <ul className="space-y-1" aria-label="Sources de la description">
                          {companyDescriptionSources.map((source) => (
                            <li key={source.uri}>
                              <a
                                href={source.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-800 underline underline-offset-2 hover:text-emerald-950 break-all"
                              >
                                <span>{source.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-ink/70 font-mono py-1 text-xs">
                    Aucune description disponible pour cette entreprise.
                  </p>
                )}
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="p-5 sm:p-6 border-t-2 border-ink bg-paper/30 space-y-3">
              <div className="flex gap-2">
                <a
                  href={`https://www.sikafinance.com/marches/cotation_${selectedStock.symbol}.${selectedStock.country}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 h-11 bg-white hover:bg-slate-50 text-ink rounded-none border-2 border-ink font-bold text-xs uppercase tracking-wider shadow-[2px_2px_0px_var(--color-ink)] inline-flex items-center justify-center gap-1.5"
                >
                  <span>Sika Finance</span>
                  <ExternalLink className="w-4 h-4 text-emerald-700" />
                </a>

                <button
                  type="button"
                  onClick={() => onSyncDividends(selectedStock.symbol)}
                  disabled={isUpdatingDividends}
                  aria-label={isUpdatingDividends ? "Recherche en cours" : "Recharger l'historique officiel"}
                  className={`flex-1 h-11 bg-ink hover:bg-black text-paper rounded-none border-2 border-ink font-bold text-xs uppercase tracking-wider shadow-[2px_2px_0px_var(--color-ink)] inline-flex items-center justify-center gap-1.5 ${
                    isUpdatingDividends ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                  }`}
                  id={`btn-sync-div-${selectedStock.symbol}`}
                >
                  <RefreshCw className={`w-4 h-4 ${isUpdatingDividends ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
                  <span>{isUpdatingDividends ? "Mise à jour…" : "Recharger"}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => onToggleCompare(selectedStock.symbol)}
                disabled={!isCompared && isComparisonFull}
                aria-describedby={!isCompared && isComparisonFull ? "compare-full-hint" : undefined}
                className="w-full h-11 bg-white hover:bg-slate-50 text-ink rounded-none border-2 border-ink font-bold text-xs uppercase tracking-wider shadow-[2px_2px_0px_var(--color-ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                id={`btn-compare-${selectedStock.symbol}`}
              >
                <Columns3 className="w-4 h-4" aria-hidden="true" />
                <span>{isCompared ? "Retirer du comparateur" : "Ajouter au comparateur"}</span>
              </button>
              {!isCompared && isComparisonFull && (
                <p id="compare-full-hint" className="text-center text-xs text-ink/80">
                  Le comparateur contient déjà 3 titres : retirez-en un pour ajouter celui-ci.
                </p>
              )}

              {dividendUpdateMsg && (
                <p className="text-center text-xs font-bold text-emerald-800 uppercase font-sans">
                  {dividendUpdateMsg}
                </p>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
};
