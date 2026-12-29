import React from "react";
import { ArrowLeft, Calculator, Columns3, ExternalLink } from "lucide-react";
import { useAccount } from "../../hooks/useAccount";
import { useFundamentals } from "../../hooks/useFundamentals";
import { useSectorPeers } from "../../hooks/useSectorPeers";
import { useStockList } from "../../hooks/useStockList";
import { MAX_COMPARED, useComparison } from "../../hooks/useComparison";
import { ComparisonBar } from "../ComparisonBar";
import { ComparisonPanel } from "../ComparisonPanel";
import { COUNTRIES_MAP } from "../../constants/brvmData";
import { ThemeToggle } from "../ThemeToggle";
import { ProvenanceLegend } from "./Provenance";
import {
  CompletenessSection,
  DividendsSection,
  FinancialsSection,
  MarketSection,
  ProfileSection,
  Section,
  RatiosSection,
} from "./StockSections";
import { PostPreview } from "../community/PostPreview";
import { BriefSection } from "./BriefSection";
import { NoticesSection } from "./NoticesSection";
import { SectorPositionSection } from "./SectorPositionSection";
import { METHODOLOGY_PATH, simulatorUrl } from "../../utils/route";
import { HistorySection } from "./HistorySection";
import { ValuationSimulator } from "./ValuationSimulator";
import { SectorComparator, type ComparedMetric } from "./SectorComparator";

/** Sections of the page, in reading order (plan phase 5). */
const SECTIONS = [
  { id: "cours", label: "Cours" },
  { id: "bourse", label: "Bourse" },
  { id: "finances", label: "Finances" },
  { id: "ratios", label: "Ratios" },
  { id: "secteur", label: "Secteur" },
  { id: "dividendes", label: "Dividendes" },
  { id: "annonces", label: "Annonces" },
  { id: "profil", label: "Profil" },
  { id: "valorisation", label: "Valorisation" },
  { id: "completude", label: "Complétude" },
];

/** Section of the community, listed only while it is open. */
const DISCUSSIONS = { id: "discussions", label: "Discussions" };

/** Back link to the stocks table. */
const BackLink: React.FC = () => (
  <a href="/" className="inline-flex min-h-[44px] items-center gap-1 underline hover:no-underline">
    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
    Retour au tableau
  </a>
);

/**
 * Full fundamental analysis page of one stock, at /action/<SYMB> (plan phase 5, D13):
 * market data, accounts, ratios, dividends, profile, valuation and completeness, each value
 * with its provenance and "non renseigné" when absent.
 */
export const StockPage: React.FC<{ symbol: string }> = ({ symbol }) => {
  const { data, error, isLoading, notFound } = useFundamentals(symbol);
  const [compared, setCompared] = React.useState<ComparedMetric | null>(null);
  const peers = useSectorPeers(symbol, data !== null);
  const hasCommunity = useAccount().status?.isOpen === true;
  const closeComparator = React.useCallback(() => setCompared(null), []);

  // Comparator of the table (FEAT-11): same selection, kept for the tab across pages.
  const stockList = useStockList();
  const comparison = useComparison(stockList);
  const [isComparisonOpen, setIsComparisonOpen] = React.useState(false);
  const inIndex = stockList.some((s) => s.symbol === data?.symbol);
  const isCompared = data ? comparison.isCompared(data.symbol) : false;

  React.useEffect(() => {
    document.title = data ? `${data.symbol} — ${data.name} | Analyse fondamentale` : `${symbol} | Analyse fondamentale`;
  }, [data, symbol]);

  return (
    <div className={`min-h-screen bg-paper text-ink font-sans antialiased ${comparison.compared.length > 0 ? "pb-40" : "pb-12"}`}>
      <main className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 space-y-5 font-mono text-xs">
        <div className="flex items-center justify-between gap-2">
          <BackLink />
          <ThemeToggle />
        </div>

        {isLoading && <p role="status">Chargement de l'analyse…</p>}

        {notFound && (
          <section className="bg-white border-2 border-ink p-4 space-y-2" aria-labelledby="not-found-title">
            <h1 id="not-found-title" className="text-lg font-black uppercase font-sans">
              Titre introuvable
            </h1>
            <p>
              « {symbol} » ne fait pas partie de l'indice BRVM 30 suivi par l'application.
            </p>
          </section>
        )}

        {error && (
          <p role="alert" className="text-rose-800">
            {error}
          </p>
        )}

        {data && (
          <>
            <header className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="bg-ink text-paper px-2 py-0.5 font-bold">{data.symbol}</span>
                <span>
                  {COUNTRIES_MAP[data.country]?.flag} {COUNTRIES_MAP[data.country]?.name ?? data.country.toUpperCase()}
                </span>
                <span className="border border-ink px-1.5 font-bold uppercase">{data.grid}</span>
                {data.status === "pending" && (
                  <span className="bg-sky-100 text-sky-900 border border-sky-600 px-1.5 font-bold uppercase">Données en attente</span>
                )}
              </div>
              <h1 className="text-xl sm:text-2xl font-black uppercase font-sans leading-tight">{data.name}</h1>
              <p className="text-ink/80">Analyse fondamentale — grille {data.grid}.</p>
              <a
                href={`https://www.sikafinance.com/marches/societe/${data.symbol}.${data.country}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1 underline hover:no-underline"
              >
                Fiche société sur Sika Finance
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              {inIndex && (
                <div className="space-y-1">
                  <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => (isCompared ? comparison.remove(data.symbol) : comparison.add(data.symbol))}
                    disabled={!isCompared && comparison.isFull}
                    aria-describedby={!isCompared && comparison.isFull ? "page-compare-full-hint" : undefined}
                    className="h-11 px-3 bg-white hover:bg-slate-50 border-2 border-ink font-bold uppercase tracking-wider shadow-[2px_2px_0px_var(--color-ink)] inline-flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Columns3 className="w-4 h-4" aria-hidden="true" />
                    <span>{isCompared ? "Retirer du comparateur" : "Ajouter au comparateur"}</span>
                  </button>
                  <a
                    href={simulatorUrl([data.symbol])}
                    className="h-11 px-3 bg-white hover:bg-slate-50 border-2 border-ink font-bold uppercase tracking-wider shadow-[2px_2px_0px_var(--color-ink)] inline-flex items-center gap-1.5"
                  >
                    <Calculator className="w-4 h-4" aria-hidden="true" />
                    <span>Simuler un placement</span>
                  </a>
                  </div>
                  {!isCompared && comparison.isFull && (
                    <p id="page-compare-full-hint" className="text-ink/80">
                      Le comparateur contient déjà {MAX_COMPARED} titres : retirez-en un pour ajouter celui-ci.
                    </p>
                  )}
                </div>
              )}
            </header>

            <BriefSection data={data} positions={peers.data?.positions} />

            <nav aria-label="Sections de l'analyse">
              <ul className="flex flex-wrap gap-2">
                {(hasCommunity ? [...SECTIONS, DISCUSSIONS] : SECTIONS).map((s) => (
                  <li key={s.id}>
                    <a
                      href={`#${s.id}`}
                      className="inline-flex min-h-[44px] items-center px-3 border-2 border-ink bg-white font-bold uppercase hover:bg-slate-50"
                    >
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            <ProvenanceLegend />

            <HistorySection data={data} />
            <MarketSection data={data} onCompare={setCompared} />
            <FinancialsSection data={data} />
            <RatiosSection data={data} onCompare={setCompared} />
            <SectorPositionSection data={data} peers={peers.data} isLoading={peers.isLoading} error={peers.error} />
            <DividendsSection data={data} />
            <NoticesSection symbol={data.symbol} />
            <ProfileSection data={data} />
            <ValuationSimulator data={data} />
            <CompletenessSection data={data} />
            {hasCommunity && (
              <Section id={DISCUSSIONS.id} title={DISCUSSIONS.label}>
                <PostPreview subject={data.symbol} sort="recent" empty="Aucune discussion sur cette valeur pour le moment." />
              </Section>
            )}
            <SectorComparator metric={compared} data={peers.data} isLoading={peers.isLoading} error={peers.error} onClose={closeComparator} />

            <p className="text-ink/70">
              Informations à caractère indicatif, issues de Sika Finance et de saisies d'opérateurs : ce n'est pas un conseil en
              investissement.{" "}
              <a href={METHODOLOGY_PATH} className="underline hover:no-underline">
                Voir la méthodologie
              </a>
              .
            </p>
          </>
        )}
      </main>

      <ComparisonBar
        compared={comparison.compared}
        canCompare={comparison.canCompare}
        onRemove={comparison.remove}
        onClear={comparison.clear}
        onOpen={() => setIsComparisonOpen(true)}
      />
      <ComparisonPanel
        isOpen={isComparisonOpen && comparison.canCompare}
        compared={comparison.compared}
        onClose={() => setIsComparisonOpen(false)}
      />
    </div>
  );
};
