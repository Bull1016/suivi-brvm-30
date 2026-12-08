# Plan d'action — Sprint 0 « Stabiliser »

> **Source** : [AUDIT_COMPLET_2026-11-30.md](AUDIT_COMPLET_2026-11-30.md), §11 (feuille de route) et constats A-01, B-05, A-06, A-03, B-01.
> **Date** : 30/11/2026 · **Base** : `main` au commit `a6dc8ec`.
> **Livraison** : une PR par point, chacune depuis sa propre branche vers `main`.

## Décisions prises

| Sujet | Décision |
|---|---|
| Avis n°289 (A-03) | Claude télécharge le PDF depuis l'URL de `.env.example` et compare les 30 titres ; l'écart t'est présenté **avant** toute modification. |
| Dossier `agents/` (B-01) | Suppression pure (l'historique Git conserve les fichiers). |
| Protection de `main` (B-05) | Faite **par toi**, à la main, dans GitHub ; Claude n'y touche pas. |
| Découpage | 1 PR par point. |
| `npm audit` en CI (A-06) | Ajouté dans ce sprint, **non bloquant** (`continue-on-error`). |
| Libellé « Avis 191-2026 » (A-03) | Remplacé par la `compositionVersion` renvoyée par l'API (correctif complet). |
| Références à `agents/` dans l'audit | L'audit reste tel quel (document daté ; fichiers dans l'historique Git). |
| `brvm30.pdf` (racine) | Supprimé dans la PR 5 (doublon exact de `docs/avis-191-2026.pdf`). |
| Libellé sans `compositionVersion` | « Composition officielle », sans numéro. |
| Infobulle du lien PDF sans `compositionVersion` | « echec de recuperation de la version » (texte exact fourni). |

## État vérifié dans le code (30/11/2026)

| Point | Constat de l'audit | Vérifié |
|---|---|---|
| A-01 | `PendingComposition` utilisé dans `src/App.tsx:37` mais absent de l'import ligne 4 | ✅ confirmé (le type existe dans `src/types.ts:38`) |
| B-05 | Pas de `.github/workflows` | ✅ confirmé |
| A-06 | 20 vulnérabilités | à remesurer au moment de la PR (pas de `node_modules` dans ce worktree) |
| A-03 | `.env.example` pointe vers l'avis n°289 ; le dépôt sert l'avis 191-2026 | ✅ confirmé : `data/brvm30-composition.json`, `REPOSITORY_COMPOSITION_VERSION`, `BentoMetrics.tsx:25` et `:33` |
| B-01 | `agents/` obsolète ; bloc `.env` du README divergent de `.env.example` | ✅ confirmé : `README.md:83-84` pointe vers d'autres URLs |
| — | `brvm30.pdf` (racine) | **identique octet pour octet** à `docs/avis-191-2026.pdf` ; PDF scanné, sans texte extractible |

## Ordre d'exécution

L'ordre compte : la CI échouerait tant que A-01 n'est pas fusionné.

```
PR 1  A-01  import manquant          ──►  npm run lint vert
PR 2  B-05  workflow CI              ──►  CI verte sur main  ──►  (toi) protection de main
PR 3  A-06  npm audit fix + étape npm audit en CI (non bloquante)
PR 4  A-03  avis n°289               ──►  dépend du résultat de la comparaison
PR 5  B-01  suppression agents/ + README
```

---

### PR 1 — A-01 · Import manquant (≈ 5 min)

- **Branche** : `fix/a01-pending-composition-import`
- **Modification** : `src/App.tsx:4` → `import { StockData, BRVMResponse, PendingComposition } from "./types";`
- **Vérification** : `npm ci`, `npm run lint` (0 erreur), `npm test` (35/35), `npm run build`.
- **Terminé quand** : les trois commandes passent ; PR fusionnée.

### PR 2 — B-05 · Intégration continue (≈ 1 h)

- **Branche** : `ci/b05-github-actions`
- **Modification** : créer `.github/workflows/ci.yml` selon le modèle de l'audit (§9.3 B-05) : déclencheurs `pull_request` et `push`, Node 22 avec cache npm, puis `npm ci` → `npm run lint` → `npm test` → `npm run build`.
- **Note** : l'étape `npm audit` est ajoutée dans la PR 3 (voir ci-dessous), pour que sa première exécution reflète l'état après `npm audit fix`.
- **Vérification** : la CI s'exécute sur la PR elle-même et passe (nécessite PR 1 fusionnée et la branche rebasée dessus).
- **Action manuelle (toi), après fusion et CI verte sur `main`** :
  1. GitHub → dépôt `Bull1016/suivi-brvm-30` → *Settings* → *Branches* (ou *Rules → Rulesets*) → ajouter une règle pour `main` ;
  2. cocher *Require a pull request before merging* ;
  3. cocher *Require status checks to pass* et sélectionner le job `check` (nom du job dans `ci.yml`) ;
  4. enregistrer.
- **Terminé quand** : CI verte sur `main` et règle de protection active.

### PR 3 — A-06 · Vulnérabilités des dépendances (≈ 1 h)

- **Branche** : `chore/a06-npm-audit-fix`
- **Étapes** :
  1. `npm audit` → noter le nombre et la gravité (référence audit : 20, dont 1 critique et 10 hautes) ;
  2. `npm audit fix` (**sans** `--force` : aucune montée de version majeure) ;
  3. vérifier que Vite installé est ≥ 6.4.6 (`npm ls vite`) ;
  4. `npm run lint && npm test && npm run build`, puis `npm run dev` et chargement de la page d'accueil ;
  5. `npm audit` à nouveau → noter ce qui reste dans la description de la PR ;
  6. ajouter à `.github/workflows/ci.yml`, après `npm ci`, une étape `npm audit --audit-level=high` avec `continue-on-error: true` (visible dans la CI, ne fait pas échouer la PR).
- **Hors périmètre** : Vite 7/8 et Express 5 (montées majeures planifiées plus tard, selon l'audit).
- **Terminé quand** : `package-lock.json` mis à jour, étape `npm audit` présente dans la CI, CI verte, vulnérabilités restantes listées dans la PR.

### PR 4 — A-03 · Composition de l'avis n°289 (≈ 1 h, plus si la composition change)

- **Branche** : `data/a03-avis-289`
- **Étape 1 — Récupération** : télécharger
  `https://www.brvm.org/sites/default/files/20261001_-_avis_ndeg289_brvmdg_-_composition_de_lindice_brvm_30.pdf`
  dans le scratchpad (hors dépôt), vérifier l'en-tête `%PDF-`. L'avis 191-2026 étant un scan sans texte, la lecture se fera probablement page par page en image.
- **Étape 2 — Comparaison** : liste des 30 titres de l'avis n°289 vs `data/brvm30-composition.json` → tableau entrants / sortants / inchangés, **présenté à toi avant toute modification**.
- **Étape 3a — Si la composition a changé** : appliquer la procédure §12.2, étape 4, en un seul commit :
  1. archiver le PDF dans `docs/` ;
  2. `data/brvm30-composition.json` (numéro d'avis, date, 30 titres) ;
  3. `REPOSITORY_COMPOSITION_VERSION` dans `lib/brvm/constants.ts` ;
  4. `DEFAULT_BRVM_30_STOCKS` : retirer les sortants, ajouter les entrants avec prix `null`, `dividends: []`, `source: "pending"` (le type `SeedStock` doit d'abord l'accepter — voir A-04) ;
  5. `data/stocks_cache.json` : mêmes entrants/sortants, `compositionVersion` mis à jour, **aucun prix ni dividende inventé** ;
  6. `tests/unit.test.ts` (avis attendu ligne 12 + titre du test de conformité) ;
  7. `npm test`.
- **Étape 3b — Si la composition est identique** : seules les URLs et références de version changent ; pas de modification des données.
- **Étape 4 — Libellé dynamique (dans tous les cas)** :
  1. `src/App.tsx` : conserver `compositionVersion` reçu de `/api/brvm30/stocks` (déjà présent dans `BRVMResponse`, `src/types.ts:54`, mais ignoré aujourd'hui) dans un état ;
  2. le passer à `<BentoMetrics>` (`src/App.tsx:576`) via une nouvelle prop `compositionVersion?: string` ;
  3. `BentoMetrics.tsx:25` et `:33` : remplacer « 191-2026 » par cette prop ; quand elle est absente (champ non renvoyé ou première réponse pas encore reçue), afficher seulement « Composition officielle », sans numéro ; l'infobulle du lien PDF (`title`, ligne 33) devient « echec de recuperation de la version » (le lien n'apparaît qu'une fois `brvm30Url` reçu, donc pas pendant le chargement initial) ;
  4. ajouter un test de composant vérifiant que le numéro affiché vient de la prop ;
  5. `npm run lint && npm test && npm run build`.
- **Après fusion (toi)** : en production, vérifier que la veille (`BRVM_30_AVIS_URL`) ne laisse pas une candidate en attente contradictoire, et déclencher une synchro.
- **Terminé quand** : la composition servie correspond à l'avis le plus récent, test de conformité vert.

### PR 5 — B-01 · Suppression de `agents/` et correction du README (≈ 1 h)

- **Branche** : `docs/b01-cleanup-agents-readme`
- **Modifications** :
  1. `git rm -r agents/` (8 fichiers) ;
  2. `git rm brvm30.pdf` (doublon exact de `docs/avis-191-2026.pdf`, conservé) ;
  3. `README.md:83-84` : aligner le bloc `.env` sur `.env.example`, qui fait foi selon l'audit (valeurs finales selon le résultat de la PR 4).
- **Non modifié** : `AUDIT_COMPLET_2026-11-30.md` garde ses mentions de `agents/` (document daté).
- **Vérification** : `grep -rn "agents/\|brvm30.pdf" --exclude-dir=node_modules --exclude=AUDIT_COMPLET_2026-11-30.md --exclude=SPRINT_0_PLAN.md .` ne renvoie rien.
- **Terminé quand** : PR fusionnée, CI verte.

---

## Récapitulatif des vérifications de fin de sprint

- [ ] `npm run lint` : 0 erreur
- [ ] `npm test` : tous verts
- [ ] `npm run build` : OK
- [ ] CI GitHub Actions verte sur `main`
- [ ] Protection de `main` active (toi)
- [ ] `npm audit` : plus aucune vulnérabilité corrigeable sans montée majeure
- [ ] Composition du dépôt = avis le plus récent publié
- [ ] Libellé de l'avis alimenté par `compositionVersion`
- [ ] Étape `npm audit` (non bloquante) dans la CI
- [ ] `agents/` et `brvm30.pdf` supprimés, README aligné sur `.env.example`
