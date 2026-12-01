# Plan d'action — Sprint 3 : Qualité produit

> **Source** : [AUDIT_COMPLET_2026-11-30.md](AUDIT_COMPLET_2026-11-30.md), §11 « Sprint 3 — Qualité produit ».
> **Rédigé le** : 01/12/2026, à partir du code de `main` au commit `5b8322a` (Sprints 0, 1 et 2 fusionnés, PR #22 à #29).
> **Décisions** : toutes les options ci-dessous ont été validées avec le responsable du projet le 01/12/2026. Aucune n'est une supposition.

## 1. Périmètre et décisions

| Réf. | Constat | Décision retenue |
|---|---|---|
| [M-10](AUDIT_COMPLET_2026-11-30.md#m-10--pas-den-têtes-de-sécurité) | Aucun en-tête de sécurité | `helmet` dans Express + bloc `headers` dans `vercel.json`, **maintenus séparément**. **Google Fonts conservé** (autorisé dans la CSP). CSP **appliquée directement** (pas de période Report-Only). |
| Découpage de `brvm:state` | Un seul document Redis réécrit en entier | `brvm:meta` + une clé par titre `brvm:stock:<SYMB>` ; **verrou par titre** pour les dividendes ; migration automatique au premier accès, puis **suppression** de `brvm:state`. |
| [M-12](AUDIT_COMPLET_2026-11-30.md#m-12--cadence-de-synchro-des-dividendes) | Lot de 2 titres/jour, cycle de 15 jours | Lot de **5 titres** (cycle de 6 jours) **et** priorité aux titres **sans historique de dividendes** (règle précisée le 01/12/2026 pendant le sprint : un titre `pending` qui a déjà son historique n'est plus prioritaire, sinon il reprendrait une place du lot chaque nuit). |
| [M-06](AUDIT_COMPLET_2026-11-30.md#m-06--descriptions-dentreprise-susceptibles-dêtre-inventées) | Descriptions IA sans source | Gemini **avec Google Search**, sources affichées sous la description. **Pas de source = pas de description** (rien n'est enregistré). **Seed `company_descriptions.json` supprimé** (fichier et lecture). Anciennes descriptions en cache **invalidées au déploiement**. |
| FEAT-11 | Export CSV | **Vue filtrée et triée**, colonnes du tableau, séparateur `;`, BOM UTF-8. |
| FEAT-11 | Mode sombre | Suit le **réglage du système** par défaut ; bouton dans l'en-tête pour forcer clair/sombre, choix gardé en `localStorage`. |
| FEAT-11 | Comparateur 2–3 titres | Ajout **depuis le tiroir de détail** ; sélection **en mémoire seulement** (perdue au rechargement). |

**Livraison** : une seule branche et **une seule PR** pour tout le sprint, **un commit par tâche** (comme le Sprint 2).
**Tests** : chaque tâche livre ses propres tests. La CI existante (`lint`, `test`, `build`) doit rester verte à chaque commit.

### Hors périmètre
- M-09 (polling), M-07 (téléchargement de l'avis) : non planifiés par l'audit dans un sprint, non traités ici.
- Autres fonctionnalités du catalogue (FEAT-01 à FEAT-10, FEAT-12, et les autres « petits plus » de FEAT-11 : pastille marché ouvert, infobulles).
- Auto-hébergement des polices (B-07) : écarté, Google Fonts conservé.
- Montées de version majeures (Vite, Express 5).

## 2. Conditions d'entrée (vérifiées le 01/12/2026)

- [x] Sprints 0, 1 et 2 fusionnés sur `main` (PR #22 à #29).
- [x] CI `.github/workflows/ci.yml` active (lint, test, build ; `npm audit` non bloquant).
- [x] Verrou d'état unique atomique (`withStateLock`, Redis `SET NX` + jeton, équivalent mémoire) — base du découpage.
- [x] `lastUpdated` fiable (M-01) : `processStockDividends` ne touche la date que si `touchedAt` est fourni.
- [x] Caches IA avec TTL 30 j et script `npm run cache:purge` (M-05) — réutilisé pour M-06.
- [ ] À faire au démarrage : `npm ci`, puis vérifier que `npm run lint`, `npm test` et `npm run build` passent sur la branche avant le premier commit.

## 3. Ordre d'exécution

```
1. M-10 En-têtes ─────────────────────────────────────────────┐
2. Découpage brvm:state ─► 3. M-12 Cadence dividendes ─────────┤
4. M-06 Descriptions sourcées ─────────────────────────────────┼─► 8. Docs + vérification finale
5. Mode sombre (jetons de couleur) ─► 6. Export CSV ─► 7. Comparateur ┘
```

Justification :
- M-10 en premier : il fixe la CSP que toutes les tâches suivantes doivent respecter (ex. liens de sources M-06).
- M-12 s'appuie sur la nouvelle API de stockage par titre (verrou par titre), donc après le découpage.
- Le mode sombre introduit des jetons de couleur ; l'export CSV et le comparateur ajoutent de l'UI qui les utilise directement.

---

## 4. Tâches détaillées

### Tâche 1 — M-10 : en-têtes de sécurité

**Constat vérifié** : ni `server.ts` ni `vercel.json` ne posent d'en-tête de sécurité. Ressources externes chargées : Google Fonts (`index.html`, lignes 9–11). `@vercel/analytics` et `@vercel/speed-insights` sont utilisés. Plusieurs liens `target="_blank"` (`AdminPage`, `CompositionUpdateBanner`, `StockDetailDrawer` ×2, `BulletinsSidebar`).

**Étapes**
1. Ajouter `helmet` aux dépendances ; l'appliquer dans `server.ts` **en production uniquement pour la CSP** (le middleware Vite de dev a besoin de scripts inline et du WebSocket HMR), les autres en-têtes en dev comme en prod.
2. Politique CSP (identique des deux côtés) :
   - `default-src 'self'` ; `script-src 'self'` ; `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com` (`motion` pose des styles inline) ;
   - `font-src 'self' https://fonts.gstatic.com` ; `img-src 'self' data:` ; `connect-src 'self'` ;
   - `object-src 'none'` ; `base-uri 'self'` ; `form-action 'self'` ; `frame-ancestors 'none'`.
3. Autres en-têtes : `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy` (caméra, micro, géolocalisation désactivés), `Strict-Transport-Security` (prod).
4. `vercel.json` : bloc `headers` sur `/(.*)` avec les mêmes valeurs.
5. Vérifier que chaque lien `target="_blank"` porte `rel="noopener noreferrer"` (et l'imposer aux liens de sources de la tâche 4).

**Tests**
- Express (production simulée) : `GET /` et `GET /api/brvm30/stocks` renvoient la CSP et les autres en-têtes.
- `vercel.json` : test qui lit le fichier et vérifie la présence de chaque en-tête et de chaque directive CSP listée ci-dessus.

**Vérification manuelle** : `npm run build && npm start`, console du navigateur sans violation CSP (polices, analytics, drapeaux, Markdown des BOC). Puis **preview Vercel** : vérifier qu'Analytics et Speed Insights passent bien par des URL de même origine (`/_vercel/...`) ; sinon, ajouter l'origine exacte constatée à `script-src` / `connect-src` avant fusion.

**Fini quand** : en-têtes présents en local (prod) et sur la preview Vercel, aucune violation CSP dans la console.

---

### Tâche 2 — Découpage de `brvm:state` en clés par titre

**Constat vérifié** : `lib/brvm/store.ts` lit et réécrit tout `brvm:state` à chaque écriture ; toutes les écritures passent par le verrou unique `brvm:syncing` (`withStateLock`). Écrivains : synchro des cotations, synchro des dividendes (un titre ou un lot), veille et confirmation de composition, réparation à la lecture (`getState`).

**Modèle cible (Redis)**

| Clé | Type | Contenu | Écrit par |
|---|---|---|---|
| `brvm:meta` | JSON | `compositionVersion`, liste de composition (symbole, nom, pays, secteur), `lastSync`, champs de contrôle de composition (`lastAnalyzedAvisUrl`, `lastCompositionCheckUrl/At`, `lastUnchangedAvisUrl`, `pendingComposition`) | cotations, composition (verrou global) |
| `brvm:stock:<SYMB>` | hash, champ `quote` | `currentPrice`, `high`, `low`, `variation`, `sector`, `lastUpdated`, `source` | cotations (verrou global) |
| `brvm:stock:<SYMB>` | hash, champ `dividends` | historique + date de mise à jour | dividendes (**verrou par titre**) |
| `brvm:lock:stock:<SYMB>` | string | verrou par titre (`SET NX` + jeton, TTL 90 s) | dividendes |

- Les deux champs étant écrits séparément (`HSET` d'un seul champ), une synchro de cotations et une synchro de dividendes du même titre ne s'écrasent plus.
- `streak`, `dividendStatus` et `latestDividend` sont **recalculés à la lecture** par `processStockDividends` (sans `touchedAt`, donc sans toucher `lastUpdated`) : ils dépendent de la date du jour, ce calcul à la lecture est plus juste qu'aujourd'hui.
- La lecture parcourt la **liste de composition de `brvm:meta`** : une clé de titre orpheline (titre sorti) est ignorée, puis supprimée à la confirmation de composition.
- Lecture en **deux** allers-retours : `GET brvm:meta` (qui donne la liste des titres), puis un `pipeline` Upstash de 30 `HGETALL`.
- Le verrou global `brvm:syncing` et `isSyncing()` restent inchangés (cotations, composition, maintenance, migration).
- Sans Redis : même structure en mémoire, verrou par titre en mémoire.

**Étapes**
1. `store.ts` : nouvelles fonctions `getState()` (assemble `BrvmState` à partir de `meta` + titres, **signature inchangée** pour les lecteurs), `saveQuotes(meta, quotes)` (verrou global requis), `saveStockDividends(symbol, dividends)` (verrou par titre requis), `saveMeta(meta)`, `withStockLock(symbol, fn)`.
2. Migration au premier accès : si `brvm:meta` est absente et `brvm:state` présente → sous verrou global, écrire les 30 `brvm:stock:<SYMB>` depuis l'ancien document, **puis `brvm:meta` en dernier** (marqueur de fin), vérifier la relecture, puis **`DEL brvm:state`**. Une migration interrompue ne laisse pas de `brvm:meta` : aucun lecteur ne voit d'état partiel (il reçoit l'ancien document calculé, sans écriture) et l'accès suivant recommence la migration. Si `brvm:state` est aussi absente → amorçage depuis le seed (comportement actuel de `loadSeedState`).
3. Adapter les écrivains :
   - `runQuotationSync` → `saveQuotes` (n'écrit que les champs `quote` et `lastSync`) ;
   - `syncDividendsForSymbol` / `syncDividendsBatch` → `withStockLock` + `saveStockDividends`, **plus de verrou global** ;
   - `updateCompositionControl` → `saveMeta` ;
   - `activateCandidate` (confirmation) → nouvelle `meta`, champs `quote` `pending` pour les entrants, suppression des clés des sortants, dividendes des titres conservés intacts ;
   - réparation / réconciliation (`repairState`, `reconcileState`) → écrit `meta` et les titres concernés.
4. `saveState` (écriture du document complet) est supprimée une fois tous les appelants migrés ; garder la règle « écriture uniquement sous verrou » (erreur si appelée hors verrou).
5. `scripts/purge-cache.ts` : aucune clé d'état n'y est ajoutée (l'état n'est pas un cache).

**Tests**
- Migration : ancien `brvm:state` → `meta` + 30 titres identiques à la lecture, `brvm:state` supprimée ; migration non rejouée au second accès.
- Migration interrompue avant `brvm:meta` → pas d'état partiel, `brvm:state` conservée, migration reprise à l'accès suivant ; lecteur concurrent pendant la migration → ancien document servi sans écriture.
- Titre retiré pendant une synchro de ses dividendes → l'écriture est ignorée (le titre n'est plus dans la composition) et sa clé n'est pas recréée ; la confirmation supprime la clé sous le verrou du titre.
- Concurrence : synchro de cotations et synchro de dividendes du même titre en parallèle → prix **et** dividendes conservés.
- Deux synchros de dividendes de titres différents en parallèle → les deux conservées, sans attente l'une de l'autre.
- Confirmation de composition : sortants supprimés, entrants `pending` sans prix ni dividende, dividendes des conservés intacts.
- Clé orpheline ignorée à la lecture.
- Les tests existants (`state-lock`, `composition-watch`, `unit`, `nullable-market-data`, `routes`) passent sans modification de leurs attentes.

**Action manuelle après déploiement** : vérifier dans la console Upstash que `brvm:meta` et 30 clés `brvm:stock:*` existent et que `brvm:state` a disparu.

**Fini quand** : plus aucune écriture du document complet ; tests verts.

---

### Tâche 3 — M-12 : cadence de synchro des dividendes

**Constat vérifié** : `lib/brvm/routes.ts:104` appelle `syncDividendsBatch(2)` ; sélection purement par curseur. `fetchHtmlWithTimeout` a un délai de 15 s par page : 5 titres × 15 s dépasseraient la limite de 60 s de la fonction Vercel dans le pire cas.

**Étapes**
1. Lot de **5** titres (`syncDividendsBatch(5)`).
2. Sélection :
   1. d'abord les titres sans historique (`dividends` vide), `pending` ou non, dans l'ordre de la composition ;
   2. puis compléter le lot à partir du curseur, sans doublon ;
   3. le curseur n'avance que du nombre de titres pris dans la séquence du curseur.
3. Budget de temps : arrêter de scraper un nouveau titre dès que **40 s** sont écoulées depuis le début du lot (le dernier scraping peut durer jusqu'à son délai de 15 s, il reste donc le temps d'enregistrer et de répondre sous 60 s) ; les titres non traités le seront au prochain passage. *(45 s dans la première version du plan, abaissé pendant le sprint.)*
4. Chaque titre est enregistré dès qu'il est scrapé (verrou par titre de la tâche 2), pas à la fin du lot.
5. Mettre à jour le README (cadence : cycle complet en 6 jours au plus).

**Tests**
- 3 titres sans dividendes + curseur à 10 → lot = les 3 titres prioritaires + 2 titres depuis l'indice 10 ; curseur → 12.
- Aucun titre prioritaire → 5 titres depuis le curseur.
- Budget de temps dépassé (horloge simulée) → lot interrompu, titres déjà scrapés enregistrés.
- Échec de scraping d'un titre → les autres sont enregistrés.

**Fini quand** : le cron traite 5 titres, prioritaires d'abord, sans dépasser 60 s.

---

### Tâche 4 — M-06 : descriptions d'entreprise sourcées

**Constat vérifié** : `generateCompanyDescription` (`lib/brvm/gemini.ts:22`) appelle Gemini sans outil, avec un schéma JSON. Le repli générique renvoie `success: true, source: "fallback"` avec un texte affirmatif (« entreprise majeure… »). Le seed contient 8 descriptions, dont `SDCC.ci` et `BICC.ci` hors de la composition 289-2026. L'UI affiche déjà « Généré par IA — peut contenir des erreurs » (`StockDetailDrawer.tsx:325`).

**Étapes**
1. `gemini.ts` : appel avec `tools: [{ googleSearch: {} }]` et **réponse en texte** (même méthode que `analyzeBulletinWithGemini` : le mode JSON n'est pas utilisé avec l'outil de recherche). Prompt : décrire uniquement ce que les sources trouvées confirment, sans chiffres ni dates non sourcés. Extraire les sources de `groundingMetadata.groundingChunks`. Renvoyer `{ description, sources }`.
2. **Aucune source → `null`** : rien n'est mis en cache.
3. Cache : nouveau format `{ description, sources, generatedAt }` sous un **nouveau préfixe de clé** (ex. `brvm:description:v2:<SYMB.pays>`), TTL 30 j inchangé. Les anciennes clés `brvm:description:*` ne sont plus lues ; `npm run cache:purge` les supprime (nouvelle option, ex. `--legacy-descriptions`).
4. Repli : supprimer le texte générique. Réponse `200` avec `success: true, description: null, sources: [], source: "none"` ; l'UI affiche déjà « Aucune description disponible pour cette entreprise. »
5. **Supprimer** `data/company_descriptions.json` et sa lecture dans `store.ts` (`loadSeedDescriptions`, `seedDescriptions` et la réinscription en cache dans `getDescription`). `vercel.json` `includeFiles: "data/**"` reste nécessaire pour les autres fichiers de `data/`.
6. UI (`StockDetailDrawer`, `useCompanyDescription`) : afficher la liste des sources (titre + lien, `target="_blank" rel="noopener noreferrer"`) sous la description, et la mention IA existante.
7. Types partagés : `CompanyDescription { description; sources: BulletinSource[]; generatedAt }` dans `lib/brvm/types.ts` (réutilise `BulletinSource`).

**Tests**
- Gemini simulé avec sources → description + sources renvoyées et mises en cache sous la clé v2.
- Gemini simulé sans source → `description: null`, rien en cache.
- Gemini indisponible (pas de clé) → `description: null`, `source: "none"`.
- Ancienne clé `brvm:description:SNTS.sn` présente → ignorée.
- Composant : sources affichées avec `rel="noopener noreferrer"` ; message « Aucune description disponible » si `null`.

**Action manuelle après déploiement** : `npm run cache:purge -- --legacy-descriptions` avec les variables Upstash de production.

**Fini quand** : plus aucune description affichée sans source.

---

### Tâche 5 — Mode sombre (FEAT-11)

**Constat vérifié** : les couleurs sont en dur dans les classes Tailwind (208 occurrences de `#141414` dans `src/`, plus `#e4e3e0` et d'autres) ; `src/index.css` pose `color` et `background` sur `:root`.

**Étapes**
1. Jetons de couleur sémantiques dans `src/index.css` (`@theme` de Tailwind v4) : fond, surface, texte, bordure, ombre, accents de statut. Valeurs claires = couleurs actuelles (aucun changement visuel en mode clair).
2. Variante `dark` pilotée par une classe sur `<html>` (`@custom-variant dark`), valeurs sombres des jetons sous `.dark`.
3. Remplacer les couleurs en dur par les jetons dans tous les composants (commit mécanique, relu écran par écran).
4. Hook `useTheme` : mode `system` par défaut (`prefers-color-scheme`, suivi en direct) ; bouton dans `Header` qui force `light` / `dark` ; choix enregistré dans `localStorage` (`brvm:theme`).
5. Script inline dans `index.html` pour appliquer le thème avant le premier rendu (évite le flash) — **incompatible avec `script-src 'self'`** de la tâche 1 : le mettre dans un petit fichier `public/theme-init.js` chargé en `<script src>` (même origine).
6. Contraste : vérifier les paires texte/fond en sombre (≥ 4,5:1), y compris badges de statut de dividendes et Markdown des BOC.

**Tests**
- `useTheme` : système sombre → classe `dark` ; bouton → forcé et enregistré ; valeur `localStorage` relue au montage ; retour au mode système.
- Test de rendu du bouton (libellé accessible, `aria-pressed` ou équivalent).

**Fini quand** : toutes les vues (tableau, cartes mobile, tiroir, BOC, admin, bannière) lisibles dans les deux thèmes ; aucune couleur en dur restante (`grep "#141414" src` vide, hors jetons).

---

### Tâche 6 — Export CSV (FEAT-11)

**Constat vérifié** : `useStockFilters` (`src/hooks/useStockFilters.ts`) produit la liste filtrée et triée affichée.

**Étapes**
1. Utilitaire pur `src/utils/csv.ts` : `stocksToCsv(stocks)` → colonnes du tableau (symbole, nom, pays, secteur, cours, haut, bas, variation, dernier dividende, statut dividende, série, dernière mise à jour), séparateur `;`, nombres au format français (virgule décimale), valeurs `null` → cellule vide, échappement des guillemets et des `;`, fins de ligne `\r\n`, **BOM UTF-8** en tête.
2. Bouton « Exporter CSV » près des filtres : exporte **la vue filtrée et triée** ; nom de fichier `brvm30_AAAA-MM-JJ.csv`.
3. Téléchargement par `Blob` + `URL.createObjectURL` (compatible CSP).

**Tests**
- `stocksToCsv` : BOM, en-têtes, séparateur, virgule décimale, `null` vide, échappement d'un nom contenant `;` ou `"`.
- Le bouton exporte exactement les titres affichés après filtre.

**Fini quand** : le fichier s'ouvre correctement dans Excel (français) et LibreOffice.

---

### Tâche 7 — Comparateur 2–3 titres (FEAT-11)

**Étapes**
1. Hook `useComparison` : sélection **en mémoire** (state React, pas de `localStorage`), **3 titres au maximum**, ajout / retrait.
2. `StockDetailDrawer` : bouton « Ajouter au comparateur » / « Retirer du comparateur » ; désactivé avec message quand 3 titres sont déjà sélectionnés.
3. Barre de comparaison visible dès qu'au moins 1 titre est sélectionné : titres choisis, retrait individuel, bouton « Comparer » actif à partir de **2** titres.
4. Panneau `ComparisonPanel` : titres en colonnes, lignes = cours, variation, haut, bas, secteur, pays, dernier dividende, statut dividende, série ; valeurs `null` → « — ». Accessibilité alignée sur le tiroir : piège à focus, `Escape`, tableau sémantique.
5. Responsive : défilement horizontal sur mobile.

**Tests**
- `useComparison` : ajout, retrait, plafond à 3, pas de doublon.
- Composant : bouton du tiroir désactivé à 3 ; panneau affiche les bonnes valeurs, « — » pour `null`, fermeture par `Escape`.

**Fini quand** : comparaison de 2 et de 3 titres utilisable au clavier, sur desktop et mobile.

---

### Tâche 8 — Documentation et vérification finale

1. README : modèle de données Redis (`brvm:meta`, `brvm:stock:*`), cadence des dividendes, descriptions sourcées, en-têtes de sécurité, nouvelles fonctionnalités, commande de purge des anciennes descriptions.
2. L'audit reste tel quel (document daté, même règle qu'aux sprints précédents).
3. Vérification : `npm ci`, `npm run lint`, `npm test`, `npm run build`, puis `npm run build && npm start` :
   - console sans violation CSP ;
   - thème système / clair / sombre ;
   - export CSV après filtre ;
   - comparaison de 3 titres ;
   - description avec sources (si `GEMINI_API_KEY` disponible en local), sinon « Aucune description disponible ».
4. Description de la PR : liste des points, **actions manuelles post-déploiement** (contrôle Upstash après migration, `cache:purge` des anciennes descriptions, contrôle CSP sur la preview), et ce qui reste hors périmètre.

## 5. Actions manuelles (récapitulatif)

| Quand | Action |
|---|---|
| Avant fusion | Preview Vercel : console sans violation CSP (Analytics, Speed Insights, polices). |
| Après déploiement | Upstash : `brvm:meta` + 30 `brvm:stock:*` présentes, `brvm:state` supprimée. |
| Après déploiement | `npm run cache:purge -- --legacy-descriptions` avec les identifiants Upstash de production. |

## 6. Risques

| Risque | Parade |
|---|---|
| Migration interrompue (fonction coupée à 60 s) | Migration sous verrou global ; `brvm:state` supprimée **seulement après** relecture réussie de la nouvelle structure ; rejouable. |
| CSP qui bloque Analytics / Speed Insights en prod | Contrôle sur la preview Vercel avant fusion (tâche 1). |
| Google Search ne renvoie pas de source pour un petit émetteur | Comportement voulu : « Aucune description disponible ». |
| Diff très large du mode sombre | Commit mécanique séparé, sans changement visuel en mode clair ; relecture écran par écran. |

## 7. Effort estimé

| Tâche | Estimation |
|---|---|
| 1. M-10 | ½ j |
| 2. Découpage `brvm:state` | 1,5 j |
| 3. M-12 | ½ j |
| 4. M-06 | 1 j |
| 5. Mode sombre | 1 j |
| 6. Export CSV | ½ j |
| 7. Comparateur | 1 j |
| 8. Docs + vérification | ½ j |
| **Total** | **≈ 6,5 jours** |

L'audit ne donne pas d'estimation pour ce sprint ; ces chiffres sont indicatifs.
