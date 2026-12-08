# Plan d'action — Sprint 2 : Maintenabilité

> **Source** : [AUDIT_COMPLET_2026-11-30.md](AUDIT_COMPLET_2026-11-30.md), §11 « Sprint 2 — Maintenabilité » (3–4 jours).
> **Rédigé le** : 30/11/2026, à partir du code de `main` au commit `a6dc8ec`.

## 1. Périmètre

| Réf. | Constat | Décision retenue |
|---|---|---|
| [M-11](AUDIT_COMPLET_2026-11-30.md#m-11--types-et-prix-nullables-non-modélisés) | Types dupliqués, prix non nullables | Un seul fichier de types partagé, champs de prix `number \| null` |
| [M-02](AUDIT_COMPLET_2026-11-30.md#m-02--deux-implémentations-http-divergentes) | Express et Vercel divergent | Table de routes unique ; **un fichier par route conservé** dans `api/`, réduit à un appel d'adaptateur |
| [M-03](AUDIT_COMPLET_2026-11-30.md#m-03--messages-derreur-internes-renvoyés-au-client) | Erreurs internes renvoyées au client | **Ajouté au sprint**, traité dans le gestionnaire d'erreurs commun de M-02 |
| [M-04](AUDIT_COMPLET_2026-11-30.md#m-04--rate-limiting-partiellement-inopérant) | Rate limit figé à 10/min avec Upstash | Un limiteur par profil ; **10 requêtes/min conservées** pour `sync`, `divs`, `desc`, `boc` ; `analytics: false` ; **avertissement seul** en production sans Redis |
| [M-05](AUDIT_COMPLET_2026-11-30.md#m-05--caches-dia-permanents-et-non-invalidables) | Caches IA permanents | TTL **30 j** pour les descriptions et les analyses de BOC ; liste des BOC dans Redis, TTL **1 h** ; script de purge |
| [M-08](AUDIT_COMPLET_2026-11-30.md#m-08--apptsx-concentre-toute-lapplication) | `App.tsx` monolithique | **Hooks maison**, sans nouvelle dépendance (pas de TanStack Query) |
| [B-04](AUDIT_COMPLET_2026-11-30.md#b-04--pas-de-linter) | Pas de linter | ESLint **bloquant en CI sur les erreurs uniquement** ; les avertissements sont signalés sans bloquer |

**Livraison** : une seule branche et **une seule PR** pour tout le sprint, avec un commit par tâche pour faciliter la revue.
**Tests** : chaque tâche livre ses propres tests (voir chaque section).

### Hors périmètre (explicitement)
- M-09 (polling) : le comportement de polling de `useStocks` reste identique, seul son emplacement change.
- M-06, M-10, M-12 et le découpage de `brvm:state` en clés par titre : Sprint 3.
- Montées de version majeures (Vite, Express 5).

## 2. Conditions d'entrée

Le plan suppose que les Sprints 0 et 1 sont **terminés et fusionnés** avant de commencer. Au 30/11/2026 ce n'est pas encore le cas sur `main`. À vérifier au démarrage :

- [ ] A-01 : `npm run lint` (type-check) passe.
- [ ] B-05 : workflow `.github/workflows/ci.yml` (lint + test + build) actif, `main` protégée.
- [ ] A-06 : `npm audit fix` appliqué.
- [ ] A-02 : verrou de synchro atomique (Redis et mémoire), écritures d'état sérialisées.
- [ ] A-04 : plus aucun prix ni dividende inventé dans le seed ; `SeedStock` accepte `null`.
- [ ] A-05 : jeton opérateur dédié, comparaison à temps constant, rate limit `confirm` (5 / 15 min).
- [ ] Fixtures HTML des scrapers en place.

Si l'un de ces points manque, le traiter d'abord : M-02 (routes) et M-04 (profils) s'appuient directement sur A-02 et A-05.

## 3. Ordre d'exécution

```
1. M-11 Types partagés ──┐
                         ├─► 3. M-02 + M-03 Routes ─► 4. M-04 + M-05 Rate limit / caches ─► 5. M-08 Hooks ─► 6. B-04 ESLint bloquant
2. B-04 ESLint (config) ─┘
```

Justification : les types partagés sont utilisés par les routes et les hooks ; ESLint est configuré tôt pour guider les refactorings, mais n'est rendu bloquant qu'à la fin, une fois `App.tsx` découpé (c'est lui qui porte les dépendances de `useEffect` incomplètes).

---

## 4. Tâches détaillées

### Tâche 1 — M-11 : types partagés et prix nullables

**Constat vérifié** : `lib/brvm/types.ts` et `src/types.ts` sont des copies divergentes ; `src/types.ts` seul déclare `BRVMResponse`. Les titres `pending` de `data/stocks_cache.json` ont `currentPrice`, `high`, `low`, `variation` et `latestDividend` à `null`, alors que les types les déclarent `number`. `lib/brvm/types.ts` exporte aussi une valeur d'exécution (`SCRAPE_HEADERS`), ce qui l'empêche d'être importé tel quel par le front.

**Étapes**
1. Déplacer `SCRAPE_HEADERS` hors de `lib/brvm/types.ts` (dans `lib/brvm/constants.ts`) et mettre à jour l'import de `composition-watch.ts`. `types.ts` ne contient plus que des types.
2. Rapatrier dans `lib/brvm/types.ts` ce qui n'existe que côté front : `BRVMResponse` (réponse de `/stocks`, avec `compositionVersion` et `compositionUpdate`), un type `BulletinSource { title; uri }` réutilisé par `BulletinAnalysis` et le front, et aligner `BulletinItem` avec celui de `src/components/Bulletins/BulletinsSidebar.tsx`.
3. Passer `currentPrice`, `high`, `low`, `variation`, `latestDividend` en `number | null` dans `StockData`.
4. Côté front, remplacer tous les imports de `./types` / `../types` par `import type { … } from "@/lib/brvm/types"` (alias déjà déclaré dans `tsconfig.json` et `vite.config.ts`) ; supprimer `src/types.ts`.
5. Corriger les usages révélés par `tsc` :
   - `lib/brvm/scrape.ts` (`mergeScrapedQuotes` : `quote.currentPrice || existingStock.currentPrice`) ;
   - `lib/brvm/process.ts` ;
   - `src/utils/formatters.ts` : `formatPrice(null)` → « — » (règle au passage le point B-07 « 0 FCFA ») ;
   - tri dans `App.tsx` : valeurs `null` toujours en fin de liste, quel que soit le sens ;
   - filtres de prix : un titre à prix `null` est exclu dès qu'un min ou un max est saisi ;
   - `BentoMetrics`, `StocksTable`, `StockDetailDrawer` : supprimer les gardes implicites au profit de tests `=== null`.

**Tests**
- Tri et filtres avec des titres à prix `null` (seront déplacés dans les tests de `useStockFilters` à la tâche 5).
- `formatPrice(null)` et `formatPrice(NaN)` → « — ».
- `mergeScrapedQuotes` : un titre `pending` non apparié garde `null`, sans valeur par défaut.

**Fini quand** : `src/types.ts` n'existe plus, `npm run lint` et `npm test` passent.

---

### Tâche 2 — B-04 (partie 1) : configuration d'ESLint

**Étapes**
1. Ajouter en `devDependencies` : `eslint`, `@eslint/js`, `typescript-eslint`, `eslint-plugin-react-hooks`, `globals`.
2. Créer `eslint.config.js` (configuration « flat ») :
   - `@eslint/js` recommended + `typescript-eslint` recommended ;
   - `react-hooks` recommended sur `src/**` (`rules-of-hooks` et `exhaustive-deps`) ;
   - `@typescript-eslint/no-explicit-any` en erreur ;
   - globals navigateur pour `src/`, Node pour `lib/`, `api/`, `server.ts`, `tests/` ;
   - ignorés : `dist/`, `node_modules/`, `scripts/*.js` (scripts ad hoc, voir B-02).
3. Ajouter le script `"lint:eslint": "eslint ."` sans encore le brancher sur `npm run lint`.
4. Corriger toutes les erreurs **hors** `src/App.tsx` (qui sera réécrit à la tâche 5).

**Fini quand** : `npm run lint:eslint` ne signale plus d'erreur ailleurs que dans `src/App.tsx`.

---

### Tâche 3 — M-02 + M-03 : table de routes unique et erreurs génériques

**Constats vérifiés**
- Express n'expose ni `GET /api/brvm30/sync` (cron) ni `/api/brvm30/sync-dividends-cron`.
- Clé de rate limit `sync:<ip>` (Express) contre `<ip>` nu (`api/brvm30/sync.ts`).
- `api/brvm30/sync.ts` n'a pas de `try/catch`.
- `api/brvm30/stocks.ts` accepte toutes les méthodes.
- Résolution de l'IP copiée dans 4 handlers Vercel.
- `/api/brvm/bulletins` (Express et Vercel) et `/api/brvm/analyze-bulletin` renvoient `error.message` ; `syncQuotations` et `syncDividendsForSymbol` renvoient `` `… a échoué: ${message}` ``.

**Conception**
- `lib/brvm/routes.ts` : la table. Chaque entrée déclare `method`, `path` (syntaxe Express, ex. `/api/brvm30/sync-dividends/:symbol`), `auth` (`"cron"` ou `"admin"`, optionnel), `rateLimit` (profil, optionnel), `cacheControl` (optionnel), `errorMessage` (message générique) et `handle(ctx)` qui appelle le service et renvoie `{ status, body }`. `ctx` = `{ params, query, body, ip }`.
- `/api/brvm30/sync` a deux entrées : `GET` (auth `cron`) et `POST` (profil `sync`).
- Les rate limits appliqués **dans les services sur cache manquant** (`desc`, `boc`) et celui de `divs` restent dans les services : c'est un point fort à préserver (audit §9.4).
- Nouveau service `listBulletins()` dans `service.ts`, qui renvoie `{ status, body }` comme les autres ; les adaptateurs n'appellent plus `scrapeOfficialBulletins` directement.
- `lib/brvm/http.ts` gagne :
  - `getCallerIp(req, platform)` partagé : `x-vercel-forwarded-for` puis `socket.remoteAddress` sur Vercel, `req.ip` (qui respecte `trust proxy`) sur Express ;
  - `toVercelHandler(path)` : regroupe les entrées de même chemin, renvoie 405 si la méthode n'est pas déclarée, lit les paramètres depuis `req.query`, applique auth → rate limit → `handle`, pose `Cache-Control` ;
  - `mountExpressRoutes(app)` : enregistre toutes les entrées sur Express.
- Gestion d'erreurs commune (M-03) : tout `throw` non prévu → `errorId` aléatoire (`crypto.randomUUID()`), journalisation complète `console.error({ errorId, method, path, error })`, réponse `{ success: false, message: errorMessage, errorId }` et `Cache-Control: no-store`.
- Dans les services, distinguer les erreurs **métier** (message sûr, ex. « Moins de 27 titres appariés… ») des erreurs **techniques** : une classe `BusinessError` dont le message est renvoyé tel quel ; tout autre message est remplacé par le message générique + `errorId`.
- Le front affiche le message reçu ; si `errorId` est présent, il est ajouté entre parenthèses (« réf. … ») pour faciliter le support.

**Étapes**
1. Écrire `routes.ts`, `getCallerIp`, `toVercelHandler`, `mountExpressRoutes`, `BusinessError`, `listBulletins`.
2. Réduire chaque fichier de `api/` à :
   ```ts
   import { toVercelHandler } from "../../lib/brvm/http.js";
   export default toVercelHandler("/api/brvm30/stocks");
   export const config = { maxDuration: 60 };
   ```
   (`config` reste par fichier : Vercel le lit statiquement.)
3. Remplacer les routes de `server.ts` par `mountExpressRoutes(app)` ; les crons deviennent appelables en local.
4. Remplacer les messages d'erreur bruts des services (`syncQuotations`, `syncDividendsForSymbol`, `analyzeBulletin`, bulletins).
5. Mettre à jour l'audit §5 (tableau de l'API) et §12.3 (crons appelables en local), ainsi que le README si besoin.

**Tests** (`tests/routes.test.ts`, objets `req`/`res` simulés, sans nouvelle dépendance)
- Cohérence : chaque fichier de `api/**` correspond à un chemin de la table, et inversement ; chaque chemin de cron de `vercel.json` existe en `GET` avec auth `cron`.
- Adaptateur Vercel : 405 sur méthode non déclarée (dont `POST /stocks`), 401 sans jeton, 429 quand le profil est épuisé, paramètres dynamiques transmis, `Cache-Control` posé.
- Erreur technique : réponse 500 avec message générique et `errorId`, sans le message d'origine ; erreur journalisée avec le même `errorId`.
- `BusinessError` : message renvoyé tel quel.
- Express : `mountExpressRoutes` enregistre les mêmes couples méthode/chemin que la table.
- `getCallerIp` : les deux plateformes, en-tête tableau, absence d'en-tête.

**Fini quand** : Express et Vercel exposent exactement les mêmes routes, avec la même auth, les mêmes clés de rate limit et le même format d'erreur.

---

### Tâche 4 — M-04 + M-05 : rate limit par profil et TTL des caches IA

#### 4a. Rate limit par profil (M-04)

**Constat vérifié** : `getRateLimiter()` crée un unique `Ratelimit.slidingWindow(10, "1 m")` avec `analytics: true` ; `maxRequests`/`windowMs` ne servent qu'au repli mémoire.

**Étapes**
1. Déclarer les profils dans `lib/brvm/http.ts` :

   | Profil | Limite | Fenêtre |
   |---|---|---|
   | `sync` | 10 | 1 min |
   | `divs` | 10 | 1 min |
   | `desc` | 10 | 1 min |
   | `boc` | 10 | 1 min |
   | `confirm` | 5 | 15 min (valeur du Sprint 1) |

2. Créer un `Ratelimit` Upstash par profil (préfixe distinct), créé à la demande et mis en cache.
3. Nouvelle signature `checkRateLimit(profile, ip)` ; la clé devient `<profil>:<ip>` sur les deux plateformes. Le repli mémoire applique les mêmes valeurs.
4. `analytics: false` sur tous les limiteurs.
5. En production sans Redis : **avertissement unique** dans les journaux (au démarrage de `server.ts`, à la première requête sur Vercel). L'application continue en mémoire.

**Tests** : chaque profil bloque à sa limite (repli mémoire, `vi.useFakeTimers`) ; un `Ratelimit` simulé reçoit bien la configuration du profil ; deux profils ne partagent pas de compteur ; avertissement émis une seule fois quand `NODE_ENV=production` et Redis absent.

#### 4b. TTL des caches IA et liste des BOC (M-05)

**Constat vérifié** : `saveBulletinAnalysis` fait un `set` sans expiration ; les descriptions sont dans un **hash** `brvm:descriptions` (pas d'expiration par champ dans un hash classique) ; la liste des BOC est en mémoire seulement (`bulletinsCache` dans `bulletins.ts`, 1 h, prolongée de 5 min en cas d'échec).

**Étapes**
1. Analyses de BOC : `set(brvm:bulletin:<AAAAMMJJ>, payload, { ex: 30 j })` ; même expiration dans le cache mémoire.
2. Descriptions : passer à une clé par description `brvm:description:<SYMB.pays>` avec `ex: 30 j`. Le seed `data/company_descriptions.json` alimente toujours le cache s'il est vide.
3. Liste des BOC : clé Redis `brvm:bulletins` avec `ex: 1 h`, lue avant tout scraping ; le cache mémoire reste en premier niveau et garde son repli « copie périmée + 5 min » en cas d'échec de scraping.
4. `scripts/purge-cache.ts` + script npm `cache:purge`, options :
   - `--description <SYMB.pays>` / `--descriptions` (toutes) ;
   - `--bulletin <AAAAMMJJ>` / `--bulletins` (toutes, via `SCAN brvm:bulletin:*`) ;
   - `--bulletin-list` ;
   - `--legacy` : supprime l'ancien hash `brvm:descriptions`.
   Le script refuse de tourner sans variables Redis et affiche ce qu'il a supprimé.
5. Mettre à jour l'audit §6.1 (clés Redis) et §12.5 (purge), et le README.

**Tests** : TTL transmis à un Redis simulé pour les trois caches ; expiration du cache mémoire (`vi.setSystemTime`) ; liste des BOC lue depuis Redis sans scraping ; fonctions de purge (exportées depuis le script) appellent les bonnes suppressions.

**Fini quand** : aucune donnée générée par IA n'est stockée sans expiration, et un opérateur peut purger une entrée sans console Upstash.

---

### Tâche 5 — M-08 : découpage de `App.tsx` en hooks

**Constat vérifié** : 666 lignes, 34 `useState`, 8 `useRef`, `useEffect` sans `fetchCompanyDescription` / `fetchBulletins` dans leurs dépendances, `catch (e: any)` et `sources: any[]`.

**Découpage cible** (`src/hooks/`)

| Hook | Contenu repris d'`App.tsx` |
|---|---|
| `useStocks` | `stocks`, `lastSync`, `isSyncing`, `brvm30Url`, `compositionUpdate`, `error`, `isLoadingStocks` ; `fetchStocks`, `triggerSync`, `syncStockDividends` ; polling pendant la synchro (inchangé) ; numéro de séquence anti-course |
| `useCompanyDescription(stock)` | description, source, chargement, cache local, `AbortController` |
| `useBulletins(activeTab)` | liste, sélection, analyse, sources, étape de chargement, cache local, intervalle, `AbortController` |
| `useStockFilters(stocks)` | recherche, pays, secteur, dividendes, prix min/max, préréglages, tri ; `processedStocks`, `stats`, compteurs, `filteredAndSortedStocks` |
| `useStatusMessage` | `statusMsg` et `showStatus` (minuterie de 5 s), partagé par les autres hooks |

**Étapes**
1. Extraire les hooks un par un, en gardant `App.tsx` fonctionnel à chaque commit intermédiaire.
2. Stabiliser les fonctions avec `useCallback` et compléter toutes les dépendances de `useEffect` ; supprimer les refs devenues inutiles.
3. Remplacer `catch (e: any)` par `catch (e: unknown)` + garde `e instanceof DOMException && e.name === "AbortError"` ; typer `sources` avec `BulletinSource[]`.
4. `App.tsx` ne garde que l'onglet actif, le titre sélectionné et l'assemblage des composants.
5. Vérifier manuellement dans `npm run dev` : chargement, tri, filtres, ouverture du tiroir, resynchro des dividendes, changement rapide de titre, onglet BOC et analyse, bannière de composition.

**Tests** (`renderHook` de `@testing-library/react`, `fetch` simulé)
- `useStocks` : chargement initial ; réponse obsolète ignorée ; synchro réussie / refusée (429) ; polling démarré et arrêté.
- `useCompanyDescription` : requête annulée au changement de titre ; cache local réutilisé.
- `useBulletins` : chargement à l'ouverture de l'onglet uniquement ; analyse obsolète ignorée ; cache réutilisé.
- `useStockFilters` : chaque filtre, préréglages, tri avec `null` en fin de liste.

**Fini quand** : `App.tsx` ne fait plus d'appel réseau direct, n'a plus de `any` ni de dépendance de hook manquante.

---

### Tâche 6 — B-04 (partie 2) : ESLint bloquant

**Étapes**
1. `"lint": "tsc --noEmit && eslint ."` : seules les erreurs font échouer la commande ; les avertissements (dont `react-hooks/exhaustive-deps`) restent affichés sans bloquer.
2. Corriger les éventuelles erreurs restantes.
3. La CI du Sprint 0 exécute déjà `npm run lint` : ESLint y devient bloquant sans modifier le workflow.

**Fini quand** : `npm run lint` passe localement et en CI.

---

## 5. Validation finale du sprint

- [ ] CI verte sur la PR : `npm run lint` (tsc + ESLint, 0 erreur), `npm test`, `npm run build`.
- [ ] Nouveaux tests présents pour chacune des 6 tâches.
- [ ] `npm run dev` : parcours manuel de la tâche 5 sans régression.
- [ ] En local : `GET /api/brvm30/sync` et `GET /api/brvm30/sync-dividends-cron` avec le jeton cron répondent comme sur Vercel.
- [ ] Sur le déploiement de prévisualisation Vercel de la PR, avant fusion :
  - crons appelés à la main avec le jeton (`GET /api/brvm30/sync`, `GET /api/brvm30/sync-dividends-cron`) sans erreur ;
  - `POST /api/brvm30/stocks` → 405 ;
  - erreur technique → message générique avec `errorId`, retrouvé dans les journaux Vercel ;
  - parcours manuel de la tâche 5.
- [ ] Après fusion et déploiement en production : `npm run cache:purge -- --legacy --bulletins` exécuté une fois. `--legacy` supprime l'ancien hash `brvm:descriptions` ; `--bulletins` supprime les analyses de BOC écrites sans expiration avant le Sprint 2 (le TTL ne s'applique qu'aux nouvelles écritures). Elles sont régénérées à la demande.
- [ ] Audit §5, §6.1, §12.3, §12.5 et README mis à jour.
- [ ] Constats M-02, M-03, M-04, M-05, M-08, M-11 et B-04 cochés dans l'audit §11.

## 6. Risques

| Risque | Parade |
|---|---|
| Une route oubliée ou mal déclarée casse un endpoint en production | Test de cohérence `api/**` ↔ table ↔ `vercel.json` |
| Changement des messages d'erreur visible par les utilisateurs | Les erreurs métier gardent leur message ; seules les erreurs techniques deviennent génériques |
| Passage hash → clés pour les descriptions : les descriptions déjà en cache sont régénérées | Le seed recharge les 8 descriptions ; les autres sont régénérées à la demande, sous rate limit |
| Régression d'interface pendant le découpage d'`App.tsx` | Extraction hook par hook, tests `renderHook`, parcours manuel |
| Prix `null` mal gérés dans un composant | Type-check strict : chaque usage non gardé échoue à la compilation |

## 7. Décisions

Toutes les décisions sont prises ; le sprint peut démarrer dès que les conditions d'entrée (§2) sont remplies.

1. **Descriptions** : passage du hash `brvm:descriptions` à une clé par description `brvm:description:<SYMB.pays>`, avec un TTL de 30 j.
2. **Statistiques Upstash** : `analytics: false` sur tous les limiteurs.
3. **Vérification sur Vercel** : sur le déploiement de prévisualisation de la PR, avant fusion.
4. **ESLint** : bloquant sur les erreurs uniquement (pas de `--max-warnings 0`). `react-hooks/exhaustive-deps` reste un avertissement et ne fait pas échouer la CI ; l'absence de dépendance de hook manquante dans le nouveau code (tâche 5) est vérifiée en revue.
