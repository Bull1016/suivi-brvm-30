# Bull Investment Tracker — Suivi de l'Indice BRVM 30

**Bull Investment Tracker** est une application web moderne conçue pour suivre et analyser les performances des 30 entreprises de l'indice officiel **BRVM 30** (conformément à l'**Avis BRVM n°289-2026** du 1er octobre 2026, disponible dans `docs/avis-289-2026.pdf`). L'interface adopte un style néobrutaliste à fort contraste et intègre des fonctionnalités d'analyse financière automatisée par intelligence artificielle.

---

## Fonctionnalités

### Suivi des Cotations (BRVM 30)
- Récupération et synchronisation des cours et variations via scraping structuré (**Cheerio**) de **Sika Finance**.
- Composition officielle de 30 titres alignée sur l'**Avis n°289-2026** (30 symboles réconciliés, source de référence dans `data/brvm30-composition.json`).
- Tableau filtrable, responsive et triable par symbole, entreprise, secteur, prix, variation, rendement et régularité des dividendes.
- Drapeau SVG du pays affiché devant le nom de chaque entreprise (🇸🇳, 🇨🇮, 🇧🇫, 🇧🇯, 🇹🇬, 🇲🇱, 🇳🇪).
- **Barre de filtres compacte & Puces actives** : recherche textuelle, listes déroulantes (secteur, pays, plage de prix) et puces amovibles avec bouton « Réinitialiser tout ».
- **Interface Mobile Responsive** : affichage en cartes d'actions sur mobile sans défilement horizontal forcé.
- **Filtres partageables** : filtres et tri sont inscrits dans l'URL (`q`, `pays`, `secteur`, `dividende`, `min`, `max`, `tri`, `ordre`, `perf`) ; le bouton retour rétablit la vue précédente.
- **Filtres par ratio** : bornes sur la capitalisation, le PER, le P/B, le ROE, la marge nette, le rendement et la complétude (URL : `capi`, `per`, `pb`, `roe`, `marge`, `rdt`, `compl`, sous la forme `min..max`). Un titre sans la donnée est exclu et nommé, jamais compté comme 0 ; le nombre de titres renseignés figure sous chaque ratio. Le P/B et le ROE demandent les capitaux propres, que Sika ne publie pas : ils restent vides tant qu'ils ne sont pas saisis dans `/admin`.
- **Calendrier des dividendes** : onglet « Dividendes », détachements à venir puis passés par année, montant net, rendement et paiement.
- **Mes titres** : l'étoile ajoute un titre aux favoris, gardés dans le navigateur seulement (`localStorage`) ; ils ne figurent pas dans l'URL.
- **Indices** : BRVM 30, Composite et Prestige de la dernière séance, lus sur les pages Historiques de Sika Finance ; la variation est calculée entre deux clôtures. Seules les dernières valeurs sont conservées.
- **Variations par secteur** : variation de la séance de chaque secteur, sur ses titres du BRVM 30 pondérés par leur capitalisation (`src/utils/sectorVariations.ts`) ; un titre sans variation ou sans capitalisation connue est écarté et signalé. Ce ne sont pas les indices sectoriels officiels.
- **La séance en bref** : trois plus fortes hausses, trois plus fortes baisses, trois meilleurs rendements, nombre de titres en hausse et en baisse (sur les 30 titres, quels que soient les filtres).
- **Date de séance et état du marché** : la date n'est affichée que si les cours relevés correspondent à la dernière clôture du Composite. « Heures de séance » suit l'horaire normal (9 h à 15 h GMT, jours ouvrés, fêtes ivoiriennes à date calculable) ; les fêtes annoncées par avis et les séances écourtées ne sont pas prises en compte.
- **Glossaire** : le bouton « ? » à côté d'un terme (PER, ROE, flottant, bêta…) affiche sa définition (`src/constants/glossary.ts`).
- **Export CSV** : le bouton « CSV » de la barre de filtres exporte les titres affichés (filtrés et triés), au format Excel français (séparateur `;`, virgule décimale, UTF-8 avec BOM).
- **Historique des cours** : la page `/action/<SYMB>` trace les clôtures (1M, 3M, 6M, YTD, 1A, 5A, tout), les volumes et les détachements, avec un tableau équivalent. Elle donne aussi les performances, le rendement dividendes nets réinvestis, la volatilité, la pire baisse et la part de séances sans échange. Une période que l'historique ne couvre pas est désactivée, jamais raccourcie ; un dividende de montant incertain rend le rendement total « non renseigné ».
- **Performances** : colonne triable du tableau (1 semaine, 1 mois, année en cours, 1 an, 5 ans), reprise dans le tiroir et l'export CSV.
- **Page d'un titre** : résumé « En bref » écrit par des règles (`src/utils/brief.ts`, sans IA), position de chaque ratio par rapport à la médiane du secteur (à partir de 3 sociétés, sans note globale) et annonces tirées des BOC déjà analysés (aucun appel IA déclenché).
- **Simulateur de placement** : page `/simulateur` (`?titres=SNTS,BOAB` pour préremplir), ouverte depuis l'en-tête, la fiche d'un titre ou le comparateur. Elle rejoue un placement (un à cinq titres, versement unique ou mensuel, frais, dividendes réinvestis ou gardés) sur les cours passés, le compare au BRVM 30, puis donne les cas favorable, médian et défavorable sur 1 à 3 ans. Le calcul se fait dans le navigateur (`src/utils/simulation.ts`) ; rien n'est enregistré ni envoyé. Un titre dont un dividende est inconnu ou à vérifier est simulé hors dividendes, et la page le dit.
- **Méthodologie** : page `/methodologie` (sources, calculs, limites), à tenir à jour quand une règle de calcul change.
- **Carte du marché** : surface selon la capitalisation, couleur selon la variation de la séance ou la performance d'une période.
- **Comparateur** : depuis la fiche d'un titre ou sa page `/action/<SYMB>`, « Ajouter au comparateur » (3 titres au maximum) ; la barre du bas, présente sur les deux pages, ouvre la comparaison côte à côte dès 2 titres (cours, variation, PER, rendement, extrêmes, secteur, pays, dividende) et les cours en base 100 face au BRVM 30. La sélection est gardée pour l'onglet du navigateur (`sessionStorage`).
- **Mode sombre** : suit le réglage du système ; le bouton de l'en-tête passe de Système à Clair puis Sombre, et le choix est gardé dans le navigateur.

### Analyseur de Dividendes
- Calcul dynamique de la régularité des versements sur un cycle glissant de **5 ans** (`année actuelle - 1`).
- Distinction claire des statuts : `a_jour` (à jour), `en_attente` (publication en attente), `interrompu`, `aucun`.
- Score de régularité (`0/5` à `5/5`) et mention **Payeur Régulier (D ≥ 3 ans)** pour les entreprises à fort historique.
- **Rendement net** : dernier dividende net connu ÷ cours actuel, avec l'année du dividende ; « — » si l'une des valeurs manque ou si le résultat dépasse 30 % (cours et dividende incohérents, par exemple juste après un fractionnement).
- Synchronisation individuelle des dividendes depuis Sika Finance.

### Catégorisation Sectorielle BRVM
- 7 secteurs officiels BRVM avec badges et liens vers la page BRVM officielle :
  - Consommation de Base · Consommation Discrétionnaire · Énergie
  - Industriels · Services Financiers · Services Publics · Télécommunications
- Compteurs dynamiques par secteur mis à jour selon les filtres actifs.

### Bulletins Officiels de la Cote (BOC)
- Scraping automatique des **Bulletins Officiels de la Cote** publiés sur `brvm.org` (mis en cache).
- **Analyse IA des bulletins** : le serveur télécharge le PDF officiel depuis `www.brvm.org` (URL présente dans la liste scrapée, 15 Mo maximum, signature `%PDF-` vérifiée) puis l'envoie à **Claude Haiku 5.5 via OpenRouter** (`anthropic/claude-haiku-5.5`, lecture native du PDF, sans frais d'OCR). Le modèle synthétise indices, volumes, hausses et baisses, obligations et détachements de dividendes à partir du seul document ; la source affichée est le BOC lui-même. Analyse mise en cache 30 jours.

### Analyse fondamentale (`/action/<SYMB>`)
- Page d'analyse par titre : Bourse (capitalisation, flottant, plus haut / plus bas 1 an, volume moyen, bêta), Finances (5 exercices et périodes intermédiaires), Ratios (selon la grille sectorielle, historique 5 ans et TCAM), Dividendes (calendrier des détachements en net), Profil (actionnaires, dirigeants, profil qualitatif validé), Valorisation (simulateur), Complétude (checklist en 15 points).
- Sept grilles, une par secteur BRVM, avec leurs champs, ratios et méthodes de valorisation propres.
- Provenance de chaque valeur (Sika, saisie, calcul, ajusté) ; « non renseigné » si la donnée manque, rien n'est inventé.
- Sources : pages Société, cotation, Historiques et Événements de Sika Finance (lot dividendes) et saisie d'opérateurs dans `/admin`.

### Intelligence Artificielle & Sécurité
- **Descriptions d'entreprises** : d'abord la présentation « La société » de la page Société de **Sika Finance** (badge « Présentation Sika Finance ») ; à défaut, générées par **Gemini** (`gemini-3.6-flash`) **avec Google Search** (badge « Généré par IA »). Les sources sont affichées sous la description. Sans source, aucune description n'est affichée ni mise en cache (30 jours).
- **Sécurisation des API & Rate Limiting** : limitation par IP et par endpoint (`sync:`, `desc:`, `boc:`, `divs:`, `confirm:`, `admin:`, `qualitative:`), déclenchée uniquement en cas de besoin d'appel réseau/IA.
- **En-têtes de sécurité** : Content-Security-Policy, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` et HSTS. Express les pose avec `helmet` (`lib/brvm/security-headers.ts`, CSP et HSTS en production seulement à cause du HMR de Vite) ; Vercel les déclare dans le bloc `headers` de `vercel.json`. Les deux listes sont maintenues séparément et vérifiées par `tests/security-headers.test.ts`. Aucun script inline n'est autorisé : le thème est appliqué avant le rendu par `public/theme-init.js`.

---

## Architecture Technique

### Stack

| Couche | Technologies |
|---|---|
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS v4, Framer Motion (`motion`), Lucide React |
| **API production** | Fonctions serverless Vercel (`api/`) |
| **API locale** | Express + Vite middleware (`server.ts`) |
| **Cache & Persistance** | Upstash Redis (Vercel KV) + Seed JSON réconcilié (voir « Données dans Redis ») |
| **IA** | `@google/genai` — modèle `gemini-3.6-flash` |
| **Scraping** | Cheerio HTML parser + scraping structuré |

### Structure

```
docs/                                # Documents officiels (avis-191-2026.pdf, avis-289-2026.pdf)
data/                                # Configuration de référence (brvm30-composition.json, seed)
lib/brvm/                            # Logique métier (scrape, Redis, Gemini, process)
lib/brvm/routes.ts                   # Table unique des routes de l'API (Express et Vercel)
lib/brvm/types.ts                    # Types partagés serveur + front (import "@/lib/brvm/types")
lib/brvm/fundamentals/               # Analyse fondamentale : ajustements, import Sika, grilles, saisie, ratios, valorisation, qualitatif, snapshot
src/components/stock/                # Page /action/<SYMB>
src/components/admin/                # Saisie opérateur de /admin
src/                                 # Interface React + composants
lib/community/                       # Espace Communauté (en cours) : comptes, sessions, profils anonymes
db/migrations/                       # Schéma Postgres de la communauté, à appliquer dans l'ordre
api/                                 # Fonctions Vercel : une ligne par route, générée depuis routes.ts
server.ts                            # Serveur Express de développement & production
```

### Base Postgres (Communauté, en cours)

Les comptes et les publications iront dans Postgres (Neon) ; les cours et les analyses restent dans Redis. `db/migrations/` contient le schéma : `0001_auth.sql` (tables de Better Auth 1.7.32) puis `0002_community.sql` (profils anonymes, publications, commentaires, votes, signalements) et `0003_banned_addresses.sql` (empreinte d'un membre bloqué). `tests/community-schema.test.ts` les applique à un Postgres embarqué (PGlite), sans réseau. Une route `auth: "user"` (`routes.ts`) exige une session ; une route `auth: "visitor"` la lit sans l'exiger.

#### Comptes des membres

Connexion par Google ou par un code à 6 chiffres envoyé par e-mail (Resend), sans mot de passe. Better Auth fonctionne dans l'application, mais ses propres routes ne sont pas exposées : elles renverraient l'e-mail et le jeton de session. Les routes `/api/auth/*` et `/api/community/*` l'appellent en interne et partagent une seule fonction Vercel.

- **Anonymat** : pseudo et avatar sont tirés au hasard, le pseudo est modifiable une fois. Le nom, la photo et les jetons Google ne sont pas enregistrés. L'e-mail l'est : l'exploitant peut relier un pseudo à une adresse.
- **Session** : 30 jours, sans prolongation.
- **Code** : valable 10 minutes, 3 essais, stocké haché ; 6 codes par heure et par adresse, 10 par quart d'heure et par IP.
- **Suppression du compte** : efface l'e-mail, les sessions et le lien Google. Le profil ne reste, détaché, que s'il a des publications ou s'il était bloqué.

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Postgres (Neon : adresse avec *pooler*) |
| `BETTER_AUTH_SECRET` | Signature des sessions, 32 caractères au moins (`openssl rand -base64 32`) ; le changer déconnecte tout le monde |
| `BETTER_AUTH_URL` | Adresse publique du site, en https (`http://127.0.0.1:3000` en local) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Facultatif : bouton Google |
| `RESEND_API_KEY`, `AUTH_EMAIL_FROM` | Facultatif : codes par e-mail, depuis un domaine vérifié dans Resend |
| `MODERATION_EMAIL` | Facultatif : adresse prévenue des signalements, par Resend |

Tant que les trois premières manquent, ou qu'aucun mode de connexion n'est configuré, le bouton « Se connecter » reste masqué et le reste du site fonctionne normalement.

Mise en service :

1. Appliquer les migrations dans l'ordre : `psql "$DATABASE_URL" -f db/migrations/0001_auth.sql`, puis `0002_community.sql` et `0003_banned_addresses.sql`. Une nouvelle migration s'applique **avant** de déployer le code qui l'utilise.
2. Dans Google Cloud, créer un client OAuth « Application Web » avec l'URI de redirection `<BETTER_AUTH_URL>/api/auth/callback/google`.
3. Vérifier le domaine d'envoi dans Resend (SPF et DKIM).
4. Définir les variables dans Vercel, puis redéployer. Une prévisualisation Vercel a sa propre adresse : la connexion n'y fonctionne que si `BETTER_AUTH_URL` y correspond.

En local, avec `npm run dev` et `NODE_ENV=development`, un code demandé sans Resend s'affiche dans le terminal. Ouvrir le site à l'adresse exacte de `BETTER_AUTH_URL` (`127.0.0.1` et `localhost` sont deux origines différentes).

#### Publications et réponses

Onglet « Communauté » de l'accueil (`/communaute`) et page de chaque publication (`/communaute/<id>`), masqués tant que les comptes ne sont pas configurés. La lecture est ouverte à tous ; publier et répondre demande un compte.

- **Publication** : titre (5 à 200 caractères), texte Markdown facultatif (10 000), valeur ou indice facultatif. Le dernier cours connu et sa séance sont enregistrés avec elle et ne changent plus, même si elle est modifiée.
- **Votes** : pour ou contre, sur les publications et les réponses des autres ; un vote par compte, modifiable. Le tri « Populaire » additionne les votes et la date : dix fois plus de votes compensent deux jours d'ancienneté.
- **Ailleurs sur le site** : les 3 publications les plus populaires sur l'accueil, et les 3 dernières de la valeur sur chaque page `/action/<SYMB>`. `/communaute?titre=<SYMB>` filtre le fil, `&publier=1` ouvre le formulaire.
- **Réponses** : imbriquées, 5 000 caractères, 1 000 au plus par publication.
- **Suppression par l'auteur** : le texte est effacé de la base ; l'emplacement ne reste affiché que s'il porte encore des réponses visibles.
- **Texte des membres** : ni HTML brut ni image distante (affichée comme un lien) ; liens en `nofollow ugc`.
- **Limites par compte** : 10 publications par heure ; 30 réponses et modifications par quart d'heure ; 100 votes par quart d'heure ; 20 signalements par heure. S'y ajoute une limite par adresse IP : 200 écritures par quart d'heure, tous comptes confondus.

#### Modération

- **Signalement** : « Signaler » sous chaque message des autres, avec un motif ; un seul par compte et par message. L'auteur ne sait pas qui l'a signalé, et `/admin` ne le montre pas non plus.
- **`/admin`, « Modération de la communauté »** (jeton `ADMIN_TOKEN`) : masquer ou rétablir un message, classer un signalement sans suite, bloquer ou débloquer un membre, avec ou sans masquage de tous ses messages. Débloquer un membre ne rétablit pas ses messages.
- **Message masqué** : invisible pour tous, auteur compris ; son texte reste dans la base. **Membre bloqué** : il ne peut plus publier, modifier, voter ni signaler, mais peut encore supprimer ses messages visibles et son compte.
- **Réinscription** : si un membre bloqué supprime son compte, son profil garde une empreinte (HMAC) de son adresse, qui empêche d'en recréer un avec elle ; « Débloquer » l'efface. La clé est `BETTER_AUTH_SECRET` : la changer rend ces empreintes inutilisables. Une autre adresse reste possible.
- **Alerte par e-mail** : avec `MODERATION_EMAIL` et Resend, un e-mail part au premier signalement en attente d'un message, 10 par heure au plus. Il ne contient aucun texte écrit par un membre. Un échec d'envoi est journalisé, et le signalement reste enregistré.
- **Pages** : règles (`/communaute/regles`) et confidentialité (`/confidentialite`), à tenir à jour quand une donnée conservée ou un service change.

Les routes `/api/community/posts*` et `/api/community/comments*` partagent la fonction `api/community/forum.ts`, la 12ᵉ et dernière permise : une nouvelle route doit rejoindre un groupe existant.

### Données dans Redis

| Clé | Contenu | Écrite sous |
|---|---|---|
| `brvm:meta` | Composition (symbole, nom, pays, secteur), `compositionVersion`, `lastSync`, contrôle de la veille de composition | verrou global `brvm:syncing` |
| `brvm:stock:<SYMB>` | Hash : `quote` (cours, haut, bas, variation, secteur, source, date), `dividends` (historique + date) et, pour l'analyse fondamentale, `market` (fiche Société, fourchette 1 an, volume moyen, bêta), `financials` (périodes, source de chaque champ, écarts Sika / saisie), `dividendEvents` (détachements), `qualitative` (profil validé) | `quote` : verrou global ; les autres champs : verrou du titre `brvm:lock:stock:<SYMB>` |
| `brvm:history:<CODE>` | Clôtures quotidiennes d'un titre ou d'un indice (`BRVMC`, `BRVM30`, `BRVMPR`) : `[date, clôture, volume]`, 5 ans et 45 jours. Les performances qui en découlent sont dans `brvm:meta` | verrou du titre |
| `brvm:corporate-actions` | Opérations sur titres (fractionnement, attribution gratuite : date, facteur, libellé) | verrou global |
| `brvm:audit:<SYMB>` | Journal des saisies d'opérateur (liste, 500 entrées, la plus récente en tête) | — |
| `brvm:qualitative-pending:<SYMB>` | Proposition IA de profil qualitatif en attente de validation, TTL 30 j | — |
| `brvm:syncing` | Verrou global (cotations, composition, maintenance), TTL 90 s | — |
| `brvm:description:v2:<SYMB.pays>` | Description sourcée `{ description, sources, origin, generatedAt }` (`origin` : `sika` ou `ai`), TTL 30 j | — |

Les deux champs d'un titre sont écrits séparément : une synchro des cotations et une synchro des dividendes du même titre ne peuvent plus s'écraser, et deux synchros de dividendes de titres différents ne s'attendent pas. Série, statut et dernier dividende sont recalculés à la lecture. Au premier accès après le déploiement du Sprint 3, l'ancien document unique `brvm:state` est migré vers ces clés puis supprimé ; à la confirmation d'une nouvelle composition, un titre sorti de l'indice perd ses données de marché et de dividendes, mais ses champs fondamentaux (saisies comprises) sont conservés pour le cas où il reviendrait.

---

## Installation et Configuration

### Prérequis
- [Node.js](https://nodejs.org/) ≥ 20.18.1
- Clé API [Google AI Studio](https://aistudio.google.com/) (`GEMINI_API_KEY`) : descriptions, profil qualitatif, avis de composition
- Clé API [OpenRouter](https://openrouter.ai/) (`OPENROUTER_API_KEY`) : analyse des BOC

### 1. Installer les dépendances
```bash
npm install
```

### 2. Variables d'environnement
Créez un fichier `.env` :
```env
PORT=3000
GEMINI_API_KEY=votre_cle_api_gemini_ici
GEMINI_MODEL=gemini-3.6-flash
OPENROUTER_API_KEY=votre_cle_openrouter_ici
BOC_ANALYSIS_MODEL=anthropic/claude-haiku-5.5
BRVM_30_URL=https://www.brvm.org/sites/default/files/20261001_-_avis_ndeg289_brvmdg_-_composition_de_lindice_brvm_30.pdf
BRVM_30_AVIS_URL=https://www.brvm.org/sites/default/files/20261001_-_avis_ndeg289_brvmdg_-_composition_de_lindice_brvm_30.pdf
COMPOSITION_RETRY_DELAY_SECONDS=3600
KV_REST_API_URL=
KV_REST_API_TOKEN=
CRON_SECRET=
ADMIN_TOKEN=
HOST=127.0.0.1
TRUST_PROXY=0
REVERSE_PROXY=false
```

Variables principales : `GEMINI_API_KEY`, `GEMINI_MODEL`, `OPENROUTER_API_KEY`, `BOC_ANALYSIS_MODEL` (facultatif), `BRVM_30_URL` (lien du bouton « Composition PDF »), `BRVM_30_AVIS_URL` (avis surveillé, voir §2.1), `COMPOSITION_RETRY_DELAY_SECONDS`, `KV_REST_API_URL` / `KV_REST_API_TOKEN` (ou `UPSTASH_REDIS_REST_*`), `CRON_SECRET`, `PORT`, `HOST`, `TRUST_PROXY`, `REVERSE_PROXY`. [`.env.example`](.env.example) fait référence.

Le serveur écoute sur `127.0.0.1` par défaut ; définir explicitement `HOST=0.0.0.0` pour un accès conteneur/VM. `TRUST_PROXY` est désactivé par défaut. Ne le régler sur le nombre exact de sauts de proxy de confiance (par exemple `1`) avec `REVERSE_PROXY=true` que derrière un proxy qui nettoie `X-Forwarded-For`, avec accès direct à Express bloqué. Sans cette confirmation, la confiance proxy reste désactivée ; un simple avertissement ne suffit pas.

`CRON_SECRET` ne protège que les routes cron. `ADMIN_TOKEN` est le jeton opérateur qui confirme une nouvelle composition et saisit les données d'analyse fondamentale ; sans lui, toute confirmation ou saisie est refusée.

### 2.0 Analyse fondamentale (saisie opérateur)

Le lot dividendes (cron 02:00) et le bouton « Recharger » importent aussi, depuis Sika, la fiche Société, la page Historiques et la page Événements de chaque titre ; les données, ratios et score de complétude sont servis par `GET /api/brvm30/fundamentals/<SYMB>` et affichés sur la page **`/action/<SYMB>`** (lien « Analyse complète » du tiroir d'un titre). La page comprend un simulateur de valorisation (PER, P/B, actualisation des dividendes, DCF, EV/EBITDA, EV/EBIT selon la grille) : hypothèses préremplies par grille et modifiables, calcul dans le navigateur, rien n'est enregistré ; verdict à ±10 % du cours, à titre indicatif seulement. Un PER n'est pas calculé en cas de perte (résultat net ou BPA ≤ 0). Une icône à côté du PER (section Ratios) et du bêta 1 an (section Bourse) ouvre la comparaison avec les autres valeurs du même secteur dans l'indice (`GET /api/brvm30/fundamentals/<SYMB>?view=peers`, servi par la même fonction Vercel : le plan Hobby en limite le nombre à 12) : PER du secteur (capitalisation totale / bénéfices implicites, sociétés en perte exclues) et PER médian, bêta médian et bêta pondéré par la capitalisation. La même route sert `?view=notices` (annonces d'un titre) et, avec le symbole `ALL`, `?view=market` (ratios et détachements des 30 titres). L'horizon du DCF reste fixé à 5 ans et n'est pas proposé : avec un seul taux de croissance, il n'a pas d'effet sur la valeur. La page **`/admin`** permet, avec `ADMIN_TOKEN` (60 requêtes par 15 minutes) :

- de saisir les comptes par période (exercices et intermédiaires, montants en millions de FCFA), avec un formulaire propre à la grille sectorielle du titre ; une valeur saisie n'est jamais écrasée par l'import Sika, et un écart de plus de 1 % est signalé ;
- d'enregistrer les opérations sur titres (fractionnement, attribution gratuite), qui ajustent les montants par action antérieurs ; une opération n'est acceptée qu'une fois effective (date d'effet au plus tard aujourd'hui) ;
- de consulter les détachements de dividende dont le montant n'a pas pu être rapproché (« Détachements à vérifier ») ; la liste est recalculée à chaque rechargement, aucune action ne les marque comme vérifiés ;
- de générer par IA (Gemini + Google Search) une proposition de profil qualitatif sourcée (activités, concurrence, stratégie, risques), de la corriger, de choisir les sources conservées puis de la valider ou la rejeter ; seul un profil validé est publié (10 générations par heure) ;
- de consulter le journal des saisies du titre.

Détails : `docs/PLAN_ANALYSE_FONDAMENTALE.md`. Manuel de l'administrateur (mode d'emploi de `/admin`) : `docs/Admin.md`.

> La composition BRVM 30 doit être mise à jour manuellement dans le dépôt après une révision trimestrielle officielle, puis les données de référence (`data/brvm30-composition.json`, `data/stocks_cache.json`) doivent être validées avant mise en production. Le seed de secours (`DEFAULT_BRVM_30_STOCKS`) est dérivé automatiquement de `data/brvm30-composition.json` : aucun prix ni dividende n'est écrit en dur dans le code.

### 2.1 Surveillance de la composition (`BRVM_30_AVIS_URL`)

`BRVM_30_AVIS_URL` pointe vers l'avis officiel de composition suivi par l'application (distinct de `BRVM_30_URL`, qui n'est que le lien informatif du bouton « Composition PDF »).

À chaque synchronisation (`POST /api/brvm30/sync`), l'application :

1. compare `BRVM_30_AVIS_URL` à `lastAnalyzedAvisUrl` : si l'URL est identique, rien n'est analysé (aucun coût OCR) ;
2. réutilise la candidate déjà extraite pour cette URL si elle attend encore une confirmation ;
3. respecte sinon `COMPOSITION_RETRY_DELAY_SECONDS` (défaut `3600`) avant de relancer une analyse sur la même URL ;
4. télécharge l'avis, en extrait la composition via Gemini (`urlContext`), puis la valide mécaniquement : exactement 30 titres, symboles uniques, pays et secteurs connus.

Une extraction valide est stockée comme **candidate** (`pendingComposition`) et exposée dans `GET /api/brvm30/stocks` (`compositionUpdate`). Elle n'est jamais appliquée automatiquement : la composition active continue d'être servie, et une bannière « Nouvelle composition détectée » s'affiche avec les entrants et sortants.

La confirmation est une action d'opérateur authentifiée par `ADMIN_TOKEN` (jamais embarqué dans le bundle, limitée à 5 essais par 15 minutes). Elle se fait sur la page **`/admin`**, sans lien depuis l'interface publique, ou en ligne de commande :

```bash
curl -X POST https://<domaine>/api/brvm30/confirm-composition \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"id":"<identifiant de la candidate>"}'
```

La confirmation réutilise les cours déjà connus, marque les nouveaux symboles en `source: "pending"` (jamais de prix ou de dividende inventé) et fixe `compositionVersion` sur le numéro d'avis confirmé. L'archivage Git de l'avis et la mise à jour de `data/brvm30-composition.json` restent un geste manuel.

### 3. Lancer en développement
```bash
npm run dev
```

---

## Déploiement Vercel & Crons

Conformément à [`vercel.json`](vercel.json), deux tâches cron quotidiennes sont configurées :
- `0 1 * * *` (`/api/brvm30/sync`) : Synchronisation quotidienne des cotations.
- `0 2 * * *` (`/api/brvm30/sync-dividends-cron`) : Synchronisation quotidienne d'un lot de **5 titres** : d'abord ceux qui n'ont encore aucun historique de dividendes, puis la suite du cycle (les 30 titres sont repassés en 6 jours au plus). Pour chaque titre, le lot lit la page cotation puis les pages Société, Historiques et Événements (≈ 4 s par titre mesurées le 03/12/2026). Il cesse de lancer de nouveaux titres après 40 s, et une page de plus n'est lancée que si elle peut finir avant 55 s : il reste sous la limite de 60 s des fonctions Vercel.

Les deux routes existent aussi sur le serveur Express local (même table de routes) et se déclenchent à la main avec le jeton :

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://127.0.0.1:3000/api/brvm30/sync
```

Les routes sont déclarées dans `lib/brvm/routes.ts`. Chaque chemin a en plus un fichier Vercel d'une ligne dans `api/` (`export default toVercelHandler("<chemin>")`), placé selon le chemin (`:symbol` → `[symbol].ts`) :
- **nouveau chemin** : ajouter la route dans `routes.ts` et créer le fichier `api/…` correspondant ;
- **chemin modifié** : modifier `routes.ts`, puis déplacer ou renommer le fichier `api/…` et mettre à jour le chemin passé à `toVercelHandler` ;
- **dernière méthode d'un chemin supprimée** : supprimer aussi son fichier `api/…` (une méthode supprimée parmi d'autres ne demande que `routes.ts`).

Le plan Hobby de Vercel limite le projet à 12 fonctions. Les routes d'administration `corporate-actions`, `audit` et `qualitative` partagent donc le fichier `api/brvm30/admin.ts`, et les routes des comptes `api/community/account.ts` (11 fonctions sur 12) : le groupe est déclaré dans `VERCEL_GROUPS` (`routes.ts`) et `vercel.json` réécrit chaque URL publique, inchangée, vers `<fonction>?resource=<nom>`. Chaque route garde son jeton et sa limite de requêtes. Une route ajoutée à un groupe demande une entrée dans `VERCEL_GROUPS` et une réécriture dans `vercel.json`, sans nouveau fichier.

Le test `tests/routes.test.ts` vérifie que `api/`, `vercel.json` et `routes.ts` restent alignés.

Après le premier déploiement du Sprint 2, purger une fois les caches écrits sans expiration (ancien hash des descriptions et analyses de BOC) :

```bash
npm run cache:purge -- --legacy --bulletins
```

Après le premier déploiement du Sprint 3, supprimer une fois les descriptions non sourcées mises en cache auparavant (elles ne sont plus lues) :

```bash
npm run cache:purge -- --legacy-descriptions
```

Après le déploiement de l'analyse fondamentale, dans `/admin` (jeton opérateur) :

1. saisir les opérations sur titres connues : **SNTS**, fractionnement 10 pour 1 au **26/10/2026** (facteur 10), et **BOAB**, attribution gratuite 1 pour 1 de 2024 (facteur 2, date à relever sur l'avis BRVM) ;
2. recharger ces deux titres (bouton « Recharger » de leur fiche), puis contrôler « Détachements à vérifier ». Résultat attendu : **SNTS** n'en a plus aucun ; **BOAB** garde 2022 et 2023, laissés signalés volontairement (l'écart avec la page cotation n'est pas expliqué par le seul facteur 2, et chaque rechargement recalcule ce signalement). L'étape est terminée quand la liste de BOAB ne contient que 2022 et 2023 ; tout autre détachement signalé indique une opération sur titres manquante ou mal datée ;
3. préciser le périmètre (consolidés ou sociaux) des exercices importés de Sika au fil des saisies.

En cas d'erreur inattendue, l'API renvoie un message générique et un `errorId` ; l'erreur complète est journalisée côté serveur avec le même identifiant (l'interface affiche ses 8 premiers caractères : « réf. … »).

---

## Commandes

| Commande | Description |
|---|---|
| `npm run dev` | Serveur de développement (Express + Vite) |
| `npm run lint` | Type-check TypeScript (`tsc --noEmit`) puis ESLint ; échoue sur toute erreur (les avertissements ne bloquent pas). Exécuté par la CI |
| `npm run lint:eslint` | ESLint seul (TypeScript + règles des hooks React) |
| `npm run history:backfill -- <options>` | Charge jusqu'à 5 ans de clôtures depuis Sika Finance dans Redis (`--all`, ou des symboles ; `--dry-run` n'écrit rien) ; environ 700 requêtes espacées de 1,5 s pour `--all` |
| `npm run cache:purge -- <options>` | Purge des caches IA dans Redis (descriptions, analyses de BOC, liste des BOC) ; sans option, affiche l'usage |
| `npm run check:sectors` | Diagnostic : compare les secteurs scrapés sur brvm.org à ceux de `data/brvm30-composition.json` (code de sortie 1 en cas d'écart) |
| `npm test` | Suite de tests unitaires Vitest |
| `npm run build` | Compilation frontend Vite |
| `npm run start` | Serveur de production Express |
| `npm run check:sectors` | Compare les secteurs codés à ceux publiés sur brvm.org (réseau requis) |

---

### Historique des cours

Chaque synchro ajoute la dernière séance close, une seule fois ; un cours relevé pendant la séance n'est pas enregistré. Le lot dividendes ajoute les 64 séances environ de la page Historiques de chaque titre. Les cinq ans complets demandent une exécution de `history:backfill` par un opérateur, avec les accès Upstash de l'environnement visé.

Les clôtures de Sika sont déjà ajustées des fractionnements : les opérations sur titres (`brvm:corporate-actions`) ne leur sont jamais appliquées. Les jours fériés, où Sika recopie la séance précédente, sont retirés.

**Droits** : Sika Finance ne publie pas de conditions de réutilisation (constat du 25/12/2026) et affiche « Tous droits réservés ». Obtenir son accord ou celui de la BRVM avant de republier un historique.

## Avertissement

Les données affichées, les analyses générées par l'IA et les résultats du simulateur de valorisation sont fournis à titre informatif uniquement ; ils ne constituent pas un conseil en investissement.
