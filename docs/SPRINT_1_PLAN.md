# Plan d'action — Sprint 1 « Intégrité des données »

> **Source** : [AUDIT_COMPLET_2026-11-30.md](AUDIT_COMPLET_2026-11-30.md), §11 (feuille de route), constats A-04, A-02, M-01, A-05, §10 (tests).
> **Date** : 30/11/2026 · **Base** : `origin/main` au commit `d9dea0c` (Sprint 0 fusionné : PR #22 à #26).
> **Livraison** : **une seule PR** depuis `claude/sprint-1-integrite-donnees-349c78`, un commit par point.

## Décisions prises

| Sujet | Décision |
|---|---|
| Sprint 0 | Fait (A-01, B-05, A-06, A-03 avis 289-2026, B-01). Aucun prérequis à reprendre. |
| Seed (A-04) | `DEFAULT_BRVM_30_STOCKS` **dérivé de `data/brvm30-composition.json`** : prix `null`, `dividends: []`, `source: "pending"` pour les 30 titres. Plus aucun prix ni dividende en dur. `data/stocks_cache.json` reste l'état de départ réel. |
| Concurrence (A-02) | **Un verrou unique** atomique (Redis `SET NX` + jeton, équivalent mémoire sans Redis). **Toutes** les écritures d'état passent par lui. Le découpage de `brvm:state` par titre reste au Sprint 3. |
| Verrou déjà pris (A-02) | **Attente courte** : nouvelles tentatives pendant 5 s au plus, puis réponse 409. |
| `lastUpdated` (M-01) | Mis à jour quand un **cours ou un historique de dividendes scrapé** est appliqué au titre ; conservé dans tous les autres cas. |
| Accès opérateur (A-05) | Page **`/admin`** dédiée ; la bannière publique n'a plus de champ de saisie. |
| Jeton (A-05) | Nouvelle variable `ADMIN_TOKEN`. **Coupure nette** : `CRON_SECRET` n'est plus accepté pour confirmer une composition. |
| Fixtures | **Extraits réduits** de pages réelles (structure utile, quelques lignes), dans `tests/fixtures/`. |

## État vérifié sur `origin/main` (30/11/2026)

| Point | Constat de l'audit | Vérifié |
|---|---|---|
| A-04 | Données inventées dans le seed | ⚠ **Partiellement corrigé par A-03** : LNBB, ONTBF, SHEC, SLBC sont `pending` / `null`. Mais **BICB, SIVC, ORAC, SAFC, STBC, UNXC** (en `pending` dans `stocks_cache.json`) gardent des prix et dividendes inventés dans `constants.ts`. Exemple : BICB à 8 555, dividendes 2025/2024 « payés ». Les 20 titres conservés ont des prix en dur différents de ceux de `stocks_cache.json`. `reconcileState` (`store.ts`) reprend toujours `seed.dividends` quand l'historique existant est vide. `seedStocksFromDefaults` contourne le typage par `as unknown as`. |
| A-02 | Verrou non atomique, écritures non sérialisées | ✅ confirmé : `isSyncing()` puis `setSyncing(true)` (`service.ts`), aucun verrou sans Redis, `syncDividendsForSymbol` / `syncDividendsBatch` / `updateCompositionControl` / `confirmCompositionUpdate` lisent et réécrivent tout `brvm:state` sans verrou. |
| M-01 | `lastUpdated` = heure courante à chaque appel | ✅ confirmé : `process.ts:89`. Le champ n'est affiché nulle part dans l'UI (seulement renvoyé par l'API). |
| A-05 | `CRON_SECRET` saisi dans la bannière publique, `===`, pas de rate limit | ✅ confirmé : `http.ts` (`isCronAuthorized`), `CompositionUpdateBanner.tsx`, `api/brvm30/confirm-composition.ts`, `server.ts`, README (l. 111-115). |
| Fixtures | Aucune | ✅ confirmé : pas de `tests/fixtures/`. |
| Routage front | — | Aucun routeur React (`src/main.tsx` rend `<App />`). Express a déjà un repli SPA (`app.get("*")` en prod, `appType: "spa"` en dev). `vercel.json` n'a pas de `rewrites`. |

## Ordre d'exécution (commits de la PR)

```
1  Fixtures HTML + tests des scrapers  ──►  filet de sécurité avant de toucher au code
2  A-04  seed dérivé du JSON           ──►  plus aucune donnée inventée
3  M-01  lastUpdated fiable            ──►  touche processStockDividends, comme A-04
4  A-02  verrou atomique + écritures sérialisées
5  A-05  ADMIN_TOKEN + page /admin
6  Documentation (README, .env.example) + vérification finale
```

Les fixtures passent en premier : elles figent le comportement actuel des scrapers avant que A-04 et M-01 modifient `processStockDividends` et `mergeScrapedQuotes`.

**Préalable technique** : la branche de travail partait de `a6dc8ec` (ancien merge, sans contenu propre). Elle a été alignée sur `origin/main` par un merge (contenu identique à `main`).

---

### 1 — Fixtures HTML des scrapers (≈ 0,5 j)

- **Récupération** (une seule fois, avec ton accord au moment de l'exécution) :
  | Fixture | Source | Utilisée par |
  |---|---|---|
  | `tests/fixtures/sika-aaz.html` | `https://www.sikafinance.com/marches/aaz` | `scrapeSikaQuotes` |
  | `tests/fixtures/sika-cotation.html` | une page `cotation_<SYMB>.<pays>` (ex. SNTS.sn) | `parseDividendsFromHtml` / `scrapeStockDividends` |
  | `tests/fixtures/brvm-secteur.html` | `https://www.brvm.org/fr/cours-actions/198` | `fetchBRVMSectors` |
  | `tests/fixtures/brvm-bulletins.html` | page de liste des BOC lue par `scrapeOfficialBulletins` | `scrapeOfficialBulletins` |
- **Réduction** : garder la structure exacte (balises, attributs, ordre des colonnes) mais seulement les lignes utiles. Retirer scripts, styles, publicités et menus. Ajouter en tête de chaque fichier un commentaire HTML avec l'URL source et la date de capture.
- **Tests** (`tests/scrapers.test.ts`) : `fetch` simulé (`vi.stubGlobal`) qui renvoie la fixture, puis :
  - `scrapeSikaQuotes` : nombre de lignes extraites, valeurs exactes d'un titre (cours, haut, bas, variation), ligne sans lien `cotation_` ignorée, ligne à moins de 8 colonnes ignorée ;
  - `scrapeStockDividends` : fenêtre glissante de 5 ans (avec `vi.setSystemTime`) ;
  - `fetchBRVMSectors` : symboles du secteur mappés, erreur si aucune page n'est lue ;
  - `scrapeOfficialBulletins` : dates et URL extraites.
- **Terminé quand** : nouveaux tests verts sur le code actuel, sans modification de `lib/`.

### 2 — A-04 · Supprimer les données inventées (≈ 2 h)

- **`lib/brvm/constants.ts`**
  - supprimer la liste en dur `DEFAULT_BRVM_30_STOCKS` (environ 480 lignes) ;
  - la remplacer par une dérivation de `composition.stocks` : `{ name, symbol, country, sector, currentPrice: null, high: null, low: null, variation: null, dividends: [], source: "pending" }` ;
  - ajuster le type `SeedStock` en conséquence (prix toujours `null`, `source: "pending"` obligatoire).
- **`lib/brvm/store.ts`**
  - `reconcileState` : `dividends: existing.dividends ?? []`, sans repli sur le seed ;
  - `seedStocksFromDefaults` : garder une conversion explicite vers l'entrée de `processStockDividends`. Le typage nullable complet des prix (`currentPrice: number | null`) reste **M-11, Sprint 2** : on n'élargit pas `StockData` ici.
- **Tests (`tests/unit.test.ts`)**
  - test de conformité : les symboles du seed et de `stocks_cache.json` égalent ceux de la composition (inchangé dans l'esprit) ;
  - **nouveau** : aucun titre du seed n'a de prix ni de dividende, et tous sont `pending` ;
  - **nouveau (non-régression A-04)** : `reconcileState` d'un état où BICB est `pending` sans dividendes → BICB reste sans prix, `dividends: []`, `streak 0`, statut `aucun` ;
  - **nouveau** : seed sans `stocks_cache.json` → aucun titre `fallback` avec un prix (on teste via la fonction de seed exportée ou une injection de dépendance, sans supprimer le vrai fichier).
- **Effet attendu** : une nouvelle composition ne se reporte plus à la main dans `constants.ts` (l'étape 4.4 de la procédure §12.2 de l'audit disparaît). Seuls restent `brvm30-composition.json`, `stocks_cache.json`, `REPOSITORY_COMPOSITION_VERSION` et le test.
- **Terminé quand** : `npm run lint && npm test` verts ; `grep -n "currentPrice: [0-9]" lib/brvm/constants.ts` ne renvoie rien.

### 3 — M-01 · `lastUpdated` fiable (≈ 1 h)

- **`lib/brvm/process.ts`** : `processStockDividends` prend une option `touchedAt?: string`. Avec l'option, `lastUpdated = touchedAt` ; sinon, la fonction conserve `stock.lastUpdated`, et si le titre n'en a jamais eu, la valeur est `""`.
- **Appelants qui passent la date** (donnée scrapée réellement appliquée) :
  - `mergeScrapedQuotes` : titres **appariés** uniquement ;
  - `syncDividendsForSymbol` et `syncDividendsBatch` : titres dont les dividendes ont été scrapés avec succès.
- **Appelants qui ne la passent pas** : `loadSeedState`, `seedStocksFromDefaults`, `reconcileState`, titres non appariés de `mergeScrapedQuotes`, `mergeCompositionEntries` (veille).
- **Tests** : titre non apparié → `lastUpdated` inchangé ; titre apparié → date de la synchro ; réconciliation → inchangé ; seed `pending` → `""`.
- **Terminé quand** : tests verts ; un titre du seed jamais synchronisé n'affiche plus l'heure courante (constat §13.2 de l'audit).

### 4 — A-02 · Verrou atomique et écritures sérialisées (≈ 1 j)

- **Primitive** (`lib/brvm/store.ts`) : `withStateLock<T>(fn: () => Promise<T>, opts?)`.
  - **Redis** : `SET brvm:syncing <jeton aléatoire> NX EX 90`. Libération **uniquement si le jeton correspond** (script Lua `GET` + `DEL` via `redis.eval`, pris en charge par `@upstash/redis`).
  - **Mémoire** (sans Redis) : file de promesses par processus, même sémantique.
  - **Attente** : nouvelles tentatives avec délai croissant pendant **5 s au plus**, puis erreur typée `StateLockBusyError` traduite en **409** par les services.
  - **Ré-entrance** : un appel imbriqué dans la même chaîne asynchrone réutilise le verrou déjà pris (`AsyncLocalStorage`). C'est nécessaire parce que la veille de composition écrit via `updateCompositionControl` **pendant** la synchro, qui tient déjà le verrou. Sans cela, la synchro se bloquerait elle-même.
- **Écritures qui passent par le verrou** (lecture fraîche → modification → écriture, dans la section protégée) :
  | Écriture | Fichier | Portée du verrou |
  |---|---|---|
  | `syncQuotations` | `service.ts` | toute la durée, comme aujourd'hui (empêche deux scrapings simultanés). Le contrôle de cooldown de 2 min se fait **après** l'acquisition. |
  | `syncDividendsForSymbol` | `service.ts` | scraping **hors** verrou, puis verrou → relecture de l'état → remplacement du seul titre → sauvegarde. |
  | `syncDividendsBatch` (cron) | `service.ts` | idem, plus mise à jour du curseur dans la même section. |
  | `updateCompositionControl` | `store.ts` | lecture + écriture sous verrou (ré-entrant pendant la synchro). |
  | `confirmCompositionUpdate` | `composition-watch.ts` | lecture + écriture sous verrou (injection de dépendance conservée pour les tests). |
  | réécritures internes de `getState` (réconciliation, normalisation) | `store.ts` | sous verrou ; en cas de verrou pris, l'état réconcilié est servi sans être réécrit. |
- **`isSyncing()` (indicateur UI)** : la valeur du verrou porte le type d'opération (`quotations`, `dividends`, `composition`). `isSyncing()` ne renvoie `true` que pour `quotations`, pour que l'UI ne se mette pas à interroger l'API toutes les 3 s lors d'une simple écriture de dividendes.
- **Suppression** : `setSyncing` et la lecture non atomique dans `syncQuotations`.
- **Tests** (`tests/state-lock.test.ts`, store simulé, mode mémoire) :
  - deux `syncQuotations` simultanées → une 200 (ou une erreur de scraping simulée), une 409 ;
  - deux `syncDividendsForSymbol` simultanées sur deux titres différents → **les deux** mises à jour présentes dans l'état final (le cas de perte d'écriture de l'audit) ;
  - verrou tenu plus de 5 s → 409 ;
  - libération avec un mauvais jeton → verrou conservé ;
  - veille de composition pendant la synchro → pas d'interblocage.
- **Terminé quand** : tests verts ; plus aucun `saveState` appelé en dehors de `withStateLock` (vérifiable par `grep`).

### 5 — A-05 · Jeton opérateur dédié et page `/admin` (≈ 0,5 j)

- **Serveur**
  - `lib/brvm/http.ts` : `isAdminAuthorized(req)`, qui lit `ADMIN_TOKEN`, refuse si la variable est vide et compare avec `crypto.timingSafeEqual` sur les condensés SHA-256 des deux valeurs (même longueur garantie). `isCronAuthorized` passe aussi à `timingSafeEqual` (même défaut `===`).
  - **Rate limit** `confirm:<ip>` : **5 essais / 15 min**. ⚠ Avec Upstash, `checkRateLimit` ignore aujourd'hui ses paramètres et applique 10/min (M-04). Pour que la limite soit réelle, ce point crée un limiteur Upstash **dédié à ce profil**. La refonte générale du rate limit par profil reste **M-04, Sprint 2**.
  - `api/brvm30/confirm-composition.ts` et `server.ts` : `isAdminAuthorized` à la place de `isCronAuthorized`, rate limit **avant** la vérification du jeton, messages sans mention de `CRON_SECRET`.
  - **Coupure nette** : `CRON_SECRET` n'est plus accepté sur cette route.
- **Front**
  - `src/main.tsx` : si `window.location.pathname === "/admin"`, rendu d'un nouveau composant `src/components/AdminPage.tsx`, sinon l'application actuelle (pas de routeur ajouté). Fait dans `main.tsx` plutôt que dans `App.tsx` pour ne pas placer de retour anticipé au milieu des hooks d'`App`.
  - `AdminPage` : récupère la candidate via `/api/brvm30/stocks` (`compositionUpdate`), affiche entrants / sortants et lien du PDF, champ jeton (type `password`, `autocomplete="off"`, jamais stocké), bouton de confirmation, message de résultat. Page sans lien depuis l'UI publique.
  - `CompositionUpdateBanner.tsx` : suppression du champ et du bouton. La bannière reste informative (« en attente de confirmation par un opérateur »).
- **Déploiement**
  - `vercel.json` : `rewrites: [{ "source": "/admin", "destination": "/index.html" }]` ;
  - Express : rien à changer (repli SPA déjà présent en dev et en prod).
- **Tests** : `isAdminAuthorized` (bon jeton, mauvais jeton, jeton de longueur différente, variable vide → refus, `CRON_SECRET` → refus) ; rate limit `confirm:` (6ᵉ essai refusé) ; bannière sans champ de saisie ; `AdminPage` rendue et envoie `Authorization: Bearer <jeton>`.
- **Action manuelle (toi), avant le déploiement** : créer `ADMIN_TOKEN` dans Vercel (*Settings → Environment Variables*, Production + Preview), valeur longue et aléatoire, par exemple `openssl rand -hex 32`. Sans elle, la confirmation est impossible : c'est le comportement voulu (refus par défaut).
- **Terminé quand** : tests verts ; `grep -rn "CRON_SECRET" src/` ne renvoie rien.

### 6 — Documentation et vérification finale (≈ 1 h)

- `.env.example` : ajouter `ADMIN_TOKEN=""` avec un commentaire ; préciser que `CRON_SECRET` ne sert plus qu'aux crons.
- `README.md` : procédure de confirmation (l. 111-115) via `/admin` ou `curl -H "Authorization: Bearer $ADMIN_TOKEN"` ; mention du seed dérivé de `data/brvm30-composition.json` (§ mise à jour de la composition, l. 96).
- L'audit reste tel quel (document daté, même règle qu'au Sprint 0).
- **Vérification** : `npm ci`, `npm run lint`, `npm test`, `npm run build`, puis `npm run dev` :
  - chargement de la page d'accueil, bannière sans champ de saisie ;
  - `/admin` s'affiche ;
  - `POST /api/brvm30/sync` deux fois de suite → la seconde renvoie 409 ou 429.
- **Terminé quand** : CI verte sur la PR ; description de la PR avec la liste des points, l'action manuelle `ADMIN_TOKEN` et ce qui reste hors périmètre.

## Hors périmètre (sprints suivants)

| Sujet | Sprint |
|---|---|
| Découpage de `brvm:state` en `brvm:stock:<SYMB>` + `brvm:meta` | 3 |
| Prix nullables dans `StockData`, types partagés front/back (M-11) | 2 |
| Rate limit par profil généralisé, `analytics` désactivé (M-04) | 2 |
| Table de routes unique Express/Vercel, routes cron en local (M-02) | 2 |
| Archivage automatique du PDF et mise à jour de `brvm30-composition.json` à la confirmation | non planifié |

## Effort total estimé

≈ 2,5 jours, conforme à l'estimation de l'audit (2 à 3 jours).
