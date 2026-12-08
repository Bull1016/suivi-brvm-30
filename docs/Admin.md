# Manuel d'administration — page `/admin`

Ce manuel s'adresse à l'administrateur (l'« opérateur ») de Bull Investment Tracker, le site de suivi de l'indice BRVM 30. Il décrit ce que permet la page `/admin`, comment s'en servir et que faire en cas de problème.

La page `/admin` sert à deux choses :

1. **confirmer une nouvelle composition de l'indice** BRVM 30, détectée automatiquement dans un avis officiel de la BRVM ;
2. **compléter l'analyse fondamentale** de chaque titre : comptes saisis à la main, opérations sur titres (fractionnements, attributions gratuites), profil qualitatif rédigé avec l'aide de l'IA, puis contrôle du journal des saisies.

Tout ce qui est enregistré ici est **publié sur le site** (page `/action/<SYMBOLE>` de chaque titre) et **inscrit au journal** du titre.

---

## Sommaire

1. [Accéder à la page](#1-accéder-à-la-page)
2. [Confirmer une nouvelle composition de l'indice](#2-confirmer-une-nouvelle-composition-de-lindice)
3. [Choisir un titre](#3-choisir-un-titre)
4. [Saisir les comptes d'une période](#4-saisir-les-comptes-dune-période)
5. [Enregistrer une opération sur titres](#5-enregistrer-une-opération-sur-titres)
6. [Valider le profil qualitatif proposé par l'IA](#6-valider-le-profil-qualitatif-proposé-par-lia)
7. [Contrôler les détachements de dividende](#7-contrôler-les-détachements-de-dividende)
8. [Consulter le journal des saisies](#8-consulter-le-journal-des-saisies)
9. [Tâches à faire après une mise en production](#9-tâches-à-faire-après-une-mise-en-production)
10. [Messages d'erreur et solutions](#10-messages-derreur-et-solutions)
11. [Règles de sécurité](#11-règles-de-sécurité)

---

## 1. Accéder à la page

- **Adresse** : `https://<domaine du site>/admin`. Aucun lien n'y mène depuis le site public : tapez l'adresse ou gardez-la dans vos favoris.
- **Consulter** la page ne demande rien. **Agir** demande le **jeton opérateur**, saisi dans le champ « Jeton opérateur » en haut de la page. Ce jeton vous est remis par l'équipe technique (c'est la variable `ADMIN_TOKEN` du serveur).
- Le jeton **n'est jamais enregistré** par le navigateur ni par la page : il disparaît dès que vous fermez ou rechargez la page, et il faut alors le saisir de nouveau.
- Tant que le champ est vide, les boutons d'action (« Confirmer », « Enregistrer la période », « Ajouter », « Générer une proposition », « Afficher le journal »…) restent grisés.
- En haut de la page, la ligne « Composition active : avis n°… » indique l'avis BRVM qui définit aujourd'hui les 30 titres suivis.

**Limites d'usage**, appliquées par adresse IP pour bloquer les tentatives de deviner le jeton :

| Action | Limite |
|---|---|
| Confirmer une composition | 5 essais par 15 minutes |
| Toutes les autres actions de la page | 60 requêtes par 15 minutes |
| Générer un profil qualitatif par IA | 10 générations par heure (en plus de la limite ci-dessus) |

Les essais avec un mauvais jeton sont comptés.

---

## 2. Confirmer une nouvelle composition de l'indice

La BRVM révise périodiquement la liste des 30 titres de l'indice. Quand l'équipe technique a renseigné l'adresse du nouvel avis officiel, le site le lit lors de la synchronisation suivante, en extrait la liste des 30 titres et la propose comme **composition candidate**. Rien n'est appliqué automatiquement : **la nouvelle liste ne remplace l'ancienne qu'après votre confirmation**.

### Ce que vous voyez

- **Aucune candidate** : la page affiche « Aucune composition n'est en attente de confirmation. » Il n'y a rien à faire.
- **Une candidate** : un encadré jaune « Candidate — avis n°… du … » présente :
  - les **entrants**, c'est-à-dire les titres qui rejoignent l'indice ;
  - les **sortants**, c'est-à-dire les titres qui le quittent ;
  - le lien **« Contrôler l'avis officiel avant de confirmer »**, qui ouvre l'avis PDF.

### Procédure

1. Ouvrez l'avis officiel avec le lien de l'encadré.
2. Vérifiez **un par un** les entrants et les sortants contre l'avis : la liste a été extraite par une IA et peut contenir une erreur.
3. Si tout est exact, saisissez le jeton opérateur puis cliquez sur **« Confirmer »**.
4. Le message « Composition … activée. » confirme l'opération. La ligne « Composition active » affiche le nouveau numéro d'avis.

### Conséquences de la confirmation

- Les **entrants** apparaissent sur le site sans cours ni dividende (« en attente ») jusqu'à la synchronisation suivante des cotations.
- Les **sortants** disparaissent du site. Leurs cotations et dividendes sont supprimés, mais **leurs données d'analyse fondamentale sont conservées** et réapparaîtront s'ils réintègrent l'indice.
- **Prévenez l'équipe technique** : elle doit aligner le dépôt de code sur la nouvelle composition (archivage de l'avis, fichiers de référence). Sans cette étape, une réinitialisation du site pourrait ramener l'ancienne liste.

### En cas de doute ou d'erreur dans la candidate

Ne confirmez pas. Signalez l'écart à l'équipe technique : la candidate reste en attente sans effet sur le site.

---

## 3. Choisir un titre

La section **« Analyse fondamentale — saisie »** commence par la liste déroulante **« Titre »** : choisissez un des 30 titres de l'indice. La page affiche alors :

- la **grille** du titre (son secteur, par exemple « Services Financiers ») et son **pays** ;
- le formulaire de **saisie des comptes** (§4) ;
- les **opérations sur titres** (§5) ;
- le **profil qualitatif** (§6) ;
- les **détachements à vérifier** (§7) ;
- le **journal des saisies** (§8).

---

## 4. Saisir les comptes d'une période

Le site importe automatiquement de Sika Finance quatre chiffres annuels : chiffre d'affaires, résultat net, bénéfice par action et dividende par action. La saisie manuelle permet de compléter ces chiffres à partir des états financiers publiés par la société et de corriger un chiffre importé.

**Règle d'or : une valeur saisie à la main fait foi.** L'import automatique ne l'écrase jamais.

### 4.1 Choisir la période

- **Période** : choisissez une période existante (par exemple « 2025 — Exercice annuel ») ou **« Nouvelle période… »**.
- Pour une nouvelle période, indiquez l'**Exercice** (l'année) et le **Type de période** :

  | Type | Date de clôture |
  |---|---|
  | Exercice annuel | 31 décembre |
  | 1er semestre | 30 juin |
  | 1er trimestre | 31 mars |
  | 3e trimestre | 30 septembre |
  | 9 mois | 30 septembre |

- Une période **doit être close** : impossible de saisir l'exercice en cours avant sa date de clôture. Les années acceptées vont de 2000 à l'année en cours.

### 4.2 Préciser le périmètre et la source

- **Périmètre** (obligatoire) : **Consolidés** (comptes du groupe) ou **Sociaux** (comptes de la seule société). Les périodes importées de Sika portent la mention « Non précisé (import Sika) » : précisez le périmètre à votre première saisie sur ces périodes. Le bouton « Enregistrer la période » reste grisé tant que le périmètre n'est pas choisi.
- **URL du document source** (facultatif, recommandé) : lien `https://` vers le rapport annuel ou les états financiers utilisés. Elle permet de retrouver l'origine d'un chiffre.

### 4.3 Remplir les montants

Le formulaire dépend de la grille du titre. Il comprend toujours :

- **Compte de résultat** : chiffre d'affaires (« Produit net bancaire (PNB) » pour les banques), coût des ventes, EBITDA, dotations aux amortissements, résultat d'exploitation, résultat financier, résultat avant impôt, résultat net, résultat net part du groupe ;
- **Bilan** : total actif, actif immobilisé, stocks, créances clients, trésorerie, actif circulant, capitaux propres, dettes financières, dettes fournisseurs, passif circulant, total passif (capitaux propres compris) ;
- **Flux de trésorerie** : flux d'exploitation, d'investissement et de financement, investissements (CAPEX) ;
- **Par action** : bénéfice par action, dividende net par action ;
- **Indicateurs propres** à la grille :

  | Grille | Indicateurs propres |
  |---|---|
  | Services Financiers | charges d'exploitation, coût du risque, encours de crédits, dépôts de la clientèle, créances en souffrance, fonds propres réglementaires, ratio de solvabilité (%) |
  | Télécommunications | nombre d'abonnés |
  | Services Publics | créances sur l'État |
  | Consommation de Base | besoin en fonds de roulement (BFR), volumes produits |
  | Consommation Discrétionnaire | BFR |
  | Industriels | BFR |
  | Énergie | BFR, volumes vendus |

**Unités** (indiquées à côté de chaque libellé) :

- les montants sont en **millions de FCFA** (MFCFA) : saisissez `51274` pour 51,274 milliards de FCFA ;
- les montants **par action** sont en **FCFA**, et le dividende est **net** d'impôt (IRVM) ;
- les montants par action se saisissent **tels que publiés à l'époque**, sur le nombre de titres de l'exercice. Le site les ajuste lui-même s'il y a eu depuis un fractionnement ou une attribution gratuite (§5).

**Format** : chiffres avec espaces et virgule décimale acceptés (`1 334 874`, `22,5`, `-1 250,5`). Les lettres, les signes « % » ou « FCFA » sont refusés.

### 4.4 Comprendre les repères affichés

- Badge **« Sika »** : valeur importée de Sika Finance.
- Badge **« Saisie »** : valeur saisie par un opérateur.
- Champ **encadré en bleu** : champ que vous avez modifié et pas encore enregistré.
- Note **« Écart Sika : X (saisie : Y) »** : Sika publie une valeur différente de plus de 1 % de votre saisie. Les deux valeurs sont exprimées sur la même base de titres. Vérifiez votre source : si votre saisie est juste, laissez-la, c'est elle qui est publiée. La note est informative ; elle disparaît quand vous enregistrez une autre valeur dans ce champ ou quand Sika corrige la sienne.

### 4.5 Enregistrer

Cliquez sur **« Enregistrer la période »**. Seuls les champs que vous avez modifiés sont envoyés. Le message indique le nombre de modifications enregistrées (« Aucune modification. » si rien n'a changé).

Cas particuliers :

- **Confirmer une valeur Sika** : retaper la même valeur qu'un champ « Sika » la fait passer en « Saisie » ; elle ne sera plus modifiée par l'import. Pour un montant par action, le site le convertit automatiquement sur la base de titres de l'époque si une opération sur titres a eu lieu depuis.
- **Effacer une saisie** : videz le champ puis enregistrez. La valeur disparaît et l'import Sika peut de nouveau remplir ce champ.
- **Bilan déséquilibré** : si le total actif et le total passif diffèrent de plus de 1 %, l'enregistrement est refusé (« Bilan déséquilibré… »). Corrigez l'un des deux totaux.
- **Saisie en cours et rafraîchissement** : si la page se rafraîchit pendant que vous saisissez (par exemple après l'ajout d'une opération sur titres), vos champs en cours de modification sont conservés.

---

## 5. Enregistrer une opération sur titres

Un **fractionnement** (par exemple 1 action ancienne devient 10 nouvelles) ou une **attribution gratuite** change le nombre de titres. Sans correction, un dividende ou un bénéfice par action ancien n'est pas comparable au cours actuel. Une opération enregistrée ici **ajuste automatiquement, à l'affichage,** tous les montants par action antérieurs à sa date. Les chiffres saisis ne sont pas modifiés.

### Ajouter une opération

1. **Date d'effet** : la **première séance de cotation sur la nouvelle base** (indiquée dans l'avis BRVM).
2. **Facteur** : nombre de titres nouveaux pour un titre ancien.

   | Opération | Facteur |
   |---|---|
   | Fractionnement 10 pour 1 | 10 |
   | Attribution gratuite 1 nouvelle pour 1 ancienne | 2 |
   | Attribution gratuite 1 nouvelle pour 4 anciennes | 1,25 |
   | Regroupement 1 pour 10 | 0,1 |

   Le facteur doit être positif, différent de 1 et au plus égal à 1 000.
3. **Libellé** : description courte (120 caractères au plus), par exemple « Fractionnement 10 pour 1 — avis BRVM n°… ».
4. Cliquez sur **« Ajouter »**. Les champs sont verrouillés pendant l'enregistrement.

Règles :

- **Une opération à venir ne peut pas être enregistrée** : attendez sa date d'effet. Avant cette date, le cours est encore sur l'ancienne base et l'ajustement fausserait les chiffres.
- Une seule opération par titre et par date.

### Supprimer une opération

Cliquez sur l'icône **corbeille** de la ligne. Les ajustements disparaissent aussitôt de l'affichage. Pour corriger une date ou un facteur, supprimez l'opération puis ajoutez-la de nouveau.

---

## 6. Valider le profil qualitatif proposé par l'IA

Le profil qualitatif décrit l'entreprise : date de création, introduction en bourse, activités, position sur le marché, concurrents, avantage concurrentiel, stratégie, dépendances, réglementation, investissements, innovation, gouvernance, risques. Une IA le rédige à partir de recherches sur Internet, **mais rien n'est publié sans votre validation**.

1. Cliquez sur **« Afficher »** pour voir l'état du titre : date de validation du profil publié (ou « aucun ») et proposition en attente éventuelle.
2. Cliquez sur **« Générer une proposition »**. La génération prend quelques secondes et remplace toute proposition en attente. Si l'IA ne trouve pas de source, rien n'est enregistré.
3. **Relisez chaque champ** en ouvrant les sources (icône de lien) : l'IA peut se tromper. Corrigez directement le texte. Un champ laissé vide n'est pas publié.
4. Les **années** (création, introduction en bourse) doivent être des nombres entiers (`1998`) ; une saisie comme `1998,5` ou `vers 1998` est refusée.
5. Dans **« Sources conservées »**, décochez les sources non fiables ou inutiles. Il faut garder au moins une source.
6. Cliquez sur :
   - **« Valider et publier »** pour publier le profil sur la page du titre, en remplacement du profil précédent ;
   - **« Rejeter »** pour supprimer la proposition sans rien publier.

Une proposition non traitée expire au bout de **30 jours**.

---

## 7. Contrôler les détachements de dividende

Le site importe de Sika Finance l'historique des détachements de dividende et vérifie que chaque montant correspond au dividende net publié par ailleurs. La section **« Détachements à vérifier »** liste ceux qui ne correspondent pas, avec leur date, leur montant et le facteur d'ajustement appliqué.

Causes habituelles :

1. **une opération sur titres manque ou est mal datée** : ajoutez-la ou corrigez-la (§5), puis rechargez le titre (bouton « Recharger » de sa fiche sur le site) ;
2. **le montant Sika est brut** (avant impôt) pour un pays dont le taux d'imposition des dividendes n'est pas encore connu du site : signalez-le à l'équipe technique avec une source officielle du taux.

Il n'existe pas de bouton « vérifié » : la liste est recalculée à chaque import. Un détachement dont l'écart est connu et expliqué reste donc affiché. C'est attendu pour **BOAB 2022 et 2023** (écart documenté dans `docs/PLAN_ANALYSE_FONDAMENTALE.md`, §10.4).

« Aucun : chaque montant importé correspond au dividende net de la page cotation. » signifie que tout est rapproché.

---

## 8. Consulter le journal des saisies

Chaque modification faite dans `/admin` (comptes, opérations sur titres, profil qualitatif) est inscrite dans le journal du titre, avec la date (heure UTC), le champ, l'ancienne valeur et la nouvelle.

Cliquez sur **« Afficher le journal »** (jeton requis), puis sur **« Actualiser le journal »** pour le mettre à jour. Le journal conserve les **500 dernières entrées** de chaque titre.

Lecture des champs :

| Champ affiché | Signification |
|---|---|
| `financials.2025.FY.income.netIncome` | résultat net de l'exercice annuel 2025 |
| `financials.2025.FY.income.revenue#source` | valeur Sika confirmée par l'opérateur (passage de « Sika » à « Saisie ») |
| `financials.2025.FY.scope` | périmètre de la période |
| `corporateActions.2026-10-26` | opération sur titres du 26/10/2026 : « Avant » vide (« — ») pour un ajout, « Après » vide pour une suppression |
| `qualitative.pending` | proposition IA générée (`generated`) ou rejetée (`rejected`) |
| `qualitative.identity.…`, `qualitative.strategy.…`, `qualitative.sources`, `qualitative.status` | profil qualitatif publié : champ modifié, sources retenues, validation |

Abréviations de période : `FY` exercice annuel, `H1` 1er semestre, `Q1` 1er trimestre, `Q3` 3e trimestre, `9M` 9 mois.

---

## 9. Tâches à faire après une mise en production

Après le déploiement de l'analyse fondamentale, effectuez une fois les tâches suivantes :

1. **Saisir les opérations sur titres connues** (§5) :
   - **SNTS** : fractionnement 10 pour 1, date d'effet **26/10/2026**, facteur **10** ;
   - **BOAB** : attribution gratuite 1 pour 1 de 2024, facteur **2**. Relevez la date d'effet exacte sur l'avis BRVM.
2. **Recharger SNTS et BOAB** (bouton « Recharger » de leur fiche sur le site), puis contrôler les « Détachements à vérifier » (§7). L'étape est terminée quand SNTS n'en a plus aucun et que BOAB n'a plus que 2022 et 2023.
3. **Préciser le périmètre** (consolidés ou sociaux) des exercices importés de Sika, au fil de vos saisies (§4.2).
4. Transmettre à l'équipe technique l'avis BRVM du fractionnement SNTS, pour archivage.

---

## 10. Messages d'erreur et solutions

| Message | Cause | Que faire |
|---|---|---|
| « Non autorisé. Jeton opérateur invalide. » | Jeton absent ou erroné | Ressaisir le jeton ; s'il a changé, le demander à l'équipe technique |
| « Trop de tentatives. Réessayez dans 15 minutes. » | Plus de 5 confirmations de composition en 15 minutes | Attendre 15 minutes |
| « Trop de requêtes. Réessayez dans quelques minutes. » | Plus de 60 actions en 15 minutes | Attendre quelques minutes |
| « Trop de générations. Réessayez dans une heure. » | Plus de 10 générations IA en une heure | Attendre une heure |
| « Une mise à jour des données est déjà en cours. Réessayez dans quelques instants. » | Une synchronisation automatique écrit en même temps | Réessayer une minute plus tard |
| « Cette composition a été remplacée par une version plus récente. Rechargez les données. » | Une nouvelle candidate a été extraite entre-temps | Recharger la page et contrôler la nouvelle candidate |
| « Composition candidate invalide : … » | La candidate ne compte pas 30 titres valides | Ne pas insister ; prévenir l'équipe technique |
| « La période n'est pas encore close. » | Date de clôture non atteinte | Attendre la clôture de la période |
| « Périmètre invalide : comptes consolidés ou sociaux. » | Périmètre non choisi | Choisir Consolidés ou Sociaux |
| « Montant invalide : … » | Format non reconnu ou nombre démesuré | Corriger la saisie (chiffres, espaces, virgule) |
| « Bilan déséquilibré : … » | Total actif ≠ total passif (plus de 1 %) | Corriger l'un des totaux |
| « L'URL du document doit être en https. » | Lien `http://` ou mal formé | Utiliser un lien `https://` |
| « Date d'effet future : enregistrez l'opération une fois effective. » | Opération pas encore effective | Revenir après la date d'effet |
| « Une opération existe déjà à cette date pour ce titre. » | Doublon | Supprimer l'existante avant de la remplacer |
| « Facteur invalide… » | Facteur nul, négatif, égal à 1 ou supérieur à 1 000 | Corriger le facteur (§5) |
| « Au moins une source doit être conservée. » | Toutes les sources décochées | Garder au moins une source |
| « Le profil est vide. » | Tous les champs du profil sont vides | Compléter au moins un champ |
| « Année invalide (nombre entier attendu) : … » | Année avec décimale ou texte | Saisir une année entière (`1998`) |
| « Aucune proposition sourcée n'a pu être générée… » | L'IA n'a trouvé aucune source | Réessayer plus tard |
| Message terminé par « réf. xxxxxxxx » | Erreur technique inattendue | Transmettre la référence à l'équipe technique |

---

## 11. Règles de sécurité

- **Ne communiquez jamais le jeton opérateur** par courriel, messagerie ou capture d'écran, et ne l'enregistrez pas dans un document partagé. Utilisez un gestionnaire de mots de passe.
- Le jeton opérateur est **différent** du jeton des tâches planifiées (`CRON_SECRET`) : ne les échangez pas.
- En cas de doute sur une fuite du jeton, demandez immédiatement à l'équipe technique d'en générer un nouveau.
- Travaillez sur un poste de confiance, et fermez l'onglet `/admin` après usage : le jeton est alors effacé.
- **Ne publiez que des données vérifiées** dans une source officielle (rapport annuel, avis BRVM). En cas de doute, ne saisissez rien : un champ vide est affiché « non renseigné » sur le site, jamais inventé.
