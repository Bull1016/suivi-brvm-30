# Plan d'action — Analyse fondamentale d'une action

> **Source fonctionnelle** : [Analyse_Fondamentale.md](Analyse_Fondamentale.md) (§1 à §10).
> **Rédigé le** : 03/12/2026, à partir du code de `main` au commit `e36ea6c`.
> **Objectif final** (hors périmètre de ce plan) : noter chaque entreprise et calculer un score d'opportunité d'investissement par modèle mathématique. Ce plan prépare les données et les calculs dont ce score aura besoin.
> **Statut** : décisions D1–D20 validées (03/12/2026). **Plan réalisé** : phases 0 à 9 faites les 03 et 04/12/2026 (détail de chaque phase au §5, résultats de la phase 0 au §10). Reste hors plan : le calcul du score (§8) et les actions opérateur après déploiement (§6).

---

## 1. Décisions validées (03/12/2026)

| # | Sujet | Décision |
|---|---|---|
| D1 | Source des états financiers (compte de résultat, bilan, flux) | **Saisie manuelle** dans `/admin` (protégée par `ADMIN_TOKEN`), stockage Redis. |
| D2 | Grilles sectorielles | **Une grille par secteur BRVM** (7 grilles), déduite du secteur de la composition, sans exception titre par titre. Remplace les 3 grilles suggérées par la doc. |
| D3 | Périmètre de la V1 | **Tout**, valorisation comprise (§1 à §8 de la doc). |
| D4 | Migration Sika → brvm.org | **Abandonnée** ; le plan de migration a été supprimé. Sika reste la source de marché. |
| D5 | Hypothèses de valorisation | **Simulateur côté visiteur**, recalcul dans le navigateur, **rien n'est stocké**. |
| D6 | Valeurs de départ du simulateur | **Préremplies par grille** (constantes dans le code, modifiables par le visiteur) ; valeurs validées le 03/12/2026 (§10.5). |
| D7 | Verdict de valorisation | **±10 %** : sous-évaluée si valeur estimée > cours + 10 %, surévaluée si < cours − 10 %, sinon correctement valorisée. |
| D8 | Informations qualitatives (§1 identité, §6 stratégie et risques) | **IA sourcée + validation humaine** : Gemini + Google Search propose, un opérateur valide dans `/admin` avant affichage. |
| D9 | Nombre d'actions, flottant, capitalisation, actionnaires | **Fiche Société Sika** (§2.2). |
| D10 | Unité et périmètre comptable | **Millions de FCFA**, comptes **consolidés** quand ils existent, sinon sociaux ; périmètre enregistré par exercice. |
| D11 | Conflit Sika / saisie manuelle sur un même champ | **La saisie manuelle fait foi.** L'import Sika ne l'écrase plus ; l'écart est signalé dans `/admin`. |
| D12 | Split SNTS, attribution gratuite BOAB (et futures opérations sur titres) | **Ajuster l'historique** : table d'opérations sur titres (symbole, date, facteur) appliquée aux montants par action antérieurs ; tout est exprimé sur la base actuelle des titres. |
| D13 | Affichage | **Page dédiée `/action/<SYMB>`**, pleine largeur, adressable par URL. Le tiroir actuel garde un résumé et un lien « Analyse complète ». |
| D14 | Plus haut / plus bas 52 semaines, volume moyen | **Sika** : ligne « 1 an » de la page cotation et page Historiques (§2.2). |
| D15 | Fréquence d'import Sika | **Avec le lot dividendes** : cron 02:00, lot de 5 titres (cycle de 6 jours). |
| D16 | Résultats trimestriels et semestriels | **Dès la V1, saisie manuelle** des principaux agrégats. |
| D17 | Date de détachement du dividende | **Page Événements Sika** (§2.2). |
| D18 | Historique des saisies | **Journal complet** (champ, ancienne et nouvelle valeur, date). Un seul jeton admin : pas d'auteur nominatif. |
| D19 | Champs, ratios et méthodes par grille | **Validés tels que proposés au §3.** |
| D20 | Base des dividendes par action (Q11, phase 0) | **Net**, comme les calendriers BRVM et la page cotation Sika. Taux d'IRVM par pays en constante pour reconstituer le brut si besoin ; un montant Sika identifié comme brut est converti, un montant ambigu est signalé dans `/admin`. |

---

## 2. État des lieux

### 2.1 Ce que l'application affiche déjà (`StockDetailDrawer.tsx`)

| Bloc | Donnée | Source |
|---|---|---|
| En-tête | Symbole, nom, pays, secteur BRVM | `data/brvm30-composition.json` |
| Cours | Dernier cours, variation, plus haut, plus bas du jour | Sika `/marches/aaz` (cron 01:00) |
| Dividendes | Historique 5 ans, série, statut, dernier dividende | Sika `/marches/cotation_<SYMB>.<pays>` (cron 02:00, lot de 5) |
| Description | Texte IA sourcé (Gemini + Google Search), cache 30 j | `GET /api/brvm30/company-description/:symbol/:country` |
| Actions | Lien Sika, recharger les dividendes, comparateur | — |

L'application est une SPA sans routeur : seule `/admin` est distinguée dans `src/main.tsx`. La page `/action/<SYMB>` demande donc un routage minimal (phase 5) et une règle de réécriture côté Vercel et Express.

### 2.2 Pages Sika exploitables (vérifiées le 03/12/2026 sur SNTS, BOAB, SPHC)

| Page | Données utiles | Couvre la doc |
|---|---|---|
| `/marches/societe/<SYMB>.<pays>` | Nombre de titres, flottant, valorisation (MFCFA), principaux actionnaires (`NOM*%;…`), dirigeants, présentation ; sur 2021–2025 en MFCFA : chiffre d'affaires, résultat net, BNPA, PER, dividende | §1, §2, §3A partiel, §5, §7 |
| `/marches/cotation_<SYMB>.<pays>` (**déjà scrapée** pour les dividendes) | Tableau « Plus haut / Plus bas / Variation » par période (1 semaine, 1 mois, 1er janvier, **1 an**, 3 ans), volume du jour (titres et FCFA), ouverture, bêta 1 an | §2 (52 semaines) |
| `/marches/historiques/<SYMB>.<pays>` | ≈ 60 dernières séances : date, clôture, plus bas, plus haut, ouverture, volume titres, volume FCFA, variation | §2 (volume moyen ≈ 3 mois) |
| `/marches/events/<SYMB>.<pays>` | Détachements de dividende (période + montant brut **non ajusté**), dates de publication des résultats (annuels, semestriels, trimestriels), dates d'AG | §7 (date de détachement), calendrier |

Constats :
- **Banques** : la ligne s'appelle « Chiffre d'affaires » ; c'est bien le **PNB** (vérifié en phase 0, §10).
- **Split SNTS** : la fiche Société **et la page cotation** sont ajustées (dividende 2025 = 174, plus bas 5 ans = 1 350, 1 milliard de titres) ; seule la page Événements ne l'est pas (1 740). Le split n'apparaît pas dans les événements : il est **saisi** dans la table d'opérations sur titres (D12). *(Corrigé en phase 0 : la page cotation était donnée comme non ajustée.)*
- La page Événements donne une **période** « du <date ex-dividende> au <date de paiement> » : la première date est la date ex-dividende (vérifié en phase 0, §10).
- Les montants de dividende de Sika **mélangent brut et net** selon la page et le titre (§10, point 5).
- Bilan, flux de trésorerie, dettes, capitaux propres, indicateurs sectoriels : **absents** → saisie manuelle.

### 2.3 Écart entre la doc et l'existant

| § doc | Besoin | Existant | Source retenue |
|---|---|---|---|
| §1 | Dénomination, secteur, pays | ✅ | — |
| | Création, introduction en bourse, activités, position, concurrents | ❌ (description IA libre) | IA sourcée + validation |
| | Actionnaires, gouvernance | ❌ | Fiche Société |
| §2 | Cours | ✅ | — |
| | Nombre d'actions, capitalisation, flottant | ❌ | Fiche Société (capitalisation recalculée : cours × titres) |
| | Plus haut / plus bas 52 semaines | ❌ | Page cotation, ligne « 1 an » |
| | Volume moyen | ❌ | Page Historiques |
| | Rendement du dividende | ❌ | Calcul |
| §3 | Compte de résultat | ⚠️ CA, RN, BNPA via Sika | Sika + saisie |
| | Bilan, flux de trésorerie | ❌ | Saisie |
| §3 | Résultats trimestriels / semestriels | ❌ | Saisie (D16) |
| §4 | Ratios | ❌ | Calcul |
| §5 | Historique 5 ans + tendances | ⚠️ dividendes seulement | Calcul |
| §6 | 9 rubriques qualitatives | ❌ | IA sourcée + validation |
| §7 | Payout, bénéfices non distribués, date de détachement | ❌ | Calcul + page Événements |
| §8 | PER, DDM, P/B, EV/EBIT, EV/EBITDA, DCF | ❌ | Simulateur visiteur |
| §10 | Checklist 15 points | ❌ | Indicateur de complétude |

---

## 3. Grilles sectorielles (D2)

Une grille par secteur BRVM, déduite automatiquement de `data/brvm30-composition.json` :

| Grille (secteur BRVM) | Titres | Champs propres (validés, D19) | Ratios mis en avant | Méthodes de valorisation |
|---|---|---|---|---|
| Services Financiers (15) | SGBC, CBIBF, ETIT, BOAB, BOABF, BOAC, BOAN, BOAS, BOAM, SIBC, ECOC, NSBC, ORGT, BICB, SAFC | PNB, charges d'exploitation, coût du risque, encours de crédits, dépôts clientèle, créances en souffrance, fonds propres réglementaires, ratio de solvabilité | ROE, coefficient d'exploitation, coût du risque / encours, crédits / dépôts, taux de créances en souffrance | P/B, PER, DDM |
| Télécommunications (3) | SNTS, ORAC, ONTBF | EBITDA, CAPEX, dotations aux amortissements, nombre d'abonnés | Marge d'EBITDA, CAPEX / CA, FCF, dette nette / EBITDA | EV/EBITDA, DCF, DDM, PER |
| Services Publics (1) | CIEC | EBITDA, CAPEX, créances sur l'État | Marge d'EBITDA, FCF, délai de recouvrement, endettement | DDM, DCF, PER |
| Consommation de Base (4) | SOGC, SPHC, STBC, SLBC | Coût des ventes, stocks, BFR, CAPEX, volumes produits | Marge brute, marge opérationnelle, rotation des stocks, FCF | PER, EV/EBIT, DCF |
| Consommation Discrétionnaire (3) | CFAC, UNXC, LNBB | Coût des ventes, stocks, créances clients, BFR | Marges, rotation du BFR, liquidité générale | PER, EV/EBIT, DDM |
| Industriels (2) | SDSC, SIVC | EBITDA, CAPEX, BFR | Marge d'EBITDA, endettement, FCF | EV/EBITDA, EV/EBIT, PER |
| Énergie (2) | TTLC, SHEC | Volumes vendus, coût des ventes, stocks, BFR | Marge brute, rotation des stocks, FCF, rendement | PER, DDM, EV/EBIT |

Socle commun à toutes les grilles : compte de résultat, bilan et flux du §4.1, BPA, dividende par action. Les ratios non pertinents pour une grille sont masqués (marges industrielles pour une banque, par exemple).

---

## 4. Modèle de données

### 4.1 Types (`lib/brvm/types.ts`, seul fichier de types)

```ts
/** One grid per BRVM sector (D2); the value is the sector label of the composition. */
type AnalysisGrid = CompositionEntry["sector"];
type AccountsScope = "consolidated" | "standalone";
type FieldSource = "sika" | "manual";
type PeriodKind = "FY" | "H1" | "Q1" | "Q3" | "9M";

/** Sika company + quote + history pages (one record per stock). */
interface MarketProfile {
  sharesOutstanding: number | null;
  floatPct: number | null;
  shareholders: { name: string; pct: number }[];
  executives: string | null;
  high52w: number | null;
  low52w: number | null;
  avgVolume: number | null;            // shares/session over the sessions listed
  avgVolumeSessions: number;
  beta1y: number | null;
  fetchedAt: string;
}

/** One reporting period, amounts in MFCFA, every field nullable (never invented). */
interface FinancialPeriod {
  year: number;
  period: PeriodKind;                  // "FY" = annual accounts
  scope: AccountsScope;
  income: { revenue, costOfSales, operatingIncome, financialResult, preTaxIncome,
            netIncome, netIncomeGroupShare, ebitda, depreciation };
  balance?: { totalAssets, fixedAssets, inventories, receivables, cash, currentAssets,
              equity, financialDebt, payables, currentLiabilities, totalLiabilities };
  cashFlow?: { operating, investing, financing, capex };
  sector?: Record<string, number | null>;   // grid-specific fields (§3)
  perShare: { eps, dps };              // FCFA, on the share base of that year (adjusted on read)
  fieldSources: Record<string, FieldSource>;
  documentUrl?: string;
  updatedAt: string;
}

/** Split, bonus issue… applied to per-share amounts dated before `date` (D12). */
interface CorporateAction { symbol: string; date: string; factor: number; label: string }

/** Dividend event from the Sika events page (D17): ex-date → payment date, raw amount, not adjusted. */
interface DividendEvent { exDate: string; paymentDate?: string; amount: number; basis: "net" | "gross" } // amount as read; converted to net on read (D20)

/** One admin change (D18). */
interface AuditEntry { at: string; symbol: string; path: string; before: unknown; after: unknown }

/** Qualitative profile proposed by Gemini, served only once validated (D8). */
interface QualitativeProfile {
  status: "pending" | "validated";
  identity: { foundedYear, listingYear, activities, marketPosition, competitors };
  strategy: { competitiveAdvantage, positioning, competition, dependency, regulation,
              investments, innovation, governance, risks };
  sources: BulletinSource[];
  generatedAt: string;
  validatedAt?: string;
}
```

Ratios, ajustements et valorisation **ne sont pas stockés** : fonctions pures recalculées à la lecture.

### 4.2 Persistance (Redis, toujours via `store.ts`)

| Clé / champ | Contenu | Écrit par |
|---|---|---|
| `brvm:stock:<SYMB>` champ `market` | `MarketProfile` | lot Sika 02:00 (verrou par titre) |
| `brvm:stock:<SYMB>` champ `financials` | `FinancialPeriod[]` (5 exercices + périodes intermédiaires de l'exercice en cours) | lot Sika (champs `sika` non saisis) + `/admin` |
| `brvm:stock:<SYMB>` champ `dividendEvents` | `DividendEvent[]` | lot Sika |
| `brvm:stock:<SYMB>` champ `qualitative` | profil validé | `/admin` |
| `brvm:qualitative-pending:<SYMB>` | proposition IA en attente | service IA |
| `brvm:corporate-actions` | `CorporateAction[]` | `/admin` |
| `brvm:audit:<SYMB>` | liste Redis d'`AuditEntry` (bornée, par exemple 500 entrées) | `/admin` |

Règle de fusion (D11) : à l'import, un champ dont la source est `manual` n'est jamais écrasé ; si la valeur Sika diffère de plus de 1 %, l'écart est conservé et affiché dans `/admin`.
Pas de seed dans `data/` : un titre sans donnée affiche « non renseigné ».

---

## 5. Phases

### Phase 0 — Cadrage et fixtures (½ j) — résultats au §10
1. [x] Fixtures réduites dans `tests/fixtures/` : fiche Société, page Historiques et page Événements pour SNTS, BOAB et SPHC ; ajouter le tableau des périodes à `sika-cotation.html`.
2. [x] Vérifier que « chiffre d'affaires » Sika = PNB pour BOAB.
3. [x] Vérifier sur un avis BRVM que la première date de la période Événements est bien la date de détachement.
4. [x] Relever la date exacte et le facteur du split SNTS (avis BRVM à archiver).
5. [x] Faire valider les valeurs de départ du simulateur (D6) : validées le 03/12/2026 (§10.5).

### Phase 1 — Modèle, stockage, lecture (1 j) — faite le 03/12/2026
1. [x] Types du §4.1 (`lib/brvm/types.ts`), avec D20 : `DividendEvent.basis` et `paymentDate`.
2. [x] `store.ts` : `getStockFundamentals` / `saveStockFundamentals` (verrou par titre), `getCorporateActions` / `saveCorporateActions` (verrou d'état), `appendAuditEntries` / `getAuditEntries` (liste Redis, 500 entrées, la plus récente en tête).
3. [x] `lib/brvm/fundamentals/adjust.ts` : opérations sur titres (D12) et conversion en net (D20). **Écart avec le plan initial** : d'après la phase 0, les montants Sika des pages Société et cotation sont déjà sur la base actuelle ; ils ne sont **pas** réajustés, pas plus que `StockData.dividends`. Seuls les montants saisis et les événements Sika le sont. La date de référence d'une période est sa date de clôture (31/12 pour un exercice). Taux d'IRVM connus : Côte d'Ivoire 12 % seulement (§10.4) ; un brut d'un autre pays est servi avec un net `null`.
4. [x] `GET /api/brvm30/fundamentals/:symbol` (`routes.ts` + `api/brvm30/fundamentals/[symbol].ts`) : profil de marché, capitalisation (cours × titres, MFCFA), périodes et événements ajustés, opérations du titre, qualitatif validé uniquement.
5. [x] Tests (`tests/fundamentals.test.ts`) : titre vide (`pending`), titre complet, ajustement SNTS (1 740 → 174), mode mémoire et Redis simulé.

Point d'attention (traité en phase 3) : `saveState` supprimait toute la clé `brvm:stock:<SYMB>` d'un titre sortant, saisies comprises ; les champs fondamentaux sont désormais conservés.

### Phase 2 — Import Sika dans le lot dividendes (2 j) — faite le 03/12/2026
1. [x] Parseurs dans `scrape.ts`, lecture **par libellé** et nombres français : `parseCompanyPage`, `parseQuoteProfile` (ligne « 1 an » et bêta de la page cotation déjà téléchargée), `parseHistoryPage`, `parseEventsPage` (détachements seulement : date ex-dividende, date de paiement, montant).
2. [x] Contrôles (`lib/brvm/fundamentals/import.ts`) : années consécutives et BNPA ≈ RN / nombre de titres (tolérance 2 %, base actuelle) → sinon bloc Société rejeté ; plus bas ≤ cours ≤ plus haut sur 1 an → sinon fourchette rejetée (bêta conservé). Un bloc rejeté laisse les valeurs déjà stockées ; motif journalisé (`console.warn`).
3. [x] `syncDividendsBatch` : 3 requêtes séquentielles de plus par titre (`scrapeStockFundamentals`). Une page n'est lancée que si elle peut finir avant 55 s (`DIVIDEND_BATCH_HARD_LIMIT_MS`). **Mesure du 03/12/2026** : ≈ 4 s par titre pour les 4 pages (SNTS, BOAB, SPHC, ORAC, SGBC), soit ≈ 20 s pour un lot de 5 : le lot de 5 est conservé.
4. [x] Fusion selon D11 (`mergeSikaFinancials`) : champ `manual` jamais écrasé ; écart > 1 % conservé dans `FinancialPeriod.discrepancies` (montants par action comparés sur la base actuelle). Une période créée par l'import a un périmètre `unknown`, à préciser dans `/admin`.
5. [x] Bouton « Recharger » (`syncDividendsForSymbol`) : recharge aussi ces pages.
6. [x] Tests sur fixtures (`tests/fundamentals-import.test.ts`) : banque (BOAB), télécoms (SNTS), conso de base (SPHC), rejet par bloc, page en erreur, budget, chaîne complète « Recharger » → API.

Base des événements (D20) : chaque détachement est comparé au dividende net (base actuelle) de l'exercice précédent de la page cotation. Égal → `net` ; égal une fois l'IRVM retenu → `gross` (SPHC 2026 : 489) ; sinon `net` supposé et `basisUnverified: true`, à traiter dans `/admin`. Sans opération sur titres saisie, tous les événements SNTS sont signalés ; avec l'attribution gratuite BOAB, les détachements 2022 et 2023 restent signalés (§10.4).

### Phase 3 — Saisie manuelle dans `/admin` (3 j) — faite le 03/12/2026
1. [x] Sélecteur de titre, puis formulaire par période (exercices + intermédiaires, nouvelle période possible), généré à partir de la grille (`lib/brvm/fundamentals/grids.ts`, table unique partagée serveur/front) ; valeurs Sika affichées avec leur source (« Sika » / « Saisie ») et l'écart éventuel. Seuls les champs modifiés sont envoyés ; un champ vidé efface la saisie (l'import Sika peut alors le remplir). Les montants par action se saisissent sur la base de l'époque (ajustés à la lecture).
2. [x] Champs : période, périmètre (obligatoire : consolidés ou sociaux), URL https du document source, montants (MFCFA ; FCFA par action ; % et nombres pour quelques indicateurs propres).
3. [x] Écran des opérations sur titres (ajout, suppression) + liste des détachements à vérifier (`basisUnverified`).
4. [x] Validation serveur (`lib/brvm/fundamentals/manual.ts`) : nombres finis, champs de la grille uniquement, bilan équilibré (total actif / total passif capitaux propres compris, tolérance 1 %), période close.
5. [x] `POST /api/brvm30/fundamentals/:symbol` et `POST /api/brvm30/corporate-actions` (`auth: "admin"`, profil de rate limit `admin` : 60 / 15 min, compté avant le contrôle du jeton) ; chaque modification ajoute une entrée au journal (une confirmation d'une valeur Sika est journalisée en `<champ>#source`).
6. [x] Consultation du journal par titre : `GET /api/brvm30/audit/:symbol` (jeton requis).
7. [x] Tests (`tests/fundamentals-admin.test.ts`, `tests/admin-fundamentals.test.tsx`) : refus sans jeton, bilan déséquilibré, écriture puis relecture ajustée, journal, opérations sur titres, formulaire.

Point d'attention de la phase 1 traité : un titre qui sort de l'indice perd ses données de marché, mais ses champs fondamentaux (saisies comprises) sont conservés et retrouvés s'il revient.

### Phase 4 — Ratios et historique (1,5 j) — faite le 03/12/2026
1. [x] `lib/brvm/fundamentals/ratios.ts`, fonctions pures partagées serveur/front : marges (nette, opérationnelle, brute, EBITDA), ROE, ROA, endettement, dette nette / EBITDA, liquidité générale, BPA, PER, P/B, FCF, CAPEX / CA, rendement, taux de distribution, bénéfices non distribués ; ratios propres : coefficient d'exploitation, coût du risque / encours, crédits / dépôts, créances en souffrance, solvabilité (banques), délai de recouvrement et créances sur l'État (services publics), rotation des stocks, BFR en jours de CA. Ordre d'affichage par grille, ratios mis en avant d'abord ; la grille bancaire masque marges industrielles, liquidité, endettement et FCF.
2. [x] Un ratio vaut `null` si une donnée manque (jamais 0), avec la liste des champs manquants ; `note` « non significatif » pour un PER ou un taux de distribution sur perte, un ROE ou un endettement sur capitaux propres négatifs, une dette nette / EBITDA sur EBITDA négatif. Conventions : CAPEX, coût des ventes et coût du risque lus en valeur absolue ; FCF = flux d'exploitation − CAPEX, ou flux d'exploitation + flux d'investissement sans CAPEX. Les ratios de marché (PER, P/B, rendement) n'utilisent que le cours actuel, sur le dernier exercice.
3. [x] Historique 5 ans (§5) : CA, résultat d'exploitation, résultat net, capitaux propres, dettes financières, trésorerie, BPA, dividende, ROE ; croissance annuelle et TCAM (non significatif si la valeur de départ ≤ 0).
4. [x] Indicateur de complétude calqué sur la checklist §10 (15 points, statut complet / partiel / manquant / plus tard, score en % hors points « plus tard »).
5. [x] Servi dans `GET /api/brvm30/fundamentals/:symbol` (champ `analysis`), recalculé à chaque lecture, rien n'est stocké.
6. [x] Tests (`tests/fundamentals-ratios.test.ts`) sur les données réelles SNTS et BOAB (PER 9,91 et croissances du CA identiques à Sika) et cas limites.

### Phase 5 — Page `/action/<SYMB>` (3 j) — faite le 04/12/2026
1. [x] Routage minimal sans dépendance (`src/utils/route.ts`, `src/main.tsx`), navigation par rechargement complet ; réécriture `/action/:symbol` → `index.html` dans `vercel.json` (Express et Vite servent déjà la SPA) ; symbole hors indice → « Titre introuvable ».
2. [x] Sections (`src/components/stock/`) : **Bourse**, **Finances** (5 derniers exercices + 4 dernières périodes intermédiaires, lignes générées depuis la grille, postes vides masqués et comptés), **Ratios** (dernier exercice selon la grille + historique 5 ans avec croissance et TCAM), **Dividendes** (rendement, taux de distribution, calendrier des détachements en net base actuelle, montants « à vérifier »), **Profil** (actionnaires, dirigeants, qualitatif validé avec sources), **Valorisation** (emplacement de la phase 7), **Complétude** (checklist et score).
3. [x] Provenance de chaque valeur (Sika, Saisie, Calcul, Ajusté) avec légende ; « non renseigné » si absente, avec les champs manquants pour un ratio.
4. [x] Tiroir : résumé (capitalisation, PER, rendement) + lien « Analyse complète » (`FundamentalsSummary`).
5. [x] Hook `useFundamentals.ts` (`AbortController`, `notFound`) ; rien dans `App.tsx`.
6. [x] Accessibilité : tableaux avec `<caption>` et `scope`, en-têtes de ligne, menu de sections et liens de 44 px ; mode sombre (bouton de thème sur la page) ; tableaux défilants sur mobile.
7. [x] Tests (`tests/stock-page.test.tsx`) : routage, titre sans données, banque (BOAB réel), industrie (saisie ajustée), symbole inconnu, résumé du tiroir.

Contrôle visuel du 04/12/2026 (serveur local, SNTS rechargé depuis Sika) : page rendue sans erreur console. Le cours local venait du seed (42 500, avant le split) : capitalisation et PER faux d'un facteur 10 tant que la synchro des cours n'a pas tourné, et fourchette 1 an rejetée par le contrôle de la phase 2, comme prévu.

### Phase 6 — Qualitatif IA sourcé + validation (2 j) — faite le 04/12/2026
1. [x] `generateQualitativeProfile()` dans `gemini.ts` : Google Search, JSON demandé dans le texte (le mode JSON ne se combine pas avec l'outil de recherche), lu et nettoyé par `lib/brvm/fundamentals/qualitative.ts` (texte brut, sans balise ni Markdown ni renvoi « [1] », années plausibles, 2 000 caractères au plus par champ). **Sources obligatoires** : sans source ou sans JSON exploitable, rien n'est enregistré (422).
2. [x] Déclenchement depuis `/admin` uniquement : `POST /api/brvm30/qualitative/:symbol` (`action: "generate" | "validate" | "reject"`) et `GET` pour la relecture, jeton opérateur ; profil de rate limit dédié `qualitative` (10 générations / heure) en plus du profil `admin`. La proposition attend dans `brvm:qualitative-pending:<SYMB>` (expire après 30 jours) et n'est jamais servie au public.
3. [x] Écran de validation (`QualitativeReview`) : relire, corriger chaque champ, décocher des sources (on ne peut garder que des sources de la proposition, au moins une), valider ou rejeter. Génération, rejet et chaque champ publié modifié sont journalisés.
4. [x] Rendu sans HTML brut (texte React échappé) ; liens de sources externes ouverts dans un nouvel onglet, aucune nouvelle origine CSP.
5. [x] Tests avec Gemini simulé (`tests/qualitative.test.ts`, `tests/admin-fundamentals.test.tsx`) : lecture de la réponse, refus sans source, proposition invisible du public, publication corrigée, rejet, rate limit, jeton requis, erreur générique.

### Phase 7 — Simulateur de valorisation (2 j) — faite le 04/12/2026
1. [x] `lib/brvm/fundamentals/valuation.ts` : PER cible (BPA, ou RN / titres), P/B cible, DDM (Gordon : DPS × (1 + g) / (k − g)), DCF (FCF croissant à g sur l'horizon + valeur terminale, actualisés au coût des fonds propres, moins la dette nette), EV/EBIT, EV/EBITDA (multiple × agrégat − dette financière + trésorerie). Valeur d'entreprise au cours affichée (capitalisation + dette financière − trésorerie).
2. [x] Méthodes proposées selon la grille (§3) ; hypothèses préremplies par grille (§10.5, D6), modifiables, bouton « valeurs par défaut », rien n'est stocké ni envoyé (`ValuationSimulator`, section Valorisation de `/action/<SYMB>`).
3. [x] Verdict ±10 % (D7) et écart en % par méthode, plus une synthèse (moyenne des méthodes calculables).
4. [x] Garde-fous : taux d'actualisation ≤ croissance → message, DDM et DCF non calculés ; BPA, dividende, FCF, EBITDA ou EBIT ≤ 0 → « non significatif » ; valeur des fonds propres négative → pas de verdict ; donnée manquante → « non renseigné » avec la liste.
5. [x] Mention « Simulation à titre indicatif, pas un conseil en investissement ».
6. [x] Tests des formules contre des valeurs calculées à la main (`tests/valuation.test.tsx`) et du composant. Le point 15 de la checklist (« Valorisation de l'action ») compte désormais les méthodes de la grille calculables avec les hypothèses par défaut.

Contrôle visuel du 04/12/2026 (BOAB, cours local 9 000 FCFA) : PER 9 × 495,73 = 4 462 FCFA, Gordon 585 × 1,03 / 0,10 = 6 026 FCFA, P/B « non renseigné » faute de capitaux propres saisis.

### Phase 8 — Préparation du score (½ j) — faite le 04/12/2026
`fundamentalSnapshot(symbol)` et `fundamentalSnapshots()` (`lib/brvm/service.ts`, construction dans `lib/brvm/fundamentals/snapshot.ts`) : entrée du futur modèle de score, format versionné (`SNAPSHOT_VERSION`). Aucune route, aucune note affichée en V1.
- **Ratios** du dernier exercice (unités d'affichage) + rendement du free cash flow (FCF / capitalisation).
- **Tendances** sur 5 ans (CA, résultat net, BPA, dividende, capitaux propres) : TCAM, dernière croissance, années en hausse et en baisse.
- **Dividendes** : années versées sur les années observées.
- **Valorisation** : méthodes calculables avec les hypothèses par défaut et écart de la synthèse au cours.
- **Complétude** : score, statut des 15 points, points indispensables manquants.
- **Qualité des données** : détachements à vérifier, écarts Sika / saisie, périmètres non précisés, profil qualitatif validé.
- **Normalisation** (`normalizeSnapshots`) : rang centile dans la grille, de 0 (moins bon) à 1 (meilleur), selon le sens de chaque ratio (`RATIO_DIRECTION` : PER, endettement, coût du risque… plus bas = mieux). Les montants (BPA, FCF, bénéfices non distribués) et les ratios sans sens établi (taux de distribution, CAPEX / CA, crédits / dépôts) ne sont pas normalisés.
- Tests : `tests/snapshot.test.ts` (SNTS réel, classement avec égalités et valeurs manquantes, 30 titres).

### Phase 9 — Documentation (½ j, au fil de l'eau) — faite le 04/12/2026
- [x] `README.md` : fonctionnalité « Analyse fondamentale », structure, clés Redis (`market`, `financials`, `dividendEvents`, `qualitative`, `brvm:corporate-actions`, `brvm:audit:<SYMB>`, `brvm:qualitative-pending:<SYMB>`), saisie opérateur, lot dividendes, actions après déploiement, avertissement.
- [x] `.claude/CLAUDE.md` : dossier `lib/brvm/fundamentals/`, routage, routes et rate limits opérateur, règles de données (unités, fusion D11, opérations sur titres, recalcul à la lecture, journal, qualitatif validé, titres sortants), pièges (brut / net Sika, lecture par libellé, seed SNTS).
- [x] Ce plan : statut, détail de chaque phase, écarts avec la version initiale.

---

## 6. Ordre et livraison

```
Phase 0 ─► Phase 1 ─┬─► Phase 2 (Sika) ─────┐
                    ├─► Phase 3 (saisie) ───┼─► Phase 4 (ratios) ─► Phase 5 (page) ─► Phase 7 (simulateur) ─► Phase 8
                    └─► Phase 6 (qualitatif IA) ─────────────────────────┘
```

Découpage en PR :
1. Phases 0 + 1 + 2 : données Sika et ajustements visibles via l'API.
2. Phases 3 + 4 : saisie, journal et ratios.
3. Phase 5 : page `/action/<SYMB>`.
4. Phase 6 : qualitatif.
5. Phases 7 + 8 : valorisation et préparation du score.

Estimation : **≈ 18 jours** de développement, hors temps de saisie (30 titres × 5 exercices + intermédiaires).
Chaque PR : `npm run lint && npm test && npm run build` verts, tests sans réseau.

**Livraison réelle** : les phases 0 à 9 ont été menées sur une seule branche (`claude/phase-0-analyse-fondamentale-186f24`), un commit par phase, livrables en une PR ou à découper selon le tableau ci-dessus.

**Actions opérateur après déploiement** (dans `/admin`, jeton opérateur) :
1. saisir les opérations sur titres : SNTS, fractionnement 10 pour 1 au 26/10/2026 (facteur 10) ; BOAB, attribution gratuite 1 pour 1 de 2024 (facteur 2, date à relever sur l'avis BRVM, §10.4) ;
2. recharger SNTS et BOAB, puis contrôler les « Détachements à vérifier ». Résultat attendu : SNTS n'en a plus aucun ; BOAB garde 2022 et 2023, **laissés signalés volontairement** (§10.4, constat 2 : l'écart avec la page cotation n'est pas expliqué par le seul facteur 2, et aucune action `/admin` ne marque un détachement comme vérifié, car chaque rechargement recalcule ce signalement). L'étape est terminée quand la liste de BOAB ne contient que 2022 et 2023 ; tout autre détachement signalé indique une opération sur titres manquante ou mal datée (étape 1) ;
3. archiver dans `docs/` l'avis BRVM du fractionnement SNTS ;
4. préciser le périmètre des exercices importés de Sika au fil des saisies (`unknown` → consolidés ou sociaux).

---

## 7. Risques

| Risque | Parade |
|---|---|
| Changement du HTML des pages Sika | Lecture par libellé, fixtures, rejet du bloc concerné |
| Lot dividendes trop long (4 pages par titre × 5) | Mesure en phase 2 ; sinon lot réduit à 3 titres |
| Montants ajustés et non ajustés mélangés | Ajustement centralisé à la lecture (D12), contrôle BNPA ≈ RN / titres |
| Saisie manuelle longue | Complétude affichée ; priorité aux champs « indispensables » |
| 7 grilles à maintenir | Socle commun + champs propres déclarés dans une seule table de configuration |
| Valorisation prise pour un conseil | Mention explicite, hypothèses visibles, rien n'est enregistré |
| Taille des fonctions Vercel | Rien dans `data/`, tout en Redis |

---

## 8. Hors périmètre
- Le calcul du score et le modèle mathématique d'opportunité.
- La migration vers brvm.org (abandonnée, D4).

---

## 9. Questions ouvertes

Aucune. Q10 (champs propres, ratios et méthodes de valorisation par grille, §3) a été validée telle que proposée le 03/12/2026 (D19).

Vérifications de la phase 0 : faites (§10). Valeurs du simulateur validées (§10.5, D6) ; Q11 tranchée (D20, base nette). Aucune question ouverte.

---

## 10. Résultats de la phase 0 (03/12/2026)

### 10.1 Fixtures

Captures du 03/12/2026, réduites aux blocs utiles (en-tête de chaque fichier : URL source et ce qui est conservé) :

| Fichier | Contenu |
|---|---|
| `sika-societe-{SNTS,BOAB,SPHC}.html` | Dirigeants, nombre de titres, flottant, valorisation, `#lstActionnaires`, tableau des chiffres clés 2021–2025 (MFCFA) |
| `sika-historiques-{SNTS,BOAB,SPHC}.html` | `#tblhistos`, 20 séances les plus récentes (la page en liste 64, du 04/09 au 02/12/2026, ≈ 3 mois) |
| `sika-events-{SNTS,BOAB,SPHC}.html` | `#tblev` complet (2022–2026) |
| `sika-cotation.html` | + tableaux de séance (volume, ouverture, plus haut/bas), bêta 1 an, valorisation, et tableau des périodes « Plus Haut / Plus bas / Variation » (1 semaine → 5 ans). Le tableau des dividendes (capture du 30/11) est inchangé ; `parseDividendsFromHtml` l'isole toujours (tests verts). |

Les cinq lignes de dividendes de la fiche Société sont présentes pour les trois titres (le constat « 3 pour BOAB et SPHC » ne vaut plus).

### 10.2 « Chiffre d'affaires » Sika = PNB pour les banques — **confirmé**

BOAB 2025 : Sika 51 274 MFCFA, 46 527 en 2024 (+10,20 %) ; la presse financière publie un PNB 2025 de 51,273 Md FCFA contre 46,526 Md (+10,20 %). Écart d'arrondi seulement. Le champ Sika alimente donc `revenue` pour les autres grilles et **PNB** pour la grille Services Financiers. Vérification faite sur les chiffres publiés repris par la presse, pas sur le rapport annuel lui-même (non trouvé en ligne).

### 10.3 Date de détachement — **confirmée : première date de la période**

Calendriers BRVM de paiement des dividendes, exercice 2025 (colonnes « Montant du dividende net par action », « Numéro de l'avis », « Date de publication », « Ex-dividende », « Date de paiement ») :

| Titre | Avis | Ex-dividende | Paiement | Sika Événements |
|---|---|---|---|---|
| SONATEL | 111-2026 BRVMDG | 22/05/2026 | 26/0**4**/2026 (coquille du calendrier du 23/04 ; 26/05 selon la presse) | du 22/05/2026 au 26/05/2026 |
| BOA BENIN | 121-2026 BRVMDG | 22/05/2026 | 26/05/2026 | du 22/05/2026 au 26/05/2026 |

La période Sika va de la **date ex-dividende** à la **date de paiement**. Phase 2 : `DividendEvent.exDate` = première date, `endDate` renommé `paymentDate`.

### 10.4 Opérations sur titres et base des montants

| Titre | Opération | Date d'effet | Facteur | Source |
|---|---|---|---|---|
| SNTS | Fractionnement 10 pour 1 (AGE du 08/10/2026), 100 M → 1 Md de titres, nominal 500 → 50 FCFA | 26/10/2026 (première cotation fractionnée ; dernière ancienne le 23/10) | 10 | Presse (allafrica, Sika, Richbourse) ; **avis BRVM à retrouver et archiver dans `docs/`** |
| BOAB | Attribution gratuite 1 pour 1 par incorporation de réserves, 20 280 524 → 40 561 048 titres | 2024, entre le détachement de mai et la fin d'année ; **date exacte à relever sur l'avis BRVM** | 2 | Presse (Richbourse, Daba Finance) |

Constats sur les montants de dividende (à traiter en phase 1/2) :

1. **Sika mélange brut et net.** Les calendriers BRVM publient des montants **nets** (SNTS 1 740, BOAB 585). Pour SPHC, l'événement d'août 2026 donne **489** (= 12 497 MFCFA / 25 558 005 titres, donc **brut**) quand la fiche Société et la page cotation donnent **430,32** (= 489 × 0,88, net d'IRVM 12 %). Le type `DividendEvent` ne peut pas supposer « brut ».
2. **BOAB : historique Société non cohérent avec les événements.** Événements (non ajustés) : 546 (2022), 627 (2023), 706 (2024), 468 (2025), 585 (2026). Fiche Société (exercices 2021→2025) : 218, 273, 353, 468, 585. Le rapport vaut 2 pour 2024 (attribution gratuite), mais 2,30 et 2,50 pour 2023 et 2022 : la fiche Société n'applique pas un simple facteur 2 aux années anciennes. Une autre opération ou un mélange brut/net est possible ; à vérifier sur les avis 2022–2023 avant de faire confiance aux années anciennes.
3. **SNTS** : facteur 10 cohérent partout (1 740 ↔ 174, 1 655 ↔ 165,50…).

**Question Q11 — tranchée le 03/12/2026 (D20)** : base **nette** pour les dividendes par action, comme la BRVM et la page cotation déjà utilisée par l'application ; taux d'IRVM par pays en constante pour reconstituer le brut si besoin ; tout montant Sika identifié comme brut est converti, ou signalé dans `/admin` s'il est ambigu.

### 10.5 Valeurs de départ du simulateur (D6) — **validées le 03/12/2026**

Hypothèses : taux sans risque ≈ 6,5 % (emprunts d'État UEMOA à 5–7 ans), prime de risque action ≈ 6,5 % ; croissance perpétuelle prudente. Multiples cibles proches des niveaux observés à la BRVM sur 5 ans. Toutes modifiables par le visiteur, rien n'est stocké (D5).

| Grille | Coût des fonds propres | Croissance perpétuelle g | Horizon DCF | PER cible | P/B cible | EV/EBITDA cible | EV/EBIT cible |
|---|---|---|---|---|---|---|---|
| Services Financiers | 13 % | 3 % | — | 9 | 1,5 | — | — |
| Télécommunications | 12 % | 3 % | 5 ans | 11 | — | 5 | — |
| Services Publics | 12 % | 2,5 % | 5 ans | 10 | — | — | — |
| Consommation de Base | 13 % | 3 % | 5 ans | 11 | — | — | 8 |
| Consommation Discrétionnaire | 14 % | 3 % | — | 10 | — | — | 7 |
| Industriels | 14 % | 3 % | — | 10 | — | 5 | 7 |
| Énergie | 13 % | 2 % | — | 10 | — | — | 7 |

Le DCF utilise le coût des fonds propres comme taux d'actualisation en V1 (pas de WACC : la structure de la dette n'est pas saisie partout). Garde-fou de la phase 7 : g < taux d'actualisation, sinon pas de calcul. Avec un seul taux de croissance pour la période explicite et la valeur terminale, l'horizon n'a aucun effet sur la valeur (elle vaut FCF × (1 + g) / (k − g)) : il reste à 5 ans dans les valeurs par défaut et n'est pas proposé au visiteur.
