# Plan d'action — Analyse fondamentale d'une action

> **Source fonctionnelle** : [Analyse_Fondamentale.md](Analyse_Fondamentale.md) (§1 à §10).
> **Rédigé le** : 03/12/2026, à partir du code de `main` au commit `e36ea6c`.
> **Objectif final** (hors périmètre de ce plan) : noter chaque entreprise et calculer un score d'opportunité d'investissement par modèle mathématique. Ce plan prépare les données et les calculs dont ce score aura besoin.
> **Statut** : toutes les décisions du §1 sont validées avec le responsable du projet (03/12/2026). Aucune question ouverte ; restent les vérifications factuelles de la phase 0.

---

## 1. Décisions validées (03/12/2026)

| # | Sujet | Décision |
|---|---|---|
| D1 | Source des états financiers (compte de résultat, bilan, flux) | **Saisie manuelle** dans `/admin` (protégée par `ADMIN_TOKEN`), stockage Redis. |
| D2 | Grilles sectorielles | **Une grille par secteur BRVM** (7 grilles), déduite du secteur de la composition, sans exception titre par titre. Remplace les 3 grilles suggérées par la doc. |
| D3 | Périmètre de la V1 | **Tout**, valorisation comprise (§1 à §8 de la doc). |
| D4 | Migration Sika → brvm.org | **Abandonnée** ; le plan de migration a été supprimé. Sika reste la source de marché. |
| D5 | Hypothèses de valorisation | **Simulateur côté visiteur**, recalcul dans le navigateur, **rien n'est stocké**. |
| D6 | Valeurs de départ du simulateur | **Préremplies par grille** (constantes dans le code, modifiables par le visiteur) ; valeurs à faire valider avant la phase 7. |
| D7 | Verdict de valorisation | **±10 %** : sous-évaluée si valeur estimée > cours + 10 %, surévaluée si < cours − 10 %, sinon correctement valorisée. |
| D8 | Informations qualitatives (§1 identité, §6 stratégie et risques) | **IA sourcée + validation humaine** : Gemini + Google Search propose, un opérateur valide dans `/admin` avant affichage. |
| D9 | Nombre d'actions, flottant, capitalisation, actionnaires | **Fiche Société Sika** (§2.2). |
| D10 | Unité et périmètre comptable | **Millions de FCFA**, comptes **consolidés** quand ils existent, sinon sociaux ; périmètre enregistré par exercice. |
| D11 | Conflit Sika / saisie manuelle sur un même champ | **La saisie manuelle fait foi.** L'import Sika ne l'écrase plus ; l'écart est signalé dans `/admin`. |
| D12 | Split SNTS (et futures opérations sur titres) | **Ajuster l'historique** : table d'opérations sur titres (symbole, date, facteur) appliquée aux montants par action antérieurs ; tout est exprimé sur la base actuelle des titres. |
| D13 | Affichage | **Page dédiée `/action/<SYMB>`**, pleine largeur, adressable par URL. Le tiroir actuel garde un résumé et un lien « Analyse complète ». |
| D14 | Plus haut / plus bas 52 semaines, volume moyen | **Sika** : ligne « 1 an » de la page cotation et page Historiques (§2.2). |
| D15 | Fréquence d'import Sika | **Avec le lot dividendes** : cron 02:00, lot de 5 titres (cycle de 6 jours). |
| D16 | Résultats trimestriels et semestriels | **Dès la V1, saisie manuelle** des principaux agrégats. |
| D17 | Date de détachement du dividende | **Page Événements Sika** (§2.2). |
| D18 | Historique des saisies | **Journal complet** (champ, ancienne et nouvelle valeur, date). Un seul jeton admin : pas d'auteur nominatif. |
| D19 | Champs, ratios et méthodes par grille | **Validés tels que proposés au §3.** |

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
- **Banques** : la ligne s'appelle « Chiffre d'affaires » (51 274 MFCFA pour BOAB en 2025) ; probablement le PNB, **à vérifier** contre un rapport annuel en phase 0.
- **Split SNTS** : la fiche Société est ajustée (dividende 2025 = 174, 1 milliard de titres) ; la page cotation et la page Événements ne le sont pas (1 740). Le split n'apparaît pas dans les événements : il est **saisi** dans la table d'opérations sur titres (D12).
- La page Événements donne une **période** de détachement (« du 22/05/2026 au 26/05/2026 ») : on retient la première date comme date de détachement (à confirmer sur un avis BRVM en phase 0).
- La fiche Société peut afficher moins de 5 dividendes (3 pour BOAB et SPHC).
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

/** Dividend event from the Sika events page (D17), raw amount, not adjusted. */
interface DividendEvent { exDate: string; endDate?: string; amount: number }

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

### Phase 0 — Cadrage et fixtures (½ j)
1. Fixtures réduites dans `tests/fixtures/` : fiche Société, page Historiques et page Événements pour SNTS, BOAB et SPHC ; ajouter le tableau des périodes à `sika-cotation.html`.
2. Vérifier sur un rapport annuel BOAB que « chiffre d'affaires » Sika = PNB.
3. Vérifier sur un avis BRVM que la première date de la période Événements est bien la date de détachement.
4. Relever la date exacte et le facteur du split SNTS (avis BRVM).
5. Faire valider les valeurs de départ du simulateur (D6).

### Phase 1 — Modèle, stockage, lecture (1 j)
1. Types du §4.1.
2. `store.ts` : lecture et écriture des nouveaux champs, sous le verrou par titre existant ; journal borné.
3. `lib/brvm/fundamentals/adjust.ts` : application des opérations sur titres aux montants par action (dividendes existants compris, D12).
4. `GET /api/brvm30/fundamentals/:symbol` (déclarée dans `routes.ts` + fichier `api/` d'une ligne) : profil de marché, périodes, événements, qualitatif validé, montants ajustés.
5. Tests : titre vide (`pending`), titre complet, ajustement SNTS (1 740 → 174), mode mémoire.

### Phase 2 — Import Sika dans le lot dividendes (2 j)
1. Parseurs dans `scrape.ts`, lecture **par libellé** et nombres français : `parseCompanyPage`, `parsePeriodHighLow` (page cotation déjà téléchargée), `parseHistoryPage`, `parseEventsPage`.
2. Contrôles : BNPA ≈ RN / nombre de titres (sur base ajustée), années consécutives, plus bas ≤ cours ≤ plus haut sur 1 an ; rejet du bloc concerné sinon (journalisé), sans bloquer les autres.
3. `syncDividendsBatch` : 3 requêtes séquentielles de plus par titre (Société, Historiques, Événements) ; mesurer la durée du lot de 5 (limite Vercel 60 s).
4. Fusion selon D11.
5. Bouton « Recharger » : recharge aussi ces pages.
6. Tests sur fixtures (banque, télécoms, conso de base).

### Phase 3 — Saisie manuelle dans `/admin` (3 j)
1. Sélecteur de titre, puis formulaire par période (5 exercices + intermédiaires), généré à partir de la grille ; valeurs Sika affichées avec leur source et l'écart éventuel.
2. Champs : période, périmètre, URL du document source, montants en MFCFA.
3. Écran des opérations sur titres (ajout, suppression).
4. Validation serveur : nombres finis, bilan équilibré (tolérance 1 %), période close.
5. `POST /api/brvm30/fundamentals/:symbol` et `POST /api/brvm30/corporate-actions` (`auth: "admin"`, rate limit dédié) ; chaque écriture ajoute une entrée au journal.
6. Consultation du journal par titre.
7. Tests : refus sans jeton, bilan déséquilibré, écriture puis relecture, journal.

### Phase 4 — Ratios et historique (1,5 j)
1. `lib/brvm/fundamentals/ratios.ts`, fonctions pures partagées serveur/front : marges, ROE, ROA, endettement, liquidité, BPA, PER, P/B, FCF, rendement, payout, bénéfices non distribués, croissances et TCAM 5 ans, ratios propres à chaque grille (§3).
2. Un ratio vaut `null` si une donnée manque (jamais 0), avec la liste des champs manquants ; PER non significatif si RN ≤ 0.
3. Indicateur de complétude calqué sur la checklist §10.
4. Tests avec données réelles (SNTS, BOAB) et cas limites.

### Phase 5 — Page `/action/<SYMB>` (3 j)
1. Routage minimal dans `src/main.tsx` (pas de dépendance de routeur sauf si nécessaire) ; réécriture vers `index.html` dans `vercel.json` et Express ; titre symbole inconnu → page « titre introuvable ».
2. Sections : **Bourse** (§2), **Finances** (§3/§5, annuel + intermédiaire), **Ratios** (§4, selon la grille), **Dividendes** (§7, calendrier des détachements), **Profil** (§1/§6, qualitatif validé avec sources), **Valorisation** (§8, phase 7), **Complétude** (§10).
3. Provenance de chaque valeur (Sika, saisie, calcul, ajusté) ; « non renseigné » si absente.
4. Tiroir : résumé (capitalisation, PER, rendement) + lien « Analyse complète ».
5. Hook `useFundamentals.ts` (`AbortController`) ; rien dans `App.tsx`.
6. Accessibilité (tableaux `<caption>`/`scope`, 44 px), mode sombre, mobile.
7. Tests : titre sans données, banque, industrie, symbole inconnu.

### Phase 6 — Qualitatif IA sourcé + validation (2 j)
1. `generateQualitativeProfile()` dans `gemini.ts` : Google Search, JSON structuré, **sources obligatoires** (sinon rien n'est enregistré).
2. Déclenchement depuis `/admin` uniquement, profil de rate limit dédié.
3. Écran de validation : relire, corriger, valider ou rejeter ; journalisé.
4. Rendu sans HTML brut ; pas de nouvelle origine CSP.
5. Tests avec Gemini simulé.

### Phase 7 — Simulateur de valorisation (2 j)
1. `lib/brvm/fundamentals/valuation.ts` : PER cible, P/B cible, DDM (Gordon), DCF (FCF actualisés + valeur terminale), EV/EBIT, EV/EBITDA (EV = capitalisation + dette financière − trésorerie).
2. Méthodes proposées selon la grille (§3) ; hypothèses préremplies par grille (D6), modifiables, rien n'est stocké.
3. Verdict ±10 % (D7) et écart en %.
4. Garde-fous : taux d'actualisation ≤ croissance → message, pas de calcul.
5. Mention : « Simulation à titre indicatif, pas un conseil en investissement ».
6. Tests des formules contre des valeurs calculées à la main.

### Phase 8 — Préparation du score (½ j)
`fundamentalSnapshot(symbol)` : ratios normalisés, tendances, complétude, grille → entrée du futur modèle de score. Aucune note affichée en V1.

### Phase 9 — Documentation (½ j, au fil de l'eau)
`README.md`, `.claude/CLAUDE.md` (champs Redis, règle de fusion, journal, opérations sur titres), ce plan.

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

Restent à vérifier en phase 0 (faits, pas décisions) : « chiffre d'affaires » Sika = PNB pour les banques, date de détachement exacte, date et facteur du split SNTS, valeurs de départ du simulateur (D6).
