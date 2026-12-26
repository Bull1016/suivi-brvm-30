# Enrichir la plateforme : comparaison avec Fiducy

> **Date** : 25/12/2026. **Statut** : proposition, rien n'est développé.
> **Méthode** : visite des pages publiques de [fiducy.app](https://fiducy.app/) sans compte, lecture du code de ce dépôt, appels ponctuels à Sika Finance.
> **Non vu** : les écrans de Fiducy réservés aux membres (portefeuille, alertes, assistant Aïda, détail des fondamentaux) et ses applications mobiles. Ce qui en est dit ici vient de leur présentation publique.
> Les identifiants FEAT-xx sont ceux de l'ancien catalogue `agents/Claude/FEATURES.md` (supprimé, lisible dans l'historique Git).

## 1. Conclusion

**Le premier chantier est l'historique des cours.** C'est l'écart qui en explique le plus d'autres : sans série de prix, pas de graphique, de performance sur 1 an, de volatilité, de carte du marché par période ni de comparaison de courbes. L'application ne conserve aujourd'hui que le dernier cours de chaque titre.

La donnée est accessible : Sika fournit les cours quotidiens sur au moins cinq ans, et la page Historiques, que le lot nocturne télécharge déjà pour chaque titre (cycle de 6 jours), contient trois mois de clôtures dont nous ne gardons que le volume moyen.

**Il ne faut pas copier Fiducy en largeur.** Fiducy couvre 48 actions, les obligations, les OPCVM, les clubs d'investissement et la formation. Notre avantage est la profondeur et la transparence sur 30 valeurs : grilles par secteur, provenance de chaque chiffre, simulateur de valorisation ouvert, analyse des BOC. Il faut rendre ce travail plus visible, puis le compléter par les séries de prix.

Ordre recommandé :

1. **Lot 1, gains rapides** : rendement en %, favoris, indices et palmarès du jour, filtres partageables.
2. **Lot 2, historique des cours** : stockage, graphique, performances, risque.
3. **Lot 3, exploiter les fondamentaux** : filtres par ratio, calendrier des dividendes, résumé « En bref ».
4. **Lot 4, usage personnel** : portefeuille local, application installable, alertes.

## 2. Comparaison

| Domaine | Fiducy | Notre application | Écart |
|---|---|---|---|
| Valeurs suivies | 48 actions, obligations, OPCVM | 30 (indice BRVM 30) | Choix assumé |
| Fraîcheur des cours | Toutes les 30 min en séance (annoncé) | Une fois par nuit, plus synchro manuelle | Moyen |
| Indices | Composite, BRVM 30, Prestige, sectoriels | Aucun ; une « variation moyenne » simple des 30 titres | **Fort** |
| Hausses, baisses, volumes du jour | Oui, avec carte du marché | Tri du tableau par variation seulement | **Fort** |
| Graphique de cours | YTD à « tout », moyennes mobiles, Bollinger, MACD, RSI | Aucun | **Fort** |
| Performances | Du jour à 5 ans | Variation du jour | **Fort** |
| Risque | Volatilité, VaR, pire perte | Bêta 1 an | Moyen |
| Filtres | Capitalisation, PER, P/B, EV/EBITDA, rendement, ROE, marge, dette | Secteur, pays, prix, régularité du dividende | **Fort** |
| Dividendes | Tableau annuel, rendement net, date de paiement (5 lignes visibles sans compte) | Régularité sur 5 ans, détachements titre par titre ; pas de vue d'ensemble | Moyen |
| Ratios | Socle commun, commentés en clair | 7 grilles sectorielles, historique et TCAM | **Avance** |
| Valorisation | Pas de simulateur vu | Six méthodes, hypothèses modifiables | **Avance** |
| Traçabilité | Page de méthodologie | Provenance affichée pour chaque valeur | **Avance** |
| Score | Note sur 100, 4 dimensions pondérées | Données préparées, rien d'affiché | Décision à prendre |
| Annonces des sociétés | Liste par valeur, liée au BOC | Analyse IA par bulletin, non reliée aux titres | Moyen |
| Portefeuille, alertes | Oui, avec compte | Aucun | **Fort** |
| Pédagogie | Glossaire, guide, parcours à quiz | Aucune | Moyen |
| Accès | Une partie demande un compte | Tout est ouvert | **Avance** |

### Un point où nous pouvons faire mieux

Sur la fiche SONATEL de Fiducy, le fractionnement 10 pour 1 d'octobre 2026 semble mal répercuté : le P/B passe de 2,29 (2024) à 0,34 (2025), et le dernier dividende affiché est de 1 740 FCFA pour un cours de 4 000 FCFA. Notre table d'opérations sur titres (décision D12) traite ce cas. La fiabilité est un argument à mettre en avant, à condition que les opérations SNTS et BOAB soient bien saisies dans `/admin` en production (non vérifié ici).

## 3. Améliorations proposées

Valeur : ★ à ★★★. Effort : S (petit), M (moyen), L (grand).

### Lot 1 — Gains rapides

> **Réalisé le 25/12/2026** (1.1 à 1.8), sauf le plan du site et l'image d'aperçu de 1.8 : ils exigent l'adresse publique du site, absente du dépôt.

| # | Amélioration | Contenu | Valeur | Effort |
|---|---|---|---|---|
| 1.1 | **Rendement en %** (FEAT-02) | Dernier dividende net ÷ cours : colonne triable, export CSV, comparateur, encart « Top rendement ». Les deux valeurs sont déjà dans la liste des titres. Préciser l'année du dividende. | ★★★ | S |
| 1.2 | **Bandeau des indices** | Composite, BRVM 30, Prestige. Remplace la « variation moyenne », qui n'est pas pondérée et peut contredire l'indice réel. | ★★★ | S |
| 1.3 | **Hausses et baisses du jour** | Trois hausses, trois baisses, nombre de titres en hausse et en baisse. | ★★ | S |
| 1.4 | **Favoris** (FEAT-01) | Étoile et filtre « Mes titres », dans le navigateur, sans compte. | ★★★ | S |
| 1.5 | **Filtres dans l'URL** (FEAT-04) | Lien partageable, bouton retour fonctionnel. | ★★ | S |
| 1.6 | **Date de séance et marché ouvert / fermé** | Afficher « Cours du 24/12 », et non la seule heure de synchro. | ★★ | S |
| 1.7 | **Infobulles de glossaire** | PER, P/B, ROE, flottant, bêta, détachement, là où le terme apparaît. | ★★ | S |
| 1.8 | **Aperçu de partage** | Balises Open Graph, plan du site, description à réécrire (elle ne parle que de Gemini). Un aperçu propre à chaque titre demande un rendu côté serveur : à traiter plus tard. | ★ | S |

**Attention pour 1.2** : les indices figurent sur la page `/marches/aaz` déjà téléchargée, mais certaines variations sectorielles y sont aberrantes (+154,58 % affiché pour Consommation discrétionnaire le 24/12, contre −0,05 % chez Fiducy). Il faut calculer la variation à partir de deux clôtures et ne jamais reprendre cette colonne.

### Lot 2 — Historique des cours (FEAT-06)

> **État au 25/12/2026** : 2.1 à 2.8 développés. La reprise de 5 ans (2.2) n'a pas été lancée : elle écrit dans le Redis de production. Droits : Sika ne publie aucune condition de réutilisation et affiche « Tous droits réservés » ; la republication de l'historique reste une décision du propriétaire.

| # | Amélioration | Contenu | Valeur | Effort |
|---|---|---|---|---|
| 2.1 | **Stockage des clôtures** | Date, clôture et volume, pour les 30 titres et les 3 indices. | ★★★ | M |
| 2.2 | **Reprise de 5 ans** | Script lancé une seule fois par un opérateur. | ★★★ | M |
| 2.3 | **Graphique** sur `/action/<SYMB>` | 1M, 3M, 6M, YTD, 1A, 5A ; volumes et détachements marqués ; tableau équivalent pour l'accessibilité. | ★★★ | M |
| 2.4 | **Performances** | 1 semaine, 1 mois, YTD, 1 an, 5 ans, triables dans le tableau. | ★★★ | S |
| 2.5 | **Risque et liquidité** | Volatilité annualisée, pire perte, part de séances sans échange. | ★★ | S |
| 2.6 | **Comparateur en courbes** | Base 100, avec le BRVM 30 en référence. | ★★ | S |
| 2.7 | **Carte du marché** | Taille = capitalisation, couleur = performance. | ★★ | M |
| 2.8 | **Rendement total** | Cours et dividendes réinvestis. Fiducy l'estime à 14,00 % par an depuis 2009 pour le marché, contre 7,05 % pour l'indice de prix : à la BRVM, ignorer le dividende fausse la lecture. | ★★★ | M |

Je laisse de côté MACD, Bollinger et RSI : sur des titres peu échangés, ces signaux sont fragiles et s'éloignent de notre positionnement fondamental.

### Lot 3 — Exploiter les fondamentaux déjà collectés

> **Réalisé.** Pour 3.7, la position par dimension face à la médiane du secteur remplace un score global. Le P/B et le ROE (3.1, 3.4) attendent la saisie des capitaux propres dans `/admin` : Sika ne les publie pas. Les annonces (3.5) couvrent les seuls bulletins récents déjà analysés.

| # | Amélioration | Contenu | Valeur | Effort |
|---|---|---|---|---|
| 3.1 | **Filtres par ratio** | Capitalisation, PER, P/B, ROE, marge, rendement, complétude. Une valeur absente est exclue avec un compteur visible, jamais traitée comme 0. | ★★★ | M |
| 3.2 | **Calendrier des dividendes** (FEAT-07) | Vue des 30 titres : détachement, paiement, montant net, rendement. Les événements sont déjà stockés par titre. | ★★★ | M |
| 3.3 | **« En bref »** | Deux ou trois phrases en tête de fiche, produites par des règles à partir des ratios et, si le secteur compte au moins 3 titres, de sa médiane. Sans IA. | ★★★ | M |
| 3.4 | **Ratios situés** | Position par rapport au secteur pour tous les ratios (aujourd'hui PER et bêta) ; masquée si le secteur compte moins de 3 titres. | ★★ | S |
| 3.5 | **Annonces par titre** | Rattacher aux fiches les avis cités dans les BOC. | ★★ | L |
| 3.6 | **Page de méthodologie** | Sources, règles d'ajustement, limites. L'essentiel est déjà écrit dans `docs/`. | ★★ | S |
| 3.7 | **Score** | Voir la décision n° 2 au §6. | ★★ | M |

### Complément — Simulateur de placement

> **Réalisé** (demande du 26/12/2026), d'après la page publique d'explication de Fiducy : rejeu d'un placement sur les cours passés, puis scénarios de 1 à 3 ans. L'historique de cinq ans, contre 25 annoncés par Fiducy, ne permet pas de durées plus longues.

### Lot 4 — Usage personnel

| # | Amélioration | Contenu | Valeur | Effort |
|---|---|---|---|---|
| 4.1 | **Portefeuille local** (FEAT-05) | Quantité et prix de revient saisis à la main ou par CSV : plus-value, dividendes attendus, répartition. Reste dans le navigateur, avec export et import. | ★★★ | M |
| 4.2 | **Application installable** (FEAT-09) | Dernier état lisible hors connexion, avec sa date. | ★★ | M |
| 4.3 | **Canal Telegram public** (FEAT-08) | Résumé quotidien et détachements à venir. Sans compte ni donnée personnelle. | ★★ | M |
| 4.4 | **Alertes personnelles** | Seuil de cours, détachement. Demande des comptes ou des abonnements. | ★★ | L |
| 4.5 | **Questions sur les BOC** (FEAT-10) | Réponses tirées des seules analyses en cache, source citée. | ★ | L |

## 4. À ne pas reprendre

- **Synchronisation avec les SGI** : elle suppose de manipuler les identifiants boursiers des utilisateurs. Risque sans commune mesure avec le bénéfice ; l'import CSV suffit.
- **Obligations, OPCVM, carnet d'ordres** : autres données, autre produit.
- **Clubs, API commerciale, parcours certifiant, applications natives** : coût d'exploitation élevé, sans lien avec le suivi du BRVM 30.
- **Boutons flottants** : sur Fiducy, les boutons WhatsApp et Telegram recouvrent les boutons d'action de l'accueil à 1024 px de large.

## 5. Faisabilité technique

### Historique : ce qui a été vérifié le 25/12/2026

- La page Historiques de Sika liste 64 séances (28/09 au 24/12/2026), pour les titres comme pour `BRVMC` et `BRVM30`. `parseHistoryPage` n'en garde que le volume moyen.
- Le formulaire public de cette page (`POST /api/general/GetHistos`) renvoie des séances quotidiennes d'octobre 2021 pour BOAB. Il refuse plus de 3 mois par demande.
- Les cours paraissent ajustés : SNTS ressort à 4 280 FCFA le 19/10/2026, avant son fractionnement du 26/10. **Il ne faut donc pas leur appliquer D12 une seconde fois**, et il faudra recharger la série d'un titre après chaque nouvelle opération.
- Le BRVM 30 démarre à 100 le 02/01/2023 : pas de performance à 5 ans pour cet indice.
- Volume de la reprise : environ 20 demandes par titre sur 5 ans, soit près de 600 pour les 30 titres. À espacer, et à lancer hors des fonctions Vercel.

### Contraintes du projet

| Contrainte | Conséquence |
|---|---|
| **12 fonctions Vercel sur 12 utilisées** (limite du plan Hobby, notée dans le README) | Aucun nouveau fichier dans `api/`. Étendre une route existante par paramètre, comme `?view=peers`, ou regrouper des routes avant le lot 2. |
| Lot nocturne de 5 titres, cycle de 6 jours | La clôture du jour vient de la synchro des cotations ; la page Historiques comble les trous. |
| Date des cours | La synchro tourne à 01:00 UTC : enregistrer la date de séance, pas celle de l'exécution. |
| Écriture Redis | Une clé d'historique par titre, via `store.ts` et son verrou. Ne pas grossir la clé lue pour chaque liste. |
| Filtres par ratio | `fundamentalSnapshots()` sait déjà rassembler les 30 titres, mais en les lisant l'un après l'autre : précalculer un résumé ou le mettre en cache. |
| CSP stricte | Graphiques en SVG dans le code, sans script externe. |

### Dépendance à Sika et droits

Les lots 2 et 3 augmentent notre dépendance à une seule source non contractuelle. Le `robots.txt` de Sika n'interdit pas ces pages, mais cela ne vaut pas autorisation : **les conditions d'utilisation de Sika et les règles de diffusion des données de la BRVM sont à vérifier avant de stocker et republier cinq ans de cours.** Je ne les ai pas examinées.

## 6. Décisions à prendre

1. **Historique** : valider Sika comme source, après vérification des droits. *Recommandation : oui, en commençant par les trois mois déjà téléchargés.*
2. **Score** : le plan fondamental l'a exclu de la V1. *Recommandation : afficher d'abord la position par dimension (rentabilité, solidité, valorisation, croissance) face au secteur, sans note globale ni mention « Favorable ».* Les secteurs sont trop petits pour un classement fiable (1 titre en Services Publics, 2 en Énergie et en Industriels, 15 en Services Financiers), et une note se lit comme un conseil.
3. **Périmètre** : rester à 30 valeurs ou passer à toute la cote. *Recommandation : rester à 30 jusqu'à la fin du lot 3.*
4. **Comptes utilisateurs** : *recommandation : pas avant le lot 4.* Favoris et portefeuille fonctionnent sans compte, donc sans données personnelles à protéger.

## 7. Skills utiles

Le catalogue skills.sh a été interrogé sur les graphiques, l'analyse financière, la visualisation, le référencement et les applications installables. Seul le nombre d'installations a été relevé, pas le contenu des skills.

- **Déjà disponibles, suffisants pour les lots 1 à 3** : `dataviz` (graphiques), `accessibility`, `vercel-react-best-practices`, `vitest`, `web-design-guidelines`.
- **Option pour 1.8** : [`addyosmani/web-quality-skills@seo`](https://skills.sh/addyosmani/web-quality-skills/seo), 65 300 installations.
- **Option pour 4.2** : [`alinaqi/maggy@pwa-development`](https://skills.sh/alinaqi/maggy/pwa-development), 5 500 installations ; auteur à vérifier avant usage.
- **Écartés** : les skills de graphiques boursiers (moins de 1 000 installations, ou liés aux composants Syncfusion) et ceux d'analyse financière, sans lien avec nos grilles BRVM.

## 8. Pages de Fiducy consultées

[Accueil](https://fiducy.app/) · [Résumé](https://fiducy.app/resume-brvm) · [Screener](https://fiducy.app/screener) · [Palmarès](https://fiducy.app/palmares) · [Indices](https://fiducy.app/indices) · [Dividendes](https://fiducy.app/dividendes) · [Fiche SNTS](https://fiducy.app/analyse/SNTS) · [Comparateur](https://fiducy.app/comparaison) · [Rendement total](https://fiducy.app/rendement-total-brvm) · [Méthodologie](https://fiducy.app/methodologie-fondamentaux) · [Glossaire](https://fiducy.app/glossaire) · [Campus](https://fiducy.app/campus) · [Épargne](https://fiducy.app/outils/epargne)
