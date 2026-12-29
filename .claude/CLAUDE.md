# CLAUDE.md — Bull Investment Tracker (suivi-brvm-30)

Mémoire de projet chargée automatiquement par Claude Code (`.claude/CLAUDE.md`).
Elle sert aussi de guide aux nouveaux membres de l'équipe.
Pour le détail de l'architecture et l'historique des décisions : `README.md` et `docs/AUDIT_COMPLET_2026-11-30.md`.

## 0. Règles de travail pour Claude Code

- Répondre à l'utilisateur **en français**.
- **Avant de déclarer une tâche terminée** : `npm run lint && npm test && npm run build`. Signaler tout échec tel quel.
- Ne jamais committer ni pousser sur `main` : une branche par sujet, puis une PR (voir §7).
  Committer ou pousser uniquement à la demande de l'utilisateur.
- **Demander avant** de déployer, de modifier les variables Vercel, d'écrire ou de purger le Redis
  de production, ou de lancer `npm audit fix --force` (montées majeures).
- Ne jamais lire, afficher ni committer `.env` ou un secret (`GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `CRON_SECRET`,
  `ADMIN_TOKEN`, `DATABASE_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, jetons Upstash).
- Les tests n'appellent jamais le réseau ; `npm run check:sectors` le fait (brvm.org) : ne le lancer
  que pour un diagnostic de scraping.
- Si un point de l'audit est traité, cocher la case correspondante dans la §11 de
  `docs/AUDIT_COMPLET_2026-11-30.md` dans la même PR.

## 1. Vue d'ensemble

Application web de suivi des 30 valeurs de l'indice **BRVM 30** (bourse régionale de l'UEMOA) :
cotations, régularité des dividendes sur 5 ans, secteurs, Bulletins Officiels de la Cote (BOC)
analysés par IA, et veille de la composition officielle de l'indice.

| Dossier | Rôle |
|---|---|
| `lib/brvm/` | **Toute la logique métier**, partagée par Vercel et Express |
| `lib/brvm/routes.ts` | **Table unique des routes** (méthode, chemin, auth, rate limit, cache, service) |
| `lib/brvm/adapters.ts` | Génère les handlers Express et Vercel à partir de `routes.ts` |
| `lib/brvm/service.ts` | Cas d'usage ; renvoient `{ status, body }` |
| `lib/brvm/store.ts` | Persistance Upstash Redis (repli en mémoire), verrous, seed, TTL |
| `lib/brvm/scrape.ts`, `bulletins.ts` | Scraping Sika Finance et brvm.org (cheerio) |
| `lib/brvm/composition-watch.ts` | Veille de composition (jamais d'activation automatique) |
| `lib/brvm/gemini.ts` | Appels Google Gemini (`@google/genai`) : descriptions, profil qualitatif, avis de composition |
| `lib/brvm/boc-analysis.ts` | Analyse des BOC : téléchargement du PDF (brvm.org) puis Claude Haiku 5.5 via OpenRouter (`fetch`) |
| `lib/brvm/types.ts` | **Seul fichier de types**, importé aussi par le front via `@/lib/brvm/types` |
| `lib/brvm/fundamentals/` | Analyse fondamentale, fonctions pures partagées serveur/front : `adjust` (opérations sur titres, net), `import` (contrôles et fusion Sika), `grids` (champs par grille), `manual` (saisie), `ratios`, `valuation` (simulateur), `qualitative`, `snapshot` (entrée du futur score), `peers` (agrégats sectoriels, médianes et position de chaque ratio) |
| `lib/community/` | Espace Communauté (en cours) : `config` (variables ; null = connexion fermée), `auth` (Better Auth, chargé à la demande), `session`, `accounts` (cas d'usage), `profiles` (pseudo anonyme), `email` (Resend), `forum` (publications, réponses et votes : cas d'usage), `posts` (leur SQL), `moderation` (signalements, masquage, blocage : SQL) |
| `db/migrations/` | Schéma Postgres de la communauté ; ne jamais modifier une migration déjà appliquée, en ajouter une |
| `api/**` | Fichiers Vercel d'une ligne : `export default toVercelHandler("<chemin>")` ; `api/brvm30/admin.ts`, `api/community/account.ts` et `api/community/forum.ts` regroupent plusieurs routes (`VERCEL_GROUPS` dans `routes.ts` + réécritures de `vercel.json`) ; la limite de 12 fonctions est atteinte : ajouter à un groupe existant |
| `server.ts` | Serveur Express (dev avec Vite en middleware, prod hors Vercel) |
| `src/` | SPA React 19 + Tailwind v4 ; l'état vit dans `src/hooks/` ; routage minimal (`src/utils/route.ts`) : `/`, `/admin`, `/methodologie`, `/simulateur` (calcul : `src/utils/simulation.ts`), `/communaute` (onglet de l'accueil), `/communaute/<id>`, `/communaute/regles`, `/confidentialite`, `/action/<SYMB>` (une nouvelle page demande aussi un rewrite dans `vercel.json`) |
| `data/brvm30-composition.json` | **Source de vérité de la composition** (avis actif) |
| `data/stocks_cache.json` | État de départ (seed) |
| `tests/` | Vitest ; `tests/fixtures/` = pages HTML réelles réduites |
| `docs/` | Audit, plans de sprint, avis officiels archivés (PDF), `PLAN_ANALYSE_FONDAMENTALE.md` (décisions D1–D20) |

Stack : Node ≥ 20.18.1 (CI en Node 22), TypeScript 5.8 strict, Vite 6, React 19, Express 4,
Upstash Redis, Vitest 5 + Testing Library + jsdom, ESLint 9 (typescript-eslint + react-hooks).

## 2. Commandes

```bash
npm ci                      # installer (toujours ci, le lockfile fait foi)
cp .env.example .env        # puis renseigner GEMINI_API_KEY au minimum
npm run dev                 # Express + Vite HMR sur http://127.0.0.1:3000
npm run lint                # tsc --noEmit puis ESLint (bloquant sur les erreurs)
npm test                    # Vitest, une passe
npx vitest run tests/scrapers.test.ts   # un seul fichier
npx vitest tests/unit.test.ts           # mode watch
npm run build               # build Vite → dist/
npm start                   # Express en production (sert dist/)
npm run cache:purge -- <options>        # purge des caches IA dans Redis (sans option : usage)
npm run history:backfill -- <options>   # cinq ans de clôtures Sika dans Redis (accord du propriétaire requis ; --dry-run n'écrit rien)
npm run check:sectors       # compare les secteurs brvm.org à la composition (réseau requis)
```

**Avant tout commit : `npm run lint && npm test && npm run build` doivent passer.** La CI
(`.github/workflows/ci.yml`) exécute exactement ces trois commandes sur chaque push et PR.
Vite compile sans vérifier les types : un build vert ne prouve pas que `tsc` passe.

Sans Redis, tout fonctionne en mémoire (l'état repart du seed à chaque redémarrage).
Sans `GEMINI_API_KEY`, les descriptions retombent sur un texte générique. Sans `OPENROUTER_API_KEY`,
l'analyse des BOC renvoie un message « non configurée » (502).

## 3. Style de code

- **Langues** : code, identifiants et JSDoc en **anglais** ; messages affichés à l'utilisateur,
  messages d'API et documentation (`README`, `docs/`) en **français**.
- **Imports serveur avec l'extension `.js`** (`import { x } from "./store.js"`) dans `lib/`, `api/`,
  `server.ts` et `scripts/` : obligatoire pour l'ESM Node sur Vercel. Le front utilise l'alias `@/`.
- **Toute fonction exportée porte un commentaire JSDoc** (une ligne suffit).
- **Les services ne lèvent pas d'exception pour les cas métier** : ils renvoient
  `{ status, body }` avec `body = { success: boolean, message?: string, ... }`.
  Les erreurs inattendues passent par `lib/brvm/errors.ts` (message générique + `errorId` journalisé) :
  **ne jamais renvoyer au client un message brut de Gemini, Redis ou `fetch`**.
- **Ajouter une route** : la déclarer dans `lib/brvm/routes.ts`, puis créer le fichier `api/...`
  d'une ligne correspondant (`:param` ↔ `[param]`). Ne pas écrire de logique dans `api/` ni dans `server.ts`.
- **Types** : ne pas dupliquer de types côté front. Les données de marché sont nullables
  (`currentPrice: number | null`, etc.) : un titre `pending` n'a ni prix ni dividende.
- **Front** : composants dans `src/components/`, état et appels réseau dans des hooks
  `src/hooks/use*.ts` (annulation via `AbortController`). Ne pas regonfler `App.tsx`.
  Respecter l'accessibilité existante (focus piégé dans le tiroir, `aria-sort`, cibles de 44 px).
- Pas de `any` ; TypeScript strict. Les avertissements ESLint ne bloquent pas, les erreurs si.

## 4. Tests

- Vitest avec `globals: true` et environnement `jsdom` (configuré dans `vite.config.ts`).
- Les tests ne doivent **jamais appeler le réseau** (Sika, brvm.org, Gemini, Upstash) :
  utiliser les fixtures de `tests/fixtures/` et l'injection de dépendances déjà prévue
  (voir `tests/composition-watch.test.ts`, `tests/state-lock.test.ts`).
- Le statut des dividendes dépend de la date (bascules au 1er janvier et au 1er juillet) :
  figer l'horloge avec `vi.useFakeTimers()` / `vi.setSystemTime(...)`.
- Si Sika ou la BRVM changent leur HTML : corriger les sélecteurs de `scrape.ts` **et**
  remplacer la fixture par une version réduite de la nouvelle page.
- Le test « Conformity to official BRVM 30 composition » (`tests/unit.test.ts`) vérifie que
  composition, seed et cache contiennent les mêmes 30 symboles.
- Toute correction de bug s'accompagne d'un test de non-régression.

## 5. Sécurité

- **Secrets** : jamais dans le code, les logs, les tests ni les commits. `.env*` est ignoré
  (sauf `.env.example`, qui ne contient que des valeurs factices).
- **Deux jetons distincts, ne pas les mélanger** :
  - `CRON_SECRET` : uniquement pour les crons Vercel (`GET /api/brvm30/sync`, `/sync-dividends-cron`) ;
  - `ADMIN_TOKEN` : confirmation d'une composition (page `/admin`, `POST /api/brvm30/confirm-composition`)
    et saisie de l'analyse fondamentale (`POST /api/brvm30/fundamentals/:symbol`,
    `POST /api/brvm30/corporate-actions`, `GET /api/brvm30/audit/:symbol`,
    `GET|POST /api/brvm30/qualitative/:symbol`, `GET|POST /api/community/moderation`, rate limit `admin` ; génération IA : profil `qualitative`).
  Comparaison à temps constant (`bearerMatches` dans `http.ts`) et rate limit `confirm` (5 / 15 min).
- **Comptes des membres** : ne jamais exposer le handler de Better Auth (il renvoie e-mail et jeton de session) ;
  passer par `lib/community/accounts.ts`. Aucune réponse d'API ne contient l'e-mail, l'identité Google ou l'id du compte.
- **Proxy « fail closed »** : `X-Forwarded-For` n'est fait confiance qu'avec `TRUST_PROXY` > 0
  **et** `REVERSE_PROXY=true`. Ne pas assouplir.
- **Pas de proxy IA ouvert** : l'analyse d'un BOC n'accepte que des URL `https://www.brvm.org`
  présentes dans la liste officielle scrapée. Conserver ces deux validations.
- **Rate limit** appliqué sur cache manquant pour les appels Gemini ; tout nouvel appel IA doit
  passer par un profil de `checkRateLimit`.
- **En-têtes de sécurité** définis à deux endroits qui doivent rester alignés :
  `lib/brvm/security-headers.ts` (Express/helmet) et `vercel.json`. Toute nouvelle origine
  (police, script, API) doit être ajoutée à la CSP des deux côtés (`tests/security-headers.test.ts`).
- Le Markdown généré par IA est rendu **sans HTML brut** : ne pas activer `rehype-raw`.
- Ne jamais **inventer de données financières** (prix, dividendes) dans le seed ou les fixtures
  servies : un titre sans donnée réelle reste `pending` avec des valeurs `null`.

## 6. Données et persistance

- Redis : `brvm:meta` (composition, version, `lastSync`, contrôle de composition) +
  une clé par titre `brvm:stock:<SYMB>` (champs `quote`, `dividends`, et pour l'analyse fondamentale
  `market`, `financials`, `dividendEvents`, `qualitative`) + `brvm:corporate-actions` et le journal
  `brvm:audit:<SYMB>` (voir `docs/PLAN_ANALYSE_FONDAMENTALE.md` §4.2) ; verrous par `SET NX EX` avec jeton ; caches IA à TTL (30 j),
  liste des BOC 1 h. Toute écriture d'état passe par les fonctions de `store.ts` (jamais de
  lecture-modification-écriture ad hoc).
- **Analyse fondamentale** (détail : `docs/PLAN_ANALYSE_FONDAMENTALE.md`) :
  - montants en **millions de FCFA**, montants par action en FCFA ; dividendes en **net** (D20) ;
  - **la saisie manuelle fait foi** (D11) : l'import Sika n'écrase jamais un champ `manual` ; un écart
    de plus de 1 % est gardé dans `discrepancies` et montré dans `/admin` ;
  - **opérations sur titres** (D12, `brvm:corporate-actions`) appliquées **à la lecture** aux montants
    par action saisis et aux événements Sika ; les pages Société et cotation de Sika sont déjà sur la
    base actuelle et ne sont jamais réajustées (pas plus que `StockData.dividends`) ;
  - ratios, historique, complétude et valorisation sont **recalculés à chaque lecture**, jamais stockés ;
    une donnée manquante donne `null` avec la liste des champs, jamais 0 ;
  - chaque écriture d'opérateur ajoute une entrée au journal `brvm:audit:<SYMB>` (500 entrées) ;
  - le profil qualitatif IA n'est servi qu'une fois **validé** dans `/admin` (D8) ;
  - un titre qui sort de l'indice perd `quote` et `dividends` mais garde ses champs fondamentaux.
- **Historique des cours** (`brvm:history:<CODE>`, 30 titres et 3 indices, `lib/brvm/history.ts`) : clôtures
  Sika **déjà ajustées** des fractionnements, ne jamais leur appliquer `corporate-actions` ; écriture par
  `recordPriceHistory` sous `withStockLock(code)`, puis `refreshPerformances`. Seule une séance close et datée
  est enregistrée ; une période non couverte donne `null`, jamais une performance raccourcie.
- `data/**` est embarqué dans les fonctions Vercel (`includeFiles` de `vercel.json`) : garder ces
  fichiers petits. Ne pas committer de dumps Redis, d'exports ou de gros PDF hors `docs/`.
- **Changer la composition de l'indice** : suivre la procédure du `README` / audit §12.2.
  La confirmation passe par un opérateur (`/admin`) ; puis, dans un seul commit : archiver le PDF
  dans `docs/`, mettre à jour `data/brvm30-composition.json`, `REPOSITORY_COMPOSITION_VERSION`
  (`lib/brvm/constants.ts`), `data/stocks_cache.json` (entrants en `pending`) et le test de conformité.

## 7. Git, commits et pull requests

- Ne pas travailler sur `main` : une branche courte par sujet, fusion par PR.
- Messages au format **Conventional Commits**, avec la référence d'audit quand il y en a une :
  `fix(a02): …`, `feat(M-06): …`, `docs(audit): …`, `chore(b04): …`, `test(scrapers): …`.
  Description courte, en anglais ou en français (les deux existent ; rester cohérent dans une PR).
- Un commit = un changement cohérent ; pas de fichiers générés (`dist/`, `coverage/`).
- Description de PR : ce qui change, pourquoi, comment c'est vérifié (lint / tests / build),
  et les **actions manuelles post-déploiement** (variables Vercel, purge de cache, contrôle Upstash).
- Mettre à jour `README.md` et, si un point d'audit est traité, la feuille de route de
  `docs/AUDIT_COMPLET_2026-11-30.md` (§11) dans la même PR.

## 8. Déploiement

- **Vercel** : fonctions `api/**` (60 s max) + crons quotidiens `sync` (01:00 UTC) et
  `sync-dividends-cron` (02:00 UTC, lot de 5 titres). Variables à définir dans Vercel :
  `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `UPSTASH_REDIS_REST_URL/TOKEN` (ou `KV_REST_API_URL/TOKEN`), `CRON_SECRET`,
  `ADMIN_TOKEN`, `BRVM_30_AVIS_URL`, `BRVM_30_URL`. **Redis est indispensable en production** :
  sans lui, l'état et le rate limit sont propres à chaque instance.
- Hors Vercel : `npm run build && npm start` (Express sert `dist/`), avec `HOST`/`PORT` et, derrière
  un proxy de confiance seulement, `TRUST_PROXY` + `REVERSE_PROXY=true`.
- Déclencher les crons à la main : `curl -H "Authorization: Bearer $CRON_SECRET" https://<domaine>/api/brvm30/sync`.
- Ne pas déployer, modifier les variables Vercel ni écrire dans le Redis de production sans
  accord explicite du propriétaire du projet.

## 9. Pièges connus

- **Scraping fragile** : les colonnes Sika sont lues par index fixe ; une synchro est abandonnée si
  moins de 90 % des titres (27/30) sont appariés. Vérifier avec les fixtures avant de toucher aux seuils.
- **Dates** : le statut `en_attente` / `interrompu` dépend du 1er juillet de l'année courante.
- **`lastUpdated`** n'est mis à jour que lorsqu'une donnée scrapée est appliquée : ne pas le
  réécrire à la lecture.
- **Caches IA** : une analyse ou description erronée reste servie jusqu'à expiration ; la purger avec
  `npm run cache:purge`.
- **Sika mélange brut et net** selon la page et le titre (SPHC : 489 brut sur la page Événements,
  430,32 net ailleurs) : la base d'un détachement est déduite par rapprochement avec la page cotation ;
  un montant non rapproché est marqué `basisUnverified` (« à vérifier » dans `/admin`). Seul le taux
  d'IRVM de la Côte d'Ivoire (12 %) est connu (`DIVIDEND_TAX_RATES`) : n'en ajouter qu'avec une preuve.
- **Les pages fondamentales Sika sont lues par libellé**, pas par position (`parseCompanyPage`,
  `parseQuoteProfile`, `parseHistoryPage`, `parseEventsPage`) ; un bloc incohérent (BNPA ≠ RN / titres,
  années non consécutives, cours hors de la fourchette 1 an) est rejeté seul et journalisé.
- **Seed et split SNTS** : `data/stocks_cache.json` porte un cours SNTS d'avant le fractionnement ;
  en local sans synchro des cours, capitalisation et PER de SNTS sont faux d'un facteur 10.
- **Vulnérabilités restantes** via `@vercel/node` (montée majeure requise) : l'étape `npm audit`
  de la CI est volontairement non bloquante.
- `GEMINI_MODEL` vaut `gemini-3.6-flash` par défaut ; vérifier les options (`googleSearch`,
  `urlContext`) contre la version installée de `@google/genai` avant de les modifier.
- **Analyse BOC** : le modèle ne va jamais chercher le PDF lui-même ; `downloadBulletinPdf` le télécharge
  (https `www.brvm.org` seulement, redirection comprise, 15 Mo, signature `%PDF-`) et l'envoie en base64
  à OpenRouter (`plugins: file-parser` moteur `native`, pas d'OCR payant). Budget : 15 s de téléchargement
  + 38 s d'analyse, sous les 60 s de Vercel. `BOC_ANALYSIS_MODEL` permet de changer de modèle OpenRouter.
