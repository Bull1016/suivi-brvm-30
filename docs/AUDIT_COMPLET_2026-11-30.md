# Audit technique complet — Bull Investment Tracker (suivi-brvm-30)

> **Date** : 30/11/2026 · **Périmètre** : branche `main` au commit `b68624d` (71 fichiers suivis, ~6 800 lignes TS/TSX/CSS)
> **Public visé** : développeur·se qui reprend le projet. Ce document sert à la fois d'état des lieux, de guide de prise en main et de feuille de route.
> **Méthode** : lecture intégrale du code backend, des handlers, des données et des composants clés ; exécution de `npm run lint`, `npm test`, `npm run build`, `npm audit`, `npm outdated` ; test du scraper contre la page Sika Finance réelle ; reproduction par script des anomalies de données signalées.

---

## Sommaire

1. [Résumé exécutif](#1-résumé-exécutif)
2. [Ce que fait l'application](#2-ce-que-fait-lapplication)
3. [Architecture](#3-architecture)
4. [Démarrage et configuration](#4-démarrage-et-configuration)
5. [Référence de l'API](#5-référence-de-lapi)
6. [Données et persistance](#6-données-et-persistance)
7. [Logique métier détaillée](#7-logique-métier-détaillée)
8. [Résultats des contrôles automatiques](#8-résultats-des-contrôles-automatiques)
9. [Constats détaillés](#9-constats-détaillés)
10. [Tests : couverture et manques](#10-tests--couverture-et-manques)
11. [Feuille de route recommandée](#11-feuille-de-route-recommandée)
12. [Guide pratique du quotidien](#12-guide-pratique-du-quotidien)
13. [Annexes](#13-annexes)

---

## 1. Résumé exécutif

### Verdict

Le projet est **petit, lisible et globalement bien pensé** : séparation nette entre logique métier (`lib/brvm/`), adaptateurs HTTP (`api/` pour Vercel, `server.ts` pour Express) et interface (`src/`). Les commentaires JSDoc sont présents partout, la surveillance de composition est soigneusement conçue (validation mécanique, jamais d'activation automatique) et ses tests sont de bonne qualité. Le scraper de cotations fonctionne aujourd'hui : **30/30 titres appariés** sur la page Sika Finance réelle.

Les faiblesses tiennent surtout à **l'absence de filet de sécurité** (pas de CI, un type-check cassé est arrivé sur `main`), à **la persistance en un seul document Redis réécrit en entier** (pertes d'écriture possibles), à **des données inventées qui peuvent encore réapparaître**, et à **une composition de l'indice probablement périmée**.

| Domaine | Note | Commentaire |
|---|---|---|
| Lisibilité / organisation | 🟢 Bonne | Modules courts, nommage clair, JSDoc systématique |
| Exactitude des données | 🟠 Moyenne | Données fabriquées résiduelles, `lastUpdated` faux, composition à vérifier |
| Robustesse / concurrence | 🔴 Faible | Écritures concurrentes sur un état unique, verrou non atomique |
| Sécurité | 🟠 Moyenne | Bon socle (validation d'URL, rate limit) mais secret partagé, pas d'en-têtes de sécurité, dépendances vulnérables |
| Tests | 🟠 Moyenne | 35 tests verts, mais scraping, handlers et UI quasi non couverts |
| Outillage / CI | 🔴 Faible | Pas de CI, pas d'ESLint, `npm run lint` échoue |
| Documentation | 🟠 Moyenne | README riche mais dossiers `agents/` contradictoires et obsolètes |

### Les 10 actions prioritaires

| # | Action | Gravité | Effort | Réf. |
|---|---|---|---|---|
| 1 | Corriger l'import manquant qui casse `npm run lint` | 🔴 Bloquant | 5 min | [A-01](#a-01--le-type-check-échoue-sur-main) |
| 2 | Mettre en place une CI (lint + test + build) sur chaque PR | 🔴 Haute | 1 h | [B-05](#b-05--aucune-intégration-continue) |
| 3 | Vérifier si l'avis n°289 (01/10/2026) remplace l'avis 191-2026 | 🔴 Haute | 1 h | [A-03](#a-03--composition-de-lindice-probablement-périmée) |
| 4 | Supprimer les prix et dividendes inventés de `constants.ts` | 🔴 Haute | 2 h | [A-04](#a-04--des-données-inventées-peuvent-encore-être-servies) |
| 5 | Rendre le verrou de synchro atomique et sérialiser les écritures d'état | 🔴 Haute | 1 j | [A-02](#a-02--écritures-concurrentes-sur-un-état-unique) |
| 6 | Séparer le jeton opérateur de `CRON_SECRET`, comparaison à temps constant, rate limit | 🟠 Haute | 2 h | [A-05](#a-05--le-secret-des-crons-sert-aussi-de-mot-de-passe-opérateur) |
| 7 | `npm audit fix` + montée de Vite ≥ 6.4.6 | 🟠 Haute | 1 h | [A-06](#a-06--20-vulnérabilités-connues-dans-les-dépendances) |
| 8 | Ne plus écraser `lastUpdated` à chaque lecture | 🟠 Moyenne | 1 h | [M-01](#m-01--lastupdated-ne-signifie-rien) |
| 9 | Aligner `server.ts` et `api/` (même routes, même gestion d'erreurs) | 🟠 Moyenne | 0,5 j | [M-02](#m-02--deux-implémentations-http-divergentes) |
| 10 | Remettre les dossiers `agents/` à jour ou les archiver | 🟡 Basse | 1 h | [B-01](#b-01--documentation-interne-contradictoire) |

---

## 2. Ce que fait l'application

Application web de suivi des **30 valeurs de l'indice BRVM 30** (Bourse Régionale des Valeurs Mobilières, zone UEMOA).

| Onglet / fonction | Description | Source des données |
|---|---|---|
| **Tableau des cotations** | Prix, plus haut/bas, variation, secteur, pays, dividende ; tri et filtres (texte, secteur, pays, prix, éligibilité dividende) ; vue cartes sur mobile | Scraping `sikafinance.com/marches/aaz` |
| **Analyse des dividendes** | Régularité sur 5 ans glissants (N-1 à N-5), statut `a_jour` / `en_attente` / `interrompu` / `aucun`, série (« streak ») | Scraping des pages `cotation_<SYMB>.<pays>` de Sika |
| **Secteurs** | 7 secteurs officiels BRVM | Scraping `brvm.org/fr/cours-actions/194..200` |
| **Tiroir de détail** | Fiche titre + description d'entreprise générée par IA + resynchro des dividendes | Gemini + cache Redis |
| **Bulletins Officiels de la Cote (BOC)** | Liste des 30 derniers BOC, analyse IA en Markdown avec sources | Scraping `brvm.org` + Gemini (Google Search + URL context) |
| **Veille de composition** | Détecte un nouvel avis de composition, l'extrait par IA, l'affiche en bannière ; activation manuelle par un opérateur | `BRVM_30_AVIS_URL` + Gemini |

Déploiement cible : **Vercel** (fonctions serverless + 2 crons quotidiens) avec **Upstash Redis**. En local : **Express + Vite** en mode middleware.

---

## 3. Architecture

### 3.1 Arborescence commentée

```
├── api/                         # Handlers Vercel (1 fichier = 1 route). Fins : parsing requête → appel service
│   ├── brvm/bulletins.ts                         GET  liste des BOC
│   ├── brvm/analyze-bulletin/[date].ts           GET  analyse IA d'un BOC
│   └── brvm30/
│       ├── stocks.ts                             GET  état courant
│       ├── sync.ts                               GET (cron) / POST (bouton) synchro cotations
│       ├── sync-dividends/[symbol].ts            POST synchro dividendes d'un titre
│       ├── sync-dividends-cron.ts                GET/POST (cron) lot de 2 titres
│       ├── company-description/[symbol]/[country].ts  GET description IA
│       └── confirm-composition.ts                POST activation d'une composition candidate
├── lib/brvm/                    # Toute la logique métier, partagée par api/ et server.ts
│   ├── service.ts               # Cas d'usage (orchestration) — point d'entrée principal
│   ├── store.ts                 # Persistance Redis / mémoire, seed, réconciliation
│   ├── scrape.ts                # Scraping Sika Finance + BRVM (cheerio)
│   ├── bulletins.ts             # Scraping et validation des BOC
│   ├── composition-watch.ts     # Veille et confirmation de composition
│   ├── process.ts               # Calcul des statuts dividendes, normalisation pays
│   ├── gemini.ts                # Appels IA (descriptions, BOC, extraction d'avis)
│   ├── http.ts                  # Rate limiting, auth cron, helpers requête
│   ├── constants.ts             # Secteurs, alias, ⚠ seed de 30 titres (557 lignes)
│   └── types.ts                 # Types serveur (dupliqués dans src/types.ts)
├── src/                         # SPA React 19 + Tailwind v4
│   ├── App.tsx                  # ⚠ 666 lignes : tout l'état et tous les appels réseau
│   ├── components/              # Header, StocksTable, StockFilters, StockDetailDrawer, Bulletins/…
│   ├── constants/brvmData.ts    # Couleurs/liens secteurs, pays
│   └── utils/formatters.ts
├── data/
│   ├── brvm30-composition.json  # Source de vérité de la composition (avis 191-2026)
│   ├── stocks_cache.json        # Seed d'état (20 titres « scraped », 10 « pending »)
│   └── company_descriptions.json# 8 descriptions pré-générées (2 hors indice)
├── tests/                       # Vitest (4 fichiers, 35 tests)
├── scripts/                     # Scripts de diagnostic ad hoc (non branchés)
├── agents/                      # Rapports produits par des assistants IA (Claude, Jules, Cline)
├── docs/avis-191-2026.pdf       # Avis officiel archivé
├── brvm30.pdf                   # ⚠ PDF de 457 Ko à la racine, rôle non documenté
├── server.ts                    # Serveur Express (dev + prod hors Vercel)
├── vercel.json                  # Crons + includeFiles data/**
└── metadata.json                # Résidu du gabarit Google AI Studio
```

### 3.2 Flux principaux

```
                 ┌──────────────── Navigateur (React) ────────────────┐
                 │ App.tsx : fetch /api/... ; polling 3 s si isSyncing │
                 └───────────────┬────────────────────────────────────┘
                                 │ HTTP
        ┌────────────────────────┴─────────────────────────┐
        │  api/*.ts (Vercel)      ou      server.ts (Express)│   ← adaptateurs
        └────────────────────────┬─────────────────────────┘
                                 ▼
                       lib/brvm/service.ts                      ← cas d'usage
          ┌──────────────┬───────┴──────┬─────────────────┐
          ▼              ▼              ▼                 ▼
      scrape.ts     bulletins.ts    gemini.ts     composition-watch.ts
     (Sika, BRVM)    (brvm.org)    (Google AI)         │
          └──────────────┴──────┬───────┴─────────────────┘
                                ▼
                           store.ts  ── Upstash Redis (clé unique brvm:state)
                                    └─ sinon mémoire du process + seed data/*.json
```

**Synchro des cotations** (`POST /api/brvm30/sync` ou cron 01:00 UTC) :
1. refus si verrou `brvm:syncing` posé ou dernière synchro < 2 min ;
2. pose du verrou (TTL 90 s) ;
3. scraping Sika (`/marches/aaz`) + scraping des 7 pages secteurs BRVM (repli sur la carte en cache) ;
4. fusion par symbole ; **abandon si < 90 % (27/30) des titres sont appariés** ;
5. sauvegarde de l'état complet ;
6. veille de composition (n'échoue jamais la synchro) ;
7. levée du verrou.

### 3.3 Stack et versions installées

| Couche | Technologie | Version installée | Dernière |
|---|---|---|---|
| UI | React / React DOM | 19.2.7 | 19.3.1 |
| Build | Vite | 6.4.3 ⚠ vulnérable | 8.4.0 |
| CSS | Tailwind CSS v4 (`@tailwindcss/vite`) | 4.3.2 | 4.3.5 |
| Animations | `motion` | 12.42.2 | 14.14.0 |
| Markdown | `react-markdown` + `remark-gfm` | 10.x / 4.x | — |
| Serveur local | Express | 4.22.2 | 5.3.0 |
| IA | `@google/genai` | 2.11.0 | 3.6.1 |
| Cache | `@upstash/redis` / `@upstash/ratelimit` | 1.38.4 / 2.1.0 | 1.41.1 / 2.2.3 |
| Scraping | `cheerio` | 1.2.x | — |
| Tests | Vitest + Testing Library + jsdom | 5.0.1 | 5.1.2 |
| Langage | TypeScript | 5.8.3 | 7.0.2 |
| Runtime | Node | ≥ 20.18.1 (testé en 22.21.1) | — |

---

## 4. Démarrage et configuration

### 4.1 Lancer le projet

```bash
npm ci
cp .env.example .env   # puis renseigner GEMINI_API_KEY au minimum
npm run dev            # http://127.0.0.1:3000
```

Sans Redis, tout fonctionne en mémoire (l'état repart du seed à chaque redémarrage, **pas de verrou de synchro**). Sans `GEMINI_API_KEY`, les descriptions retombent sur un texte générique et l'analyse des BOC renvoie une erreur 500.

### 4.2 Variables d'environnement

| Variable | Obligatoire | Défaut | Rôle | Remarque d'audit |
|---|---|---|---|---|
| `GEMINI_API_KEY` | Pour l'IA | — | Clé Google AI Studio | |
| `GEMINI_MODEL` | Non | `gemini-3.6-flash` | Modèle utilisé partout | Un plan de migration vers un autre modèle existe dans `agents/Claude/PLAN_MIGRATION_LING.md` |
| `PORT` / `HOST` | Non | `3000` / `127.0.0.1` | Écoute Express | |
| `TRUST_PROXY` + `REVERSE_PROXY` | Non | `0` / `false` | Confiance `X-Forwarded-For` (les deux requis) | Bonne conception « fail closed » |
| `BRVM_30_URL` | Non | `""` | Lien du bouton « Composition PDF » | |
| `BRVM_30_AVIS_URL` | Non | `""` | Avis surveillé par la veille | ⚠ voir A-03 |
| `COMPOSITION_RETRY_DELAY_SECONDS` | Non | `3600` | Délai entre deux analyses du même avis | |
| `UPSTASH_REDIS_REST_URL/TOKEN` ou `KV_REST_API_URL/TOKEN` | En prod | — | Persistance + rate limit | Sans eux en serverless : état perdu à chaque instance |
| `CRON_SECRET` | En prod | — | Protège les crons **et** la confirmation de composition | ⚠ voir A-05 |

> ⚠ Le bloc `.env` du README ne correspond pas à `.env.example` (URLs différentes pour `BRVM_30_URL` et `BRVM_30_AVIS_URL`). **`.env.example` fait foi** ; corriger le README.

### 4.3 Commandes

| Commande | Effet | État au 30/11/2026 |
|---|---|---|
| `npm run dev` | Express + Vite HMR | ✅ |
| `npm run lint` | `tsc --noEmit` (pas d'ESLint) | ❌ **1 erreur** |
| `npm test` | Vitest | ✅ 35/35 |
| `npm run build` | Build Vite → `dist/` | ✅ 7,5 s |
| `npm start` | Express en production (sert `dist/`) | non testé |

---

## 5. Référence de l'API

> **Mis à jour au Sprint 2 (M-02, M-03)** : toutes les routes sont déclarées une seule fois dans `lib/brvm/routes.ts` ; `server.ts` et les fichiers `api/` en sont générés (`lib/brvm/adapters.ts`). Express et Vercel exposent donc les mêmes routes, avec la même auth, les mêmes clés de rate limit, le même 405 et le même format d'erreur.

| Route | Méthode | Auth | Rate limit | Cache HTTP |
|---|---|---|---|---|
| `/api/brvm30/stocks` | GET | — | — | `s-maxage=60, swr=30` |
| `/api/brvm30/sync` | POST | — | `sync:<ip>` + cooldown global 2 min | — |
| `/api/brvm30/sync` | GET | `Bearer CRON_SECRET` | — | — (cron 01:00) |
| `/api/brvm30/sync-dividends/:symbol` | POST | — | `divs:<ip>` | — |
| `/api/brvm30/sync-dividends-cron` | GET/POST | `Bearer CRON_SECRET` | — | — (cron 02:00) |
| `/api/brvm30/company-description/:symbol/:country` | GET | — | `desc:<ip>` (sur cache manquant) | — |
| `/api/brvm30/confirm-composition` | POST `{id}` | `Bearer ADMIN_TOKEN` | `confirm:<ip>` (5 / 15 min) | — |
| `/api/brvm/bulletins` | GET | — | — | `s-maxage=300, swr=60` |
| `/api/brvm/analyze-bulletin/:date?url=` | GET | — | `boc:<ip>` (sur cache manquant) | — |

Toute autre méthode sur ces chemins renvoie 405 avec l'en-tête `Allow`. Les erreurs ne sont jamais mises en cache (`Cache-Control: no-store`).

Format de réponse : toujours `{ success: boolean, message?: string, ... }`. Les services renvoient `{ status, body }` et les adaptateurs se contentent de les relayer — **c'est le bon patron, à conserver**. Une erreur inattendue renvoie un message générique et un `errorId`, l'erreur complète n'étant que journalisée (M-03).

---

## 6. Données et persistance

### 6.1 Clés Redis

| Clé | Type | Contenu | TTL |
|---|---|---|---|
| `brvm:state` | JSON | `BrvmState` complet : 30 titres + `lastSync` + métadonnées de composition | aucun |
| `brvm:syncing` | string `"1"` | Verrou de synchro | 90 s |
| `brvm:sectors` | JSON | Carte symbole → secteur (scrapée) | aucun |
| `brvm:description:<SYMB.pays>` | string | Description d'entreprise (IA ou seed) | **30 j** (Sprint 2) |
| `brvm:descriptions` | hash | Ancien format, sans expiration : à supprimer avec `npm run cache:purge -- --legacy` | aucun |
| `brvm:div-cursor` | number | Position du lot de dividendes | aucun |
| `brvm:bulletin:<AAAAMMJJ>` | JSON | Analyse IA + sources | **30 j** (Sprint 2) ; les analyses écrites avant le Sprint 2 n'ont pas d'expiration : à supprimer avec `npm run cache:purge -- --bulletins` |
| `brvm:bulletins` | JSON | Liste des 30 derniers BOC + date de scraping, partagée entre instances | **1 h** (Sprint 2) |
| `ratelimit:<profil>:*` | — | Fenêtres glissantes, un limiteur par profil (`sync`, `divs`, `desc`, `boc` : 10/min ; `confirm` : 5/15 min), sans analytics | gérées par la lib |

### 6.2 Modèle `BrvmState` (`lib/brvm/types.ts`)

- `stocks: StockData[]` — `source` vaut `scraped` (cours réel), `fallback` (valeur du seed) ou `pending` (titre entrant, pas encore de donnée).
- `compositionVersion` — numéro d'avis actif (ex. `191-2026`).
- `lastAnalyzedAvisUrl`, `lastCompositionCheckUrl/At`, `lastUnchangedAvisUrl`, `pendingComposition` — machine à états de la veille (voir §7.3).

### 6.3 ⚠ Quatre sources de vérité pour la composition

| Fichier | Contenu | Utilisé par |
|---|---|---|
| `data/brvm30-composition.json` | symbole, nom, pays, secteur | `DEFAULT_SYMBOL_SECTOR_MAP` (serveur) et `DEFAULT_SYMBOL_SECTOR_FALLBACK` (front) |
| `lib/brvm/constants.ts` → `DEFAULT_BRVM_30_STOCKS` | les mêmes 30 titres **avec prix et dividendes en dur** | `reconcileState`, seed de secours |
| `data/stocks_cache.json` | état de départ (20 `scraped`, 10 `pending` à `null`) | `loadSeedState` |
| Constante `REPOSITORY_COMPOSITION_VERSION = "191-2026"` + texte en dur dans `BentoMetrics.tsx` | version | réconciliation, UI |

Ces fichiers sont cohérents **aujourd'hui** (vérifié : mêmes 30 symboles), mais toute mise à jour de composition impose de modifier 4 endroits à la main. Recommandation : dériver le seed de `brvm30-composition.json` uniquement et supprimer les prix en dur (voir A-04).

---

## 7. Logique métier détaillée

### 7.1 Statut des dividendes (`lib/brvm/process.ts`)

Fenêtre : `lastYear = annéeCourante − 1`, de `lastYear` à `lastYear − 4`.

| Cas | Statut | `streak` |
|---|---|---|
| Dividende payé en N-1 | `a_jour` | années consécutives depuis N-1 |
| N-1 non payé, mais série jusqu'à N-2, **avant le 1er juillet N** | `en_attente` | série jusqu'à N-2 |
| Idem **après le 1er juillet N** | `interrompu` | 0 |
| Au moins un paiement dans l'historique, sinon | `interrompu` | 0 |
| Aucun paiement | `aucun` | 0 |

« Payeur régulier » = `streak ≥ 3`. Le calcul dépend de `new Date()` : les résultats changent au 1er janvier et au 1er juillet (les tests utilisent `vi.setSystemTime`, à conserver).

### 7.2 Scraping (`lib/brvm/scrape.ts`)

- **Cotations** : lignes `<tr>` contenant un lien `cotation_<SYMB>.<pays>` ; colonnes lues par index fixe (`td[2]` haut, `td[3]` bas, `td[6]` cours, `td[7]` variation). **Vérifié le 30/11/2026 : 49 titres extraits, 30/30 appariés.** Les anciens alias (`CBIB`, `ONTB`, `SDVC`) ne sont plus utilisés par Sika.
- **Dividendes** : premier tableau contenant « Année » et « Montant », lignes à 3 cellules.
- **Secteurs** : tableaux contenant « Symbole » et « Nom » sur les 7 pages BRVM.
- Toute modification de mise en page de Sika ou de la BRVM casse silencieusement ces sélecteurs → il faut des fixtures HTML (voir §10).

### 7.3 Veille de composition (`lib/brvm/composition-watch.ts`)

Bien conçue. Ordre des garde-fous à chaque synchro :
1. `BRVM_30_AVIS_URL` vide → rien ;
2. URL déjà confirmée (`lastAnalyzedAvisUrl`) ou déjà jugée identique (`lastUnchangedAvisUrl`) → rien ;
3. candidate déjà en attente pour cette URL → réutilisée sans appel IA ;
4. tentative récente (< `COMPOSITION_RETRY_DELAY_SECONDS`) → rien ;
5. horodatage de la tentative **avant** le téléchargement (évite les boucles en cas de crash) ;
6. téléchargement + vérification `%PDF-` → extraction Gemini (`urlContext`) → `validateCompositionPayload` (30 titres, symboles uniques, pays et secteurs connus) ;
7. si l'avis extrait = version active → `lastUnchangedAvisUrl` ; sinon → `pendingComposition`.

La confirmation (`POST /confirm-composition`) reconstruit la liste : titres conservés gardent leurs cours, entrants en `pending`, `compositionVersion` mis à jour. **L'archivage du PDF et la mise à jour de `data/brvm30-composition.json` restent manuels aujourd'hui.** Cible : les automatiser à partir de `BRVM_30_AVIS_URL` pour garder les données à jour ; en cas d'échec de récupération ou d'extraction, la liste de composition active reste inchangée.

### 7.4 Analyse des bulletins

`analyzeBulletin` : cache Redis → validation de l'URL (`https://www.brvm.org` + date dans l'URL) → vérification que l'URL figure dans la liste scrapée → rate limit → Gemini (Google Search + URL context) → cache permanent. La double validation empêche d'utiliser l'endpoint comme proxy IA arbitraire : **bon point**.

### 7.5 Descriptions d'entreprise

Cache Redis/mémoire (seed : `data/company_descriptions.json`) → rate limit → Gemini **sans grounding** → mise en cache permanente. En cas d'échec, texte générique renvoyé avec `success: true` et `source: "fallback"` (non mis en cache).

---

## 8. Résultats des contrôles automatiques

### 8.1 Type-check

```
src/App.tsx(37,62): error TS2304: Cannot find name 'PendingComposition'.
```

### 8.2 Tests

```
Test Files  4 passed (4)
     Tests  35 passed (35)
  Duration  4.05s
```

### 8.3 Build

| Fichier | Taille | gzip |
|---|---|---|
| `index-*.js` | 410 Ko | 125 Ko |
| `BulletinAnalysisView-*.js` (chargé à la demande) | 166 Ko | 50 Ko |
| `index-*.css` | 42 Ko | 8,2 Ko |

Le découpage de la vue Markdown est en place. Le bundle principal reste correct mais `motion` (utilisé seulement dans 2 composants) et `country-flag-icons` pourraient être allégés.

### 8.4 `npm audit`

**20 vulnérabilités : 1 critique, 10 hautes, 9 modérées.** Principales : `vite ≤ 6.4.3` (lecture de fichiers hors `server.fs.allow`, exécution cross-origin via middleware — pertinent car `server.ts` utilise justement Vite en middleware), `launch-editor`, `source-map-js`, `qs` (via Express : contournement de limite de tableau, DoS). Toutes ont un correctif via `npm audit fix` sans changement majeur.

---

## 9. Constats détaillés

Légende : 🔴 haute · 🟠 moyenne · 🟡 basse. Chaque constat indique **où**, **pourquoi c'est un problème**, **comment corriger**.

### 9.1 Priorité haute

#### A-01 · Le type-check échoue sur `main`
- **Où** : [src/App.tsx:4](../src/App.tsx#L4) et [src/App.tsx:37](../src/App.tsx#L37)
- **Problème** : `PendingComposition` est utilisé mais pas importé. Vite compile quand même (il retire les types sans les vérifier), d'où un build vert trompeur.
- **Correctif** : `import { StockData, BRVMResponse, PendingComposition } from "./types";` puis rendre `npm run lint` bloquant en CI.

#### A-02 · Écritures concurrentes sur un état unique
- **Où** : [lib/brvm/service.ts:57-83](../lib/brvm/service.ts#L57) (verrou), [service.ts:147](../lib/brvm/service.ts#L147) et [service.ts:200](../lib/brvm/service.ts#L200) (dividendes), [lib/brvm/store.ts:259](../lib/brvm/store.ts#L259) (`updateCompositionControl`), [store.ts:280](../lib/brvm/store.ts#L280) (`isSyncing`)
- **Problème** :
  1. Le verrou se fait en deux temps (`isSyncing()` puis `setSyncing(true)`) : deux requêtes simultanées passent toutes les deux.
  2. Sans Redis, `isSyncing()` renvoie toujours `false` : aucun verrou en local.
  3. Chaque écriture lit **tout** `brvm:state`, modifie un titre, puis réécrit **tout** l'état. Deux utilisateurs qui resynchronisent les dividendes de deux titres différents en même temps, ou le cron de dividendes (02:00) qui chevauche une synchro manuelle → **la dernière écriture efface l'autre**.
  4. `syncDividendsBatch` ne prend aucun verrou.
- **Correctif** :
  - verrou atomique : `redis.set(KEY_SYNCING, token, { nx: true, ex: 90 })` et libération seulement si le jeton correspond ;
  - un verrou mémoire équivalent quand Redis est absent ;
  - à moyen terme, découper l'état : une clé (ou un champ de hash) par titre `brvm:stock:<SYMB>` + une clé `brvm:meta`, ce qui rend les écritures de dividendes indépendantes ;
  - à défaut, faire passer toutes les écritures par le même verrou.

#### A-03 · Composition de l'indice probablement périmée
- **Où** : [.env.example](../.env.example) (`BRVM_30_URL` et `BRVM_30_AVIS_URL` pointent vers `20261001_-_avis_ndeg289_brvmdg_-_composition_de_lindice_brvm_30.pdf`), `data/brvm30-composition.json` (avis `191-2026`), texte en dur dans [src/components/BentoMetrics.tsx:25](../src/components/BentoMetrics.tsx#L25)
- **Problème** : l'exemple de configuration référence un avis n°289 du 01/10/2026, alors que l'application sert toujours la composition de l'avis 191-2026 (01/07/2026). La BRVM révise l'indice trimestriellement. Si la veille n'est pas configurée en prod, ou si la candidate n'a jamais été confirmée, l'application affiche une composition « officielle » qui ne l'est plus. Le libellé « Avis 191-2026 » est figé dans l'UI et ne suivra pas une confirmation.
- **Correctif** : consulter l'avis n°289 ; si la composition a changé, suivre la procédure §12.2 ; afficher `compositionVersion` (déjà renvoyé par `/stocks`) au lieu du texte en dur.

#### A-04 · Des données inventées peuvent encore être servies
- **Où** : [lib/brvm/constants.ts:395](../lib/brvm/constants.ts#L395) et suivantes (10 titres entrants avec prix et dividendes), [lib/brvm/store.ts:169](../lib/brvm/store.ts#L169)
- **Problème** : le correctif R-01 a passé les 10 entrants en `pending` dans `stocks_cache.json`, mais `DEFAULT_BRVM_30_STOCKS` contient toujours des prix et des historiques de dividendes inventés. **Reproduit par script** :
  - une réconciliation d'un état `pending` (ex. ancienne version en Redis) donne `BICB` → `dividends: [2025: 254,6 payé, 2024: 254,5 payé]`, `streak 2` alors qu'aucune donnée réelle n'existe (la ligne `existing.dividends?.length ? existing.dividends : seed.dividends` comble le vide avec le seed) ;
  - si `stocks_cache.json` est absent (ex. `includeFiles` mal configuré), `BICB` est servi à `8 555 FCFA` avec `source: "fallback"`.
- **Correctif** : réduire `DEFAULT_BRVM_30_STOCKS` à la composition (prix `null`, `dividends: []`, `source: "pending"`) ou le supprimer au profit de `brvm30-composition.json` ; dans `reconcileState`, ne jamais reprendre les dividendes du seed pour un titre `pending`. Ajouter un test qui vérifie qu'aucun titre `pending` n'a de prix ni de dividende.
- **Effet sur les mises à jour de composition** : tant que le seed reste séparé du JSON, chaque nouvelle composition doit être reportée à la main dans `DEFAULT_BRVM_30_STOCKS` et `data/stocks_cache.json` (procédure §12.2, étape 4). Un oubli ramène l'ancienne liste au réensemencement, et `reconcileState` ignore alors les nouveaux symboles.

#### A-05 · Le secret des crons sert aussi de mot de passe opérateur
- **Où** : [src/components/CompositionUpdateBanner.tsx](../src/components/CompositionUpdateBanner.tsx), [lib/brvm/http.ts:59](../lib/brvm/http.ts#L59), [api/brvm30/confirm-composition.ts](../api/brvm30/confirm-composition.ts)
- **Problème** :
  1. La bannière publique propose un champ où saisir `CRON_SECRET`. Ce secret, prévu pour Vercel Cron, circule donc par des navigateurs, des gestionnaires de mots de passe, etc. ;
  2. comparaison `===` (pas à temps constant) ;
  3. **aucun rate limit** sur `/confirm-composition` : rien n'empêche un essai massif de jetons ;
  4. le formulaire est affiché à tous les visiteurs dès qu'une candidate existe.
- **Correctif** : variable dédiée `ADMIN_TOKEN` (ou authentification réelle), `crypto.timingSafeEqual`, `checkRateLimit("confirm:<ip>", 5, 15 min)`, et n'afficher le formulaire qu'avec un paramètre d'URL ou une page `/admin`.

#### A-06 · 20 vulnérabilités connues dans les dépendances
- **Où** : `package-lock.json`
- **Correctif** : `npm audit fix`, vérifier `npm run build && npm test`, puis planifier Vite 7/8 et Express 5. Ajouter `npm audit --audit-level=high` en CI (non bloquant au début).

### 9.2 Priorité moyenne

#### M-01 · `lastUpdated` ne signifie rien
- **Où** : [lib/brvm/process.ts:89](../lib/brvm/process.ts#L89)
- **Problème** : `processStockDividends` fixe `lastUpdated = maintenant` à chaque appel, or il est appelé à chaque chargement du seed, à chaque réconciliation et pour chaque titre **non** apparié lors d'une synchro. Constaté : un titre du seed jamais synchronisé affiche l'heure courante.
- **Correctif** : ne mettre à jour `lastUpdated` que lorsqu'une donnée scrapée est effectivement appliquée (passer la date en paramètre, conserver `stock.lastUpdated` sinon).

#### M-02 · Deux implémentations HTTP divergentes
- **Où** : [server.ts](../server.ts) vs `api/**`
- **Problèmes** :
  - Express n'expose ni `GET /api/brvm30/sync` (cron) ni `/sync-dividends-cron` : impossible de tester les crons en local ;
  - clé de rate limit `sync:<ip>` côté Express, `<ip>` nu côté Vercel ([api/brvm30/sync.ts:16](../api/brvm30/sync.ts#L16)) ;
  - [api/brvm30/sync.ts:23](../api/brvm30/sync.ts#L23) n'a pas de `try/catch` : une erreur Redis dans `isSyncing()`/`getState()` produit une 500 non formatée ;
  - `/api/brvm30/stocks` Vercel accepte toutes les méthodes ;
  - la résolution de l'IP est copiée-collée dans 4 handlers.
- **Correctif** : une table de routes unique (`lib/brvm/routes.ts` : méthode, chemin, auth, clé de rate limit, fonction de service) consommée par `server.ts` et par un adaptateur générique pour `api/`. Un helper `getCallerIp(req)` partagé.

#### M-03 · Messages d'erreur internes renvoyés au client
- **Où** : `server.ts:107` et `:124`, [api/brvm/bulletins.ts](../api/brvm/bulletins.ts), [api/brvm/analyze-bulletin/[date].ts](../api/brvm/analyze-bulletin/[date].ts), et `syncQuotations` (`La synchronisation a échoué: ${message}`)
- **Problème** : les messages bruts de Gemini, de `fetch` ou de Redis peuvent exposer des détails d'infrastructure.
- **Correctif** : journaliser l'erreur complète, renvoyer un message générique + un identifiant de corrélation.

#### M-04 · Rate limiting partiellement inopérant
- **Où** : [lib/brvm/http.ts:31](../lib/brvm/http.ts#L31)
- **Problème** : avec Upstash, la limite est figée à 10/min ; les paramètres `maxRequests`/`windowMs` de `checkRateLimit` sont ignorés. Sans Upstash en serverless, le repli mémoire est propre à chaque instance (donc quasi inutile). `analytics: true` écrit des clés supplémentaires dans Redis.
- **Correctif** : créer un `Ratelimit` par profil (clé → config), désactiver `analytics` si non exploité, exiger Redis en production (log d'avertissement au démarrage sinon).

#### M-05 · Caches d'IA permanents et non invalidables
- **Où** : `saveBulletinAnalysis`, `saveDescription` dans [lib/brvm/store.ts](../lib/brvm/store.ts)
- **Problème** : une analyse de BOC ou une description erronée (hallucination, PDF illisible ce jour-là) reste servie indéfiniment ; aucune route ni script pour la purger. Le cache de la liste des BOC est en mémoire seulement : en serverless chaque instance froide rescrape `brvm.org`, y compris pendant la validation d'une analyse.
- **Correctif** : TTL (ex. 30 j pour les descriptions), script `scripts/purge-cache.ts`, stockage de la liste des BOC dans Redis avec TTL 1 h.

#### M-06 · Descriptions d'entreprise susceptibles d'être inventées
- **Où** : [lib/brvm/gemini.ts:29](../lib/brvm/gemini.ts#L29)
- **Problème** : le prompt demande une description « realistic » de l'histoire et de la position de marché sans aucune source (pas de grounding). Le modèle peut inventer des dates ou des chiffres, ensuite affichés comme une fiche d'entreprise et mis en cache pour toujours. Le texte de repli renvoie `success: true`. Deux des 8 descriptions du seed (`SDCC.ci`, `BICC.ci`) concernent des titres hors indice.
- **Correctif** : activer `googleSearch` et afficher les sources (comme pour les BOC) ou n'utiliser que le texte de présentation Sika ; mention « Généré par IA » visible ; nettoyer le seed.

#### M-07 · Téléchargement de l'avis : délai et usage
- **Où** : [lib/brvm/composition-watch.ts:105](../lib/brvm/composition-watch.ts#L105)
- **Problème** : le `clearTimeout` intervient avant la lecture du corps : un serveur lent peut bloquer `arrayBuffer()` au-delà des 15 s (le même problème est corrigé dans `scrape.ts`, qui documente pourquoi). Le PDF téléchargé est ensuite jeté : c'est Gemini qui refetch l'URL, donc le document vérifié n'est pas forcément celui analysé.
- **Correctif** : déplacer le `clearTimeout` dans un `finally` après lecture ; envoyer directement les octets à Gemini (`inlineData` avec `mimeType: "application/pdf"`) plutôt que l'URL.

#### M-08 · `App.tsx` concentre toute l'application
- **Où** : [src/App.tsx](../src/App.tsx) (666 lignes, ~35 `useState`, 6 `useRef` de gestion de courses)
- **Problème** : chaque fonctionnalité ajoute des états et des refs anti-course dans le même composant ; les `useEffect` ont des dépendances incomplètes (`fetchCompanyDescription`, `fetchBulletins` non listées) ; `any` dans `catch (e: any)` et `sources: any[]`.
- **Correctif** : extraire des hooks `useStocks`, `useCompanyDescription`, `useBulletins`, `useStockFilters` ; ou adopter TanStack Query, qui gère nativement annulation, cache, déduplication et polling (supprime la plupart des refs).

#### M-09 · Polling qui contourne le cache CDN
- **Où** : [src/App.tsx:118](../src/App.tsx#L118) et `fetchStocks` (`?t=${Date.now()}`)
- **Problème** : pendant une synchro, chaque onglet ouvert appelle la fonction toutes les 3 s en contournant le `s-maxage`, soit une lecture Redis complète à chaque fois. Si une synchro plante sans libérer le verrou, le polling dure 90 s.
- **Correctif** : polling à 5 s avec arrêt après N essais, en-tête `Cache-Control: no-store` côté requête plutôt qu'un paramètre unique, ou endpoint léger `/api/brvm30/sync-status`.

#### M-10 · Pas d'en-têtes de sécurité
- **Où** : `server.ts`, `vercel.json`
- **Problème** : ni CSP, ni `X-Content-Type-Options`, ni `Referrer-Policy`, ni `frame-ancestors`. Le contenu Markdown généré par IA est rendu (sans HTML brut, ce qui limite le risque), et des liens externes issus de l'IA sont affichés.
- **Correctif** : bloc `headers` dans `vercel.json` + `helmet` dans Express ; CSP autorisant `fonts.googleapis.com`, `fonts.gstatic.com` et les scripts Vercel Analytics.

#### M-11 · Types et prix nullables non modélisés
- **Où** : [lib/brvm/types.ts](../lib/brvm/types.ts) et [src/types.ts](../src/types.ts)
- **Problème** : les deux fichiers sont des copies manuelles. `currentPrice: number` alors que les titres `pending` ont `null` (constaté) : le tri et les filtres de prix s'appuient sur des gardes implicites.
- **Correctif** : un seul fichier de types partagé (`lib/brvm/types.ts` importé par le front via l'alias `@/`), `currentPrice: number | null`.

#### M-12 · Cadence de synchro des dividendes
- **Où** : [api/brvm30/sync-dividends-cron.ts](../api/brvm30/sync-dividends-cron.ts) (lot de 2/jour)
- **Problème** : un cycle complet prend 15 jours ; les 10 titres `pending` peuvent rester sans historique de dividendes deux semaines après leur entrée.
- **Correctif** : lot de 5–6 titres (le scraping prend ~1 s/titre, sous la limite de 60 s) ou priorité aux titres `pending`/sans dividendes.

### 9.3 Priorité basse

#### B-01 · Documentation interne contradictoire
`agents/Claude/BACKLOG.md` liste BUG-01 à BUG-06 comme non faits (`[ ]`) alors que plusieurs sont corrigés (BUG-01 : Sika publie désormais `CBIBF`/`ONTBF`/`SDSC`, vérifié ; BUG-03 : imports `.js` ; TECH-01 : cheerio). Trois assistants (Claude, Jules, Cline) ont produit des rapports qui se recoupent. → Archiver `agents/` dans `docs/archive/` et tenir **un** backlog vivant (issues GitHub de préférence).

#### B-02 · Fichiers orphelins
`brvm30.pdf` (457 Ko à la racine, doublon probable de `docs/`), `metadata.json` (gabarit AI Studio), `scripts/*.js` (tests manuels qui dupliquent l'User-Agent et ne sont référencés nulle part). → supprimer ou documenter ; transformer `check-sectors.ts` en script npm (`npm run check:sectors`).

#### B-03 · `package.json`
Les outils de build (`vite` est en dev, mais `@vitejs/plugin-react`, `@tailwindcss/vite`, `tsx`, `@vercel/node`) sont dans `dependencies`. `tsconfig.json` active `experimentalDecorators` et `allowJs` sans usage. → déplacer en `devDependencies` (sauf `tsx` si `npm start` l'utilise en prod).

#### B-04 · Pas de linter
`npm run lint` n'est qu'un `tsc`. → ESLint (config `typescript-eslint` + `react-hooks`) aurait signalé les dépendances manquantes des `useEffect`.

#### B-05 · Aucune intégration continue
Aucun dossier `.github/workflows`. L'erreur A-01 a été fusionnée sur `main` sans être vue. → workflow minimal :

```yaml
# .github/workflows/ci.yml
name: CI
on: [pull_request, push]
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: npm }
      - run: npm ci
      - run: npm run lint
      - run: npm test
      - run: npm run build
```

#### B-06 · Branches et flux Git
Branches `dev`, `developpement`, `bulletins`, `fix-brvm30-backlog-…` coexistent ; l'historique montre des fusions `main → dev → developpement → main`. → une seule branche d'intégration (`main`) + branches de fonctionnalité courtes, suppression des branches fusionnées, protection de `main` avec CI obligatoire.

#### B-07 · Détails divers
- `server.ts` affiche `http://localhost:PORT` même si `HOST` est autre ;
- `index.html` charge Google Fonts depuis Google (impact RGPD/perf) → auto-héberger via `@fontsource` ;
- `fetchBRVMSectors` limite les symboles à 3–6 caractères alors que la validation de composition en accepte 2–10 ;
- `formatPrice` affiche « 0 FCFA » pour une valeur invalide au lieu de « — » ;
- `README` : le bloc `.env` diverge de `.env.example`.

### 9.4 Points forts à préserver

- Services qui renvoient `{ status, body }`, adaptateurs minces.
- Configuration proxy « fail closed » (`TRUST_PROXY` + `REVERSE_PROXY`) testée.
- Validation stricte des URL de BOC (hôte, protocole, date, présence dans la liste officielle) : empêche l'abus de l'IA.
- Rate limit appliqué **seulement** sur cache manquant : coût maîtrisé sans gêner la lecture.
- Seuil de 90 % de titres appariés avant d'enregistrer une synchro.
- Veille de composition : injection de dépendances pour les tests, aucune activation automatique, validation mécanique.
- Accessibilité soignée : tiroir avec piège à focus et `Escape`, `aria-sort`, cibles de 44 px, lignes de tableau activables au clavier.
- Annulation des requêtes obsolètes (`AbortController`, numéros de séquence).

---

## 10. Tests : couverture et manques

| Fichier | Tests | Couvre |
|---|---|---|
| `tests/unit.test.ts` | 11 | composition, statuts de dividendes, réconciliation, pays, parsing dividendes, URL BOC, rate limit mémoire, fusion des cotations |
| `tests/composition-watch.test.ts` | 10 | toute la veille de composition |
| `tests/server-config.test.ts` | 13 | confiance proxy / host |
| `tests/stocks-table.test.tsx` | 1 | sémantique du tableau |

**Non couvert** (par ordre d'utilité) :
1. `scrapeSikaQuotes` et `fetchBRVMSectors` sur des **fixtures HTML réelles** enregistrées dans `tests/fixtures/` — c'est la partie la plus fragile ;
2. `syncQuotations` (verrou, cooldown, seuil de 90 %, échec partiel) avec un store simulé ;
3. les handlers `api/` (méthodes, auth, codes HTTP) ;
4. `scrapeOfficialBulletins` (formats de date, repli de cache) ;
5. un test de non-régression pour A-04 (aucune donnée inventée pour un titre `pending`) ;
6. composants : filtres, tiroir, bannière de composition ;
7. un test de fumée E2E (Playwright) : chargement, tri, ouverture du tiroir.

Ajouter un script `npm run test:coverage` (`vitest run --coverage`) pour suivre la progression.

---

## 11. Feuille de route recommandée

> **Suivi au 01/12/2026** (vérifié sur `main` au commit `ed8f8e1`) : `npm run lint` (tsc + ESLint) ✅, `npm test` ✅ 182/182 (21 fichiers), `npm run build` ✅. Un seul point reste ouvert : la protection de `main` (B-05).

### Sprint 0 — Stabiliser (½ journée)
> Réalisé selon [SPRINT_0_PLAN.md](SPRINT_0_PLAN.md).
- [x] A-01 import manquant (PR #22)
- [ ] B-05 CI GitHub Actions + protection de `main` — CI en place (`.github/workflows/ci.yml`, PR #23) ; **reste à faire : protéger `main`** avec la CI obligatoire (l'API GitHub répond « Branch not protected »)
- [x] A-06 `npm audit fix` (PR #24, Vite 6.4.6) — restent 8 vulnérabilités (4 hautes : `path-to-regexp`, `@fastify/busboy`) dans `@vercel/node`, corrigibles seulement par une montée majeure ; l'audit reste non bloquant en CI
- [x] A-03 vérifier l'avis n°289 et mettre à jour la composition si nécessaire (PR #25 : composition 289-2026 appliquée, version lue depuis l'API dans `BentoMetrics`)
- [x] B-01 archiver `agents/`, corriger le README (PR #26 : `agents/` et `brvm30.pdf` supprimés, bloc `.env` aligné sur `.env.example`)

### Sprint 1 — Intégrité des données (2–3 jours)
> Réalisé selon [SPRINT_1_PLAN.md](SPRINT_1_PLAN.md) (PR #27).
- [x] A-04 supprimer les données inventées + test (seed dérivé de `brvm30-composition.json`, titres `pending` sans prix ni dividende)
- [x] A-02 verrou atomique + sérialisation des écritures (`SET NX EX` avec jeton, verrou mémoire sans Redis)
- [x] M-01 `lastUpdated` fiable
- [x] A-05 jeton opérateur dédié + rate limit + comparaison à temps constant (`ADMIN_TOKEN`, `timingSafeEqual`, 5 essais / 15 min, page `/admin`)
- [x] Fixtures HTML pour les scrapers (`tests/fixtures/`)

### Sprint 2 — Maintenabilité (3–4 jours)
> Réalisé selon [PLAN_SPRINT_2.md](PLAN_SPRINT_2.md).
- [x] M-02 table de routes unique Express/Vercel (`lib/brvm/routes.ts`)
- [x] M-03 messages d'erreur génériques + `errorId` (ajouté au sprint)
- [x] M-08 découpage de `App.tsx` en hooks maison (`src/hooks/`)
- [x] M-11 types partagés, prix nullables
- [x] B-04 ESLint, bloquant sur les erreurs dans `npm run lint`
- [x] M-04 / M-05 rate limit par profil, TTL des caches IA, `npm run cache:purge`

### Sprint 3 — Qualité produit
> Réalisé selon [PLAN_SPRINT_3.md](PLAN_SPRINT_3.md) (PR #30).
- [x] M-06 descriptions sourcées (Google Search + mention « Généré par IA »)
- [x] M-10 en-têtes de sécurité (`helmet` + `vercel.json`)
- [x] M-12 cadence des dividendes (lot de 5, priorité aux titres sans historique)
- [x] Découper `brvm:state` en clés par titre (`brvm:meta` + `brvm:stock:<SYMB>`)
- [x] Fonctionnalités du catalogue `agents/Claude/FEATURES.md` (export CSV, mode sombre, comparateur…) — ces trois-là livrées ; le reste du catalogue (FEAT-01 à FEAT-10, FEAT-12) a été mis hors périmètre

### Hors feuille de route
- [x] B-02 : `metadata.json` et `scripts/*.js` supprimés ; `check-sectors.ts` couvre les 30 titres et devient `npm run check:sectors`.
- [ ] A-06 (suite) : montée majeure de `@vercel/node`, puis Vite 7/8 et Express 5.

---

## 12. Guide pratique du quotidien

### 12.1 Ajouter ou corriger un titre
1. Modifier `data/brvm30-composition.json` (symbole BRVM exact, nom, pays ISO en minuscules, secteur parmi les 7).
2. Tant que A-04 n'est pas traité : répercuter dans `DEFAULT_BRVM_30_STOCKS` (`lib/brvm/constants.ts`) **sans inventer de prix** et dans `data/stocks_cache.json` avec `source: "pending"`.
3. `npm test` (le test « Conformity to official BRVM 30 composition » vérifie la cohérence).
4. Après déploiement, déclencher une synchro ; vérifier que le titre passe en `scraped`.

### 12.2 Appliquer une nouvelle composition officielle
1. Mettre l'URL de l'avis dans `BRVM_30_AVIS_URL` (Vercel → Settings → Environment Variables) et redéployer.
2. Déclencher une synchro (bouton « Actualiser » ou cron) ; la bannière « Nouvelle composition détectée » apparaît avec entrants/sortants.
3. Contrôler la candidate contre le PDF, puis confirmer :
   ```bash
   curl -X POST https://<domaine>/api/brvm30/confirm-composition \
     -H "Authorization: Bearer $CRON_SECRET" -H "Content-Type: application/json" \
     -d '{"id":"<id de la candidate>"}'
   ```
4. Aligner le dépôt sur la composition confirmée, dans un seul commit :
   1. archiver le PDF de l'avis dans `docs/` ;
   2. `data/brvm30-composition.json` : nouveau numéro d'avis, nouvelle date, 30 titres ;
   3. `REPOSITORY_COMPOSITION_VERSION` (`lib/brvm/constants.ts`) : nouveau numéro d'avis ;
   4. `DEFAULT_BRVM_30_STOCKS` (`lib/brvm/constants.ts`) : retirer les sortants, ajouter les entrants avec prix `null`, `dividends: []` et `source: "pending"`. Le type `SeedStock` doit d'abord accepter `source` et `currentPrice: null` ; sinon `processStockDividends` les classe en `fallback` (voir A-04). Les titres conservés gardent leurs valeurs ;
   5. `data/stocks_cache.json` : mêmes sortants et entrants (`pending`, prix `null`, `dividends: []`), et champ `compositionVersion` au nouveau numéro. **Aucun prix ni dividende n'est inventé** ;
   6. `tests/unit.test.ts` : avis attendu (ligne 12) et titre du test « Conformity to official BRVM 30 composition » ;
   7. le libellé de `BentoMetrics.tsx` (tant que A-03 n'est pas corrigé) ;
   8. `npm test` : le test de conformité vérifie que les trois listes de symboles sont identiques.

   Sauter l'étape 4.4 ou 4.5 casse le test de conformité. Pire, un réensemencement de `brvm:state` (`loadSeedState`) ramènerait l'ancienne liste, et `reconcileState` ignorerait les entrants puisqu'il ne garde que les symboles de `DEFAULT_BRVM_30_STOCKS`. L'ancienne liste porterait alors le nouveau numéro de version. Une fois A-04 traité (seed dérivé du JSON), les étapes 4.4 et 4.5 disparaissent.

### 12.3 Déclencher les crons à la main
```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<domaine>/api/brvm30/sync
```
```bash
curl -H "Authorization: Bearer $CRON_SECRET" https://<domaine>/api/brvm30/sync-dividends-cron
```
Depuis le Sprint 2 (M-02), ces routes existent aussi en local : remplacer `https://<domaine>` par `http://127.0.0.1:3000`.

### 12.4 Diagnostiquer un scraper cassé
1. `npm run check:sectors` pour les secteurs (compare les 30 titres de la composition).
2. Pour les cotations, écrire un script court appelant `scrapeSikaQuotes()` et compter les titres appariés (référence au 30/11/2026 : 49 extraits, 30/30 appariés).
3. Si Sika a changé ses colonnes, ajuster les index dans `scrapeSikaQuotes` **et** enregistrer la nouvelle page en fixture de test.

### 12.5 Inspecter / réinitialiser Redis
Depuis la console Upstash : `GET brvm:state`, `DEL brvm:syncing` (verrou bloqué). Supprimer `brvm:state` force un réensemencement depuis `data/stocks_cache.json`.

Depuis le Sprint 2 (M-05), les caches IA se purgent sans la console, avec les variables Redis dans l'environnement ou `.env` :

```bash
npm run cache:purge -- --bulletin 20261127     # une analyse de BOC erronée
npm run cache:purge -- --description SNTS.sn   # une description erronée
npm run cache:purge -- --descriptions --bulletins --bulletin-list
npm run cache:purge -- --legacy --bulletins    # une fois après le déploiement du Sprint 2
```

Après le déploiement du Sprint 2, cette commande unique est **obligatoire** : `--legacy` supprime l'ancien hash des descriptions, et `--bulletins` les analyses de BOC écrites sans expiration avant le Sprint 2 (même clé `brvm:bulletin:<AAAAMMJJ>`, que le TTL ne rattrape pas). Les analyses supprimées sont régénérées à la demande, sous rate limit.

Une description présente dans `data/company_descriptions.json` est remise en cache à la lecture suivante : pour la corriger, modifier aussi ce fichier.

### 12.6 Conventions observées
- Code et identifiants en anglais, messages utilisateur et commentaires métier en français.
- Imports serveur avec extension `.js` (ESM Node) — obligatoire pour Vercel.
- Toute fonction exportée porte un commentaire JSDoc d'une ligne.
- Les services ne lèvent pas d'exception pour les cas métier : ils renvoient `{ status, body }`.

---

## 13. Annexes

### 13.1 Glossaire
| Terme | Sens |
|---|---|
| **BRVM** | Bourse Régionale des Valeurs Mobilières (Abidjan), marché commun des 8 pays de l'UEMOA |
| **BRVM 30** | Indice des 30 valeurs les plus liquides, révisé périodiquement par avis officiel |
| **BOC** | Bulletin Officiel de la Cote, publié chaque séance en PDF |
| **Avis** | Communiqué officiel de la BRVM (ex. avis n°191-2026 = composition au 01/07/2026) |
| **Sika Finance** | Site d'information financière, source des cours et dividendes |
| **Streak** | Nombre d'années consécutives de dividende versé, en remontant depuis N-1 |
| **Candidate** | Composition extraite d'un avis, en attente de confirmation opérateur |

### 13.2 Vérifications effectuées pendant l'audit
| Vérification | Résultat |
|---|---|
| `npm ci` | 514 paquets, OK |
| `npm run lint` | ❌ 1 erreur (A-01) |
| `npm test` | ✅ 35/35 |
| `npm run build` | ✅ |
| `npm audit` | 20 vulnérabilités (1 critique, 10 hautes) |
| Scraper Sika en conditions réelles | ✅ 49 titres, 30/30 appariés |
| Cohérence composition ↔ seed ↔ cache | ✅ mêmes 30 symboles |
| Réconciliation d'un titre `pending` | ❌ dividendes inventés réinjectés (A-04) |
| Seed sans cache | ❌ prix inventé servi en `fallback` (A-04) |
| `lastUpdated` sur un titre non synchronisé | ❌ heure courante (M-01) |

### 13.3 Limites de cet audit
- Aucun accès à l'environnement Vercel ni à la base Upstash de production : l'état réel en prod (composition confirmée ou non, verrous, caches) n'a pas été observé.
- Les appels Gemini n'ont pas été exécutés (pas de clé utilisée) ; la validité du nom de modèle `gemini-3.6-flash` et du paramètre `urlContext: { url }` est à confirmer contre la documentation `@google/genai` de la version installée.
- L'interface n'a pas été testée manuellement dans un navigateur ; les constats UI viennent de la lecture du code.
