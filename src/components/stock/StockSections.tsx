import React from "react";
import { ExternalLink } from "lucide-react";
import type {
  CompletenessStatus,
  FundamentalAnalysis,
  FundamentalsResponse,
  PeriodKind,
  RatioValue,
  ServedFinancialPeriod,
} from "@/lib/brvm/types";
import { gridFieldGroups, type FieldUnit } from "@/lib/brvm/fundamentals/grids";
import { readPeriodField } from "@/lib/brvm/fundamentals/manual";
import { formatNumber, formatWithUnit, NOT_PROVIDED, type Provenance } from "../../utils/fundamentalsFormat";
import { GlossaryHint } from "../GlossaryHint";
import { ProvenanceTag } from "./Provenance";
import { CompareButton, type ComparedMetric } from "./SectorComparator";

/** Opens the sector comparator of a metric (PER, beta). */
type OnCompare = (metric: ComparedMetric) => void;

/** Card wrapping one section of the page; `id` is the anchor of the section menu. */
export const Section: React.FC<{ id: string; title: string; children: React.ReactNode }> = ({ id, title, children }) => (
  <section id={id} aria-labelledby={`${id}-title`} className="bg-white border-2 border-ink shadow-[3px_3px_0px_var(--color-ink)] p-4 sm:p-5 space-y-3 scroll-mt-4">
    <h2 id={`${id}-title`} className="text-sm font-black uppercase tracking-wider font-sans">
      {title}
    </h2>
    {children}
  </section>
);

/** Table classes shared by the sections. */
const TABLE = "w-full text-left text-xs border-collapse";
const TH = "py-2 px-2 font-bold uppercase";
const TD = "py-2 px-2 align-top tabular-nums";

/** Maps a grid field unit to a display unit. */
function displayUnit(unit: FieldUnit): "MFCFA" | "FCFA" | "%" | "nombre" {
  return unit;
}

/** Label of an input path, for the "missing" notes ("income.revenue" → "Chiffre d'affaires"). */
export function fieldLabel(grid: string, path: string): string {
  if (path === "currentPrice") return "cours";
  if (path === "market.sharesOutstanding") return "nombre de titres";
  for (const group of gridFieldGroups(grid)) {
    const found = group.fields.find((f) => f.path === path);
    if (found) return found.label.toLowerCase();
  }
  return path;
}

/** Section "Bourse" (§2); `onCompare` adds the beta comparator button. */
export const MarketSection: React.FC<{ data: FundamentalsResponse; onCompare?: OnCompare }> = ({ data, onCompare }) => {
  const m = data.market;
  const rows: { label: string; value: string; source: Provenance | null; compare?: ComparedMetric; hint?: string }[] = [
    { label: "Dernier cours", value: formatWithUnit(data.currentPrice, "FCFA"), source: data.currentPrice === null ? null : "sika" },
    { label: "Capitalisation boursière", value: formatWithUnit(data.marketCap, "MFCFA"), source: data.marketCap === null ? null : "computed", hint: "marketCap" },
    { label: "Nombre de titres", value: formatWithUnit(m?.sharesOutstanding, "titres"), source: m?.sharesOutstanding != null ? "sika" : null },
    { label: "Flottant", value: formatWithUnit(m?.floatPct, "%"), source: m?.floatPct != null ? "sika" : null, hint: "float" },
    { label: "Plus haut sur 1 an", value: formatWithUnit(m?.high52w, "FCFA"), source: m?.high52w != null ? "sika" : null },
    { label: "Plus bas sur 1 an", value: formatWithUnit(m?.low52w, "FCFA"), source: m?.low52w != null ? "sika" : null },
    {
      label: m?.avgVolume != null ? `Volume moyen (${m.avgVolumeSessions} séances)` : "Volume moyen",
      value: m?.avgVolume != null ? `${formatNumber(m.avgVolume, 0)} titres / séance` : NOT_PROVIDED,
      source: m?.avgVolume != null ? "sika" : null,
      hint: "avgVolume",
    },
    { label: "Bêta 1 an", value: m?.beta1y != null ? formatNumber(m.beta1y) : NOT_PROVIDED, source: m?.beta1y != null ? "sika" : null, compare: "beta", hint: "beta" },
  ];
  return (
    <Section id="bourse" title="Bourse">
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
        {rows.map((row) => (
          <div key={row.label} className="flex justify-between gap-2 border-b border-ink/10 py-1">
            <dt className="text-ink/80">
              {row.label}
              {row.hint && <GlossaryHint id={row.hint} />}
            </dt>
            <dd className={`font-bold text-right ${row.value === NOT_PROVIDED ? "text-ink/60 font-normal italic" : ""}`}>
              {row.value}
              <ProvenanceTag source={row.source} />
              {row.compare && onCompare && <CompareButton metric={row.compare} onOpen={onCompare} />}
            </dd>
          </div>
        ))}
      </dl>
      {m && <p className="text-ink/70">Données Sika du {m.fetchedAt.slice(0, 10)}.</p>}
    </Section>
  );
};

/** Provenance of one period field: manual per-share amounts moved to the current base are "adjusted". */
function fieldProvenance(period: ServedFinancialPeriod, path: string): Provenance | null {
  const source = period.fieldSources[path];
  if (!source) return null;
  if (source === "manual" && path.startsWith("perShare.") && period.perShareAdjustment !== 1) return "adjusted";
  return source;
}

const PERIOD_SHORT: Record<ServedFinancialPeriod["period"], string> = { FY: "Exercice", H1: "S1", Q1: "T1", Q3: "T3", "9M": "9 mois" };
const SCOPE_SHORT: Record<ServedFinancialPeriod["scope"], string> = { consolidated: "consolidés", standalone: "sociaux", unknown: "non précisé" };

/** Table of the given periods, rows generated from the stock's grid; empty rows are left out. */
const PeriodTable: React.FC<{ grid: string; periods: ServedFinancialPeriod[]; caption: string }> = ({ grid, periods, caption }) => {
  const groups = gridFieldGroups(grid);
  let hidden = 0;
  const body = groups.map((group) => {
    const rows = group.fields.filter((f) => {
      const any = periods.some((p) => readPeriodField(p, f.path) !== null);
      if (!any) hidden += 1;
      return any;
    });
    if (rows.length === 0) return null;
    return (
      <tbody key={group.id}>
        <tr className="bg-paper/60">
          <th scope="rowgroup" colSpan={periods.length + 1} className={`${TH} text-left`}>
            {group.title}
          </th>
        </tr>
        {rows.map((f) => (
          <tr key={f.path} className="border-t border-ink/10">
            <th scope="row" className={`${TD} font-normal`}>
              {f.label} <span className="text-ink/60">({f.unit})</span>
            </th>
            {periods.map((p) => {
              const value = readPeriodField(p, f.path);
              return (
                <td key={`${p.year}-${p.period}`} className={`${TD} text-right ${value === null ? "text-ink/60 italic" : ""}`}>
                  {value === null ? "—" : formatWithUnit(value, displayUnit(f.unit)).replace(/ (MFCFA|FCFA)$/, "")}
                  {value !== null && <ProvenanceTag source={fieldProvenance(p, f.path)} />}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    );
  });
  return (
    <div className="space-y-1">
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <caption className="text-left font-bold uppercase pb-1">{caption}</caption>
          <thead>
            <tr className="bg-ink text-paper">
              <th scope="col" className={TH}>
                Poste
              </th>
              {periods.map((p) => (
                <th key={`${p.year}-${p.period}`} scope="col" className={`${TH} text-right`}>
                  {p.period === "FY" ? p.year : `${PERIOD_SHORT[p.period]} ${p.year}`}
                  <span className="block font-normal normal-case">{SCOPE_SHORT[p.scope]}</span>
                </th>
              ))}
            </tr>
          </thead>
          {body}
        </table>
      </div>
      {hidden > 0 && <p className="text-ink/70">{hidden} poste(s) de la grille non renseigné(s) pour ces périodes.</p>}
    </div>
  );
};

/** Chronological order of the interim periods within a year (FY is never interim). */
const INTERIM_ORDER: Record<PeriodKind, number> = { Q1: 0, H1: 1, Q3: 2, "9M": 3, FY: 4 };

/** Section "Finances" (§3, §5): annual accounts (5 latest) and interim periods. */
export const FinancialsSection: React.FC<{ data: FundamentalsResponse }> = ({ data }) => {
  const annual = data.financials.filter((p) => p.period === "FY").sort((a, b) => a.year - b.year).slice(-5);
  const interim = data.financials
    .filter((p) => p.period !== "FY")
    .sort((a, b) => a.year - b.year || INTERIM_ORDER[a.period] - INTERIM_ORDER[b.period])
    .slice(-4);
  return (
    <Section id="finances" title="Finances">
      <p className="text-ink/80">Montants en millions de FCFA (MFCFA) ; montants par action en FCFA, sur la base actuelle des titres.</p>
      {annual.length === 0 ? (
        <p className="italic text-ink/70">Aucun compte annuel {NOT_PROVIDED}.</p>
      ) : (
        <PeriodTable grid={data.grid} periods={annual} caption="Comptes annuels" />
      )}
      {interim.length > 0 && <PeriodTable grid={data.grid} periods={interim} caption="Résultats intermédiaires" />}
    </Section>
  );
};

/** Value cell of a ratio: value, or why it is missing. */
const RatioCell: React.FC<{ ratio: RatioValue; grid: string }> = ({ ratio, grid }) => {
  if (ratio.value !== null) {
    return (
      <>
        {formatWithUnit(ratio.value, ratio.unit)}
        <ProvenanceTag source="computed" />
      </>
    );
  }
  if (ratio.note) return <span className="italic text-ink/70">{ratio.note}</span>;
  return (
    <span className="italic text-ink/70">
      {NOT_PROVIDED}
      {ratio.missing.length > 0 && ` (manque : ${ratio.missing.map((p) => fieldLabel(grid, p)).join(", ")})`}
    </span>
  );
};

/** Signed growth text ("+9 %", "−2,73 %"). */
function growthText(value: number | null): string | null {
  if (value === null) return null;
  return `${value > 0 ? "+" : ""}${formatNumber(value)} %`;
}

/** Section "Ratios" (§4, §5): latest ratios of the grid and 5-year history; `onCompare` adds the PER comparator button. */
export const RatiosSection: React.FC<{ data: FundamentalsResponse; onCompare?: OnCompare }> = ({ data, onCompare }) => {
  const analysis: FundamentalAnalysis = data.analysis;
  const years = analysis.history[0]?.values.map((v) => v.year) ?? [];
  return (
    <Section id="ratios" title="Ratios">
      {analysis.latestYear === null ? (
        <p className="italic text-ink/70">Aucun exercice disponible : ratios {NOT_PROVIDED}s.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <caption className="text-left font-bold uppercase pb-1">
                Exercice {analysis.latestYear} — grille {data.grid} (marché : cours actuel)
              </caption>
              <thead>
                <tr className="bg-ink text-paper">
                  <th scope="col" className={TH}>
                    Ratio
                  </th>
                  <th scope="col" className={`${TH} text-right`}>
                    Valeur
                  </th>
                </tr>
              </thead>
              <tbody>
                {analysis.latest.map((r) => (
                  <tr key={r.id} className="border-t border-ink/10">
                    <th scope="row" className={`${TD} font-normal`}>
                      {r.label}
                      <GlossaryHint id={r.id} />
                    </th>
                    <td className={`${TD} text-right`}>
                      <RatioCell ratio={r} grid={data.grid} />
                      {r.id === "per" && onCompare && <CompareButton metric="per" onOpen={onCompare} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto">
            <table className={TABLE}>
              <caption className="text-left font-bold uppercase pb-1">Historique sur {years.length} an(s)</caption>
              <thead>
                <tr className="bg-ink text-paper">
                  <th scope="col" className={TH}>
                    Indicateur
                  </th>
                  {years.map((y) => (
                    <th key={y} scope="col" className={`${TH} text-right`}>
                      {y}
                    </th>
                  ))}
                  <th scope="col" className={`${TH} text-right`}>
                    TCAM
                  </th>
                </tr>
              </thead>
              <tbody>
                {analysis.history.map((line) => (
                  <tr key={line.id} className="border-t border-ink/10">
                    <th scope="row" className={`${TD} font-normal`}>
                      {line.label} <span className="text-ink/60">({line.unit})</span>
                    </th>
                    {line.values.map((v) => {
                      const growth = growthText(line.growth.find((g) => g.year === v.year)?.value ?? null);
                      return (
                        <td key={v.year} className={`${TD} text-right ${v.value === null ? "text-ink/60 italic" : ""}`}>
                          {v.value === null ? "—" : formatNumber(v.value, line.unit === "MFCFA" ? 0 : 2)}
                          {growth && <span className="block text-ink/70">{growth}</span>}
                        </td>
                      );
                    })}
                    <td className={`${TD} text-right`}>
                      {line.cagr.value !== null ? `${formatNumber(line.cagr.value)} %` : <span className="text-ink/60 italic">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Section>
  );
};

/** Section "Dividendes" (§7): detachment calendar, net amounts on the current share base. */
export const DividendsSection: React.FC<{ data: FundamentalsResponse }> = ({ data }) => {
  const payout = data.analysis.latest.find((r) => r.id === "payout");
  const yieldRatio = data.analysis.latest.find((r) => r.id === "dividendYield");
  return (
    <Section id="dividendes" title="Dividendes">
      {(payout || yieldRatio) && (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
          {[yieldRatio, payout].filter((r): r is RatioValue => r !== undefined).map((r) => (
            <div key={r.id} className="flex justify-between gap-2 border-b border-ink/10 py-1">
              <dt className="text-ink/80">
                {r.label}
                <GlossaryHint id={r.id} />
              </dt>
              <dd className="font-bold text-right">
                <RatioCell ratio={r} grid={data.grid} />
              </dd>
            </div>
          ))}
        </dl>
      )}
      {data.dividendEvents.length === 0 ? (
        <p className="italic text-ink/70">Calendrier des détachements {NOT_PROVIDED}.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <caption className="text-left font-bold uppercase pb-1">Détachements (page Événements Sika)<GlossaryHint id="detachment" /></caption>
            <thead>
              <tr className="bg-ink text-paper">
                <th scope="col" className={TH}>
                  Date ex-dividende
                </th>
                <th scope="col" className={TH}>
                  Paiement
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Net / action (base actuelle)
                </th>
                <th scope="col" className={`${TH} text-right`}>
                  Montant publié
                </th>
              </tr>
            </thead>
            <tbody>
              {data.dividendEvents.map((e) => (
                <tr key={e.exDate} className="border-t border-ink/10">
                  <td className={TD}>{e.exDate}</td>
                  <td className={TD}>{e.paymentDate ?? "—"}</td>
                  <td className={`${TD} text-right`}>
                    {formatWithUnit(e.netAdjustedAmount, "FCFA")}
                    {e.netAdjustedAmount !== null && <ProvenanceTag source={e.adjustmentFactor !== 1 || e.basis === "gross" ? "adjusted" : "sika"} />}
                    {e.basisUnverified && <span className="block text-amber-800">à vérifier</span>}
                  </td>
                  <td className={`${TD} text-right`}>
                    {formatWithUnit(e.amount, "FCFA")} {e.basis === "gross" ? "brut" : "net"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
};

const IDENTITY_LABELS: Record<string, string> = {
  foundedYear: "Création",
  listingYear: "Introduction en bourse",
  activities: "Activités",
  marketPosition: "Position sur le marché",
  competitors: "Concurrents",
};
const STRATEGY_LABELS: Record<string, string> = {
  competitiveAdvantage: "Avantage concurrentiel",
  positioning: "Positionnement",
  competition: "Concurrence",
  dependency: "Dépendance économique",
  regulation: "Réglementation",
  investments: "Investissements",
  innovation: "Innovation",
  governance: "Gouvernance",
  risks: "Risques",
};

/** Section "Profil" (§1, §6): shareholders and executives, validated qualitative profile. */
export const ProfileSection: React.FC<{ data: FundamentalsResponse }> = ({ data }) => {
  const q = data.qualitative;
  const m = data.market;
  return (
    <Section id="profil" title="Profil">
      <div className="space-y-1">
        <h3 className="font-bold uppercase">Actionnaires</h3>
        {m && m.shareholders.length > 0 ? (
          <ul className="list-disc pl-5">
            {m.shareholders.map((s) => (
              <li key={s.name}>
                {s.name} : {formatNumber(s.pct)} %
              </li>
            ))}
          </ul>
        ) : (
          <p className="italic text-ink/70">{NOT_PROVIDED}</p>
        )}
        <h3 className="font-bold uppercase pt-2">Dirigeants</h3>
        <p className={m?.executives ? "" : "italic text-ink/70"}>{m?.executives ?? NOT_PROVIDED}</p>
        {m && <ProvenanceTag source="sika" />}
      </div>

      {q ? (
        <div className="space-y-2">
          <dl className="space-y-1">
            {Object.entries({ ...q.identity, ...q.strategy }).map(([key, value]) => (
              <div key={key}>
                <dt className="font-bold">{IDENTITY_LABELS[key] ?? STRATEGY_LABELS[key] ?? key}</dt>
                <dd className={value === null ? "italic text-ink/70" : "whitespace-pre-line"}>{value === null ? NOT_PROVIDED : String(value)}</dd>
              </div>
            ))}
          </dl>
          <p className="font-bold uppercase">Sources</p>
          <ul className="space-y-1">
            {q.sources.map((s) => (
              <li key={s.uri}>
                <a href={s.uri} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline break-all">
                  {s.title}
                  <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="italic text-ink/70">Stratégie, concurrence et risques : profil qualitatif pas encore validé.</p>
      )}
    </Section>
  );
};

const STATUS_LABELS: Record<CompletenessStatus, { text: string; style: string }> = {
  complete: { text: "Complet", style: "bg-emerald-100 text-emerald-900 border-emerald-700" },
  partial: { text: "Partiel", style: "bg-amber-100 text-amber-900 border-amber-700" },
  missing: { text: "Manquant", style: "bg-rose-100 text-rose-900 border-rose-700" },
  later: { text: "À venir", style: "bg-paper text-ink border-ink/50" },
};

/** Section "Complétude" (§10): checklist and score. */
export const CompletenessSection: React.FC<{ data: FundamentalsResponse }> = ({ data }) => {
  const { items, score } = data.analysis.completeness;
  return (
    <Section id="completude" title="Complétude">
      <p>
        <strong>{score} %</strong> de la checklist d'analyse est couvert (complet = 1 point, partiel = ½).
      </p>
      <div className="overflow-x-auto">
        <table className={TABLE}>
          <caption className="sr-only">Checklist d'analyse en 15 points</caption>
          <thead>
            <tr className="bg-ink text-paper">
              <th scope="col" className={TH}>
                N°
              </th>
              <th scope="col" className={TH}>
                Information
              </th>
              <th scope="col" className={TH}>
                Priorité
              </th>
              <th scope="col" className={TH}>
                Statut
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-t border-ink/10">
                <td className={TD}>{item.id}</td>
                <th scope="row" className={`${TD} font-normal`}>
                  {item.label}
                  <span className="block text-ink/70">{item.detail}</span>
                </th>
                <td className={TD}>{item.priority === "indispensable" ? "Indispensable" : "Importante"}</td>
                <td className={TD}>
                  <span className={`inline-block border px-1.5 font-bold ${STATUS_LABELS[item.status].style}`}>{STATUS_LABELS[item.status].text}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
};
