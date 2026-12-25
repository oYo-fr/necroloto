# Nécroloto — mémoire du projet

Ce fichier est la mémoire du projet pour Claude Code. Il est versionné dans le repo : toute
décision ou convention durable doit être notée ici, et pas dans une mémoire locale.

## Le projet

Un bot Telegram avec une Mini App pour jouer au Nécroloto à plusieurs dans un groupe
Telegram. Il remplace un fichier Excel (« Nécroloto 2026.xlsx », gardé hors du repo).
Les règles de calcul sont dans [docs/regles.md](docs/regles.md), qui fait référence.

## Décisions prises

- Paris visibles par tous les joueurs, même pendant la phase de lancement.
- « People » est masculin : un People, le People, il est décédé.
- Phase de lancement du 1er au 15 janvier : tout joueur peut ajouter et modifier des People
  et parier. La partie de l'année suivante s'ouvre le 1er décembre (préparation, annoncée dans
  le groupe), avec les mêmes droits. Le 15 janvier, les paris et les cotes sont figés.
- Un People qui meurt avant le début de sa partie en est retiré et les mises sont rendues.
- La Mini App permet de changer d'année (parties existantes, année en cours, et suivante à
  partir du 1er décembre).
- L'Excel 2026 est importé (2 décembre 2026) dans la partie 2026 du groupe « Le club des 7 ».
  Les joueurs importés ont un id négatif jusqu'à ce qu'un membre les revendique (« C'est moi »).
- Partie 2024 importée le 4 décembre 2026 (SQL généré à la main dans `data/private/`) : joueurs
  associés directement aux comptes Telegram, dates de décès reprises de Wikidata pour que le cron
  n'annonce rien. À l'époque on pouvait remiser les jetons gagnés en cours d'année : les mises
  y dépassent 20 💀 et peuvent être décimales (4,5).
- Parties 2021, 2022 et 2023 importées de la même façon : on ne pouvait mettre qu'un jeton par People, compté
  comme 2 💀 par pari (10 paris par joueur).
- Partie 2025 importée le 5 décembre 2026, de la même façon (budget 20 💀, mises entières ou demi).
  Tomiko Itooka, morte le 29 décembre 2024, en est retirée (règle « mort avant la partie »).
- Interface : Mini App Telegram avec onglets en emoji (🏆 Classement, 📊 Graphiques, 🎯 Mes paris,
  🌟 Les peoples ;
  titre en haut de chaque page ; pas de titre d'app,
  Telegram l'affiche ; le sélecteur d'année est sur la ligne des onglets),
  plus des commandes de bot dans le groupe.
- Langage : TypeScript.
- Un seul pari par joueur et par People ; pour miser plus, on augmente la mise.
- Un People qui meurt pendant la phase de lancement rapporte ses points, mais lui et les
  paris qui le concernent deviennent non modifiables, et aucun nouveau pari n'est possible.
- Git : Claude peut commiter et pousser librement sur le repo.
- Décès (3 décembre 2026) : pas de saisie manuelle de date ni de bouton « Signaler le décès ».
  Un décès doit être confirmé par Wikidata (P570). Deux entrées, un seul chemin
  (`recordDeath` dans `src/worker/deaths.ts`) : le cron (tous les People vivants de toutes les
  parties) et le bouton 🕯️ (nom recherché sur Wikipédia via `GET /api/search`, ou lien ; aperçu
  `GET /api/preview` ; photo remplaçable par une URL donnée à la main ; hors liste seulement pour
  un décès des 60 derniers jours). Un décès = une annonce par groupe (`death_news`), couvrant toutes ses parties :
  gagnants (année du décès), « avant l'heure » (partie suivante : retiré, mises rendues),
  « après l'heure » (parties précédentes). Le texte du message est dans `deathNewsText` ; pas de
  lien Wikipédia, mais un bouton « 🕯️ Voir dans le Nécroloto » (`startapp=<chat_id>_<id annonce>`,
  `GET /api/deaths/:id`) qui ouvre la Mini App sur la fenêtre du défunt, même déjà vue.
  Décès trouvé par le cron sans aucun pari (toutes parties du groupe) : enregistré sans annonce
  ni fenêtre (11 décembre 2026) ; la 🕯️ peut toujours l'annoncer.
  La photo du défunt est l'aperçu de lien du message (`link_preview_options`, petit format).
- Mini App : à l'ouverture, pour chaque annonce non vue (30 derniers jours), une fenêtre
  personnelle (victoire, avec verrouillage du pari pendant le lancement ; moquerie « trop tard »
  ou « trop tôt ») puis la fenêtre commune, défilable sous la date du décès. Photo de l'article
  en avatar rond, agrandie en plein écran au toucher.
- Mini App (3 décembre 2026) : années dans une liste déroulante ; texte sous le titre seulement
  pour une année passée ou future ; changement d'onglet par swipe horizontal ; « Mes paris »
  n'affiche que les 💀 disponibles, et seulement pendant que les paris sont ouverts ; avatar
  rond (photo Wikipédia, `people.wiki_image`, complétée par le cron ; sinon initiales) à gauche
  de chaque People.
- Classement (23 décembre 2026) : sous la liste des joueurs, « La course de l'année » (`web/src/race-chart.tsx`) :
  gains cumulés de chaque joueur, une courbe de Bézier par joueur (montée sur ~2 semaines avant
  chaque décès), avatar du joueur au bout ; cadre de la hauteur de l'écran (sous les onglets,
  au-dessus de la bougie) ; frise de l'année défilable horizontalement, ouverte sur aujourd'hui,
  zoomable (pincement, boutons − / +, Ctrl + molette) ; chaque décès qui a rapporté est marqué en haut (avatar du défunt, pointillés)
  et par un point sur les courbes ; les deux ouvrent la fenêtre du défunt
  (`GET /games/:year/people/:id/death`, construite depuis la partie s'il n'y a pas d'annonce).
- Paris annoncés dans le groupe (25 décembre 2026) : 5 minutes après le dernier changement de
  mise d'un joueur, un seul message résume ses changements (« 🎯 Machin a misé 5 💀 sur X »,
  « (au lieu de 3 💀) », « a retiré sa mise »), avec la photo du People le plus misé en aperçu et un
  bouton vers la Mini App. Une mise remise à sa valeur de départ n'est pas annoncée.
  Table `pending_bets`, envoi par `sendBetNews` (`src/worker/bet-news.ts`).
- Vérification à la demande : `POST /api/check` (une fois par minute au plus, table `runs`),
  bouton « Vérifier maintenant » de la fenêtre ouverte par l'entrée « Paramètres » du menu ⋮ (seule entrée qu'une Mini App
  peut y ajouter, libellé imposé par Telegram).
- Mise à jour forcée : chaque build a une version (date du build, `__APP_VERSION__`) publiée dans
  `/version.json` ; la Mini App la vérifie au démarrage, au retour au premier plan et toutes les
  heures, et recharge la page si elle a changé (`web/src/version.ts`).
- Graphiques : ceux de l'Excel, une mesure par graphique (barres horizontales par joueur, dans
  l'ordre du classement) ; les graphiques barres + courbe de l'Excel sont séparés (pas de double
  axe).
- Monnaies du jeu : les mises en « 💀 » (ex. « 20 💀 »), les gains en « 👼 » ; plus de « points ».
- 1er décembre à minuit (Paris) : « Les paris sont ouverts ! 💀 / À votre avis, qui partira en
  [année suivante] ? ».
- 31 décembre à 23:59:59 (Paris) : « Bonne année ! / <i>Profitez-en, car certains n'ont pas cette
  chance...</i> » avec un bouton « Voir le bilan » (cron `59 22 31 12 *`, le Worker attend la 59e
  seconde). Bilan dans la Mini App (`GET /games/:year/retro`, vu une fois par joueur jusqu'au
  31 janvier, `retro_seen`) : introduction (ou « Bredouille ! »), un People trouvé par fenêtre,
  « Ils t'ont échappé » et les People ratés, ses People morts une année suivante (fenêtre « trop
  tard »), score final, podium festif.
- Du 1er au 15 janvier à minuit (Paris), compte à rebours dans le groupe ; texte imposé :
  « Ne soyez pas en Petretard sur votre Nécroloto ! Il vous reste x jours pour dépenser vos 💀
  ou les redistribuer ! », précédé d'un message de bienvenue le 1er janvier.

## Stack (validée)

- **Cloudflare Workers** (offre gratuite) : un seul Worker sert le webhook du bot, l'API de
  la Mini App et les fichiers statiques de la Mini App, en HTTPS.
- **Cloudflare D1** (SQLite) pour les données.
- **Cron Trigger** toutes les minutes : paris à annoncer, et toutes les 15 minutes les décès via
  Wikidata (propriété P570).
- **grammY** pour le bot, **Hono** pour l'API, **Vite** pour la Mini App.
- Les requêtes de la Mini App sont authentifiées en vérifiant la signature `initData`
  fournie par Telegram.

## Points à trancher

- Qui compte comme joueur pour la cote ? Choix actuel : tout membre du groupe ayant au moins
  un pari (dans l'Excel, les joueurs étaient les colonnes du fichier).

## Sécurité : le repo est public

- Aucun secret dans le code ni dans les commits. Les tokens et mots de passe vont dans
  `.env` (gitignoré).
- `.env.example` est versionné avec les noms des variables et sans valeurs. Toute nouvelle
  variable doit y être ajoutée.
- Les fichiers `.xlsx`, `.csv` et `data/private/` sont gitignorés : ils contiennent les noms
  et les paris de vrais joueurs.

## Conventions

- Code, noms de variables et commentaires en anglais ; interface utilisateur et docs en
  français.
- Le moteur de calcul est isolé dans des fonctions pures, testées avec les chiffres de
  l'Excel 2026.
- Développement dans le devcontainer (`.devcontainer/`). Il monte `~/.claude` et
  `~/.claude.json` de l'hôte pour garder la connexion Claude Code.

## Code

- `src/engine/` : moteur de calcul pur, sans I/O (âges, NecroScore, cotes, gains,
  statistiques, phases, règles de modification). Tout le reste doit passer par lui.
- `test/fixtures/excel-2026.json` : données de l'Excel 2026, joueurs anonymisés
  (« Joueur 1 » à « Joueur 5 »). Ne jamais y mettre les vrais prénoms des joueurs.
- `src/worker/` : le Worker Cloudflare. `index.ts` (routes, cron), `api.ts` (API Hono de la
  Mini App, sous `/api`), `bot.ts` (commandes grammY), `cron.ts` (décès via Wikidata),
  `auth.ts` (signature `initData`), `db.ts` (requêtes D1), `state.ts` (état d'une partie
  calculé par le moteur). Tout appel extérieur passe par `deps.ts`, remplacé par des faux
  dans les tests.
- `src/shared/api.ts` : contrat de l'API (types seulement), partagé par le Worker et la Mini App.
- `web/` : la Mini App (Vite + Preact), construite dans `web/dist` et servie par le Worker
  (`[assets]` dans `wrangler.toml`). Couleurs reprises du thème Telegram.
  `npm run web:dev` la lance hors de Telegram sur une fausse API (`web/dev/mock-api.ts` : le
  vrai code du Worker sur une base en mémoire, avec des données fictives) ; `?as=2` change de
  joueur, `?date=2027-03-01` change de date.
- `migrations/` : schéma D1. Une partie = un groupe Telegram (`chat_id`) et une année.
- La Mini App désigne la partie par `startapp=<chat_id>` (signé dans `initData`) ; le Worker
  vérifie l'appartenance au groupe avec `getChatMember`, en cache 24 h.
  Sans `startapp` (Mini App principale, bouton « Ouvrir » du profil du bot), le Worker prend le
  groupe du membre (celui qui a joué le plus récemment s'il y en a plusieurs).
- Tests du Worker sous Node, avec un faux D1 sur `node:sqlite` (`test/helpers/d1.ts`) :
  `@cloudflare/vitest-pool-workers` ne supporte pas encore vitest 5.
- Import d'une partie depuis un tableur : `scripts/import-game.ts` (voir son en-tête). Le JSON
  et le SQL générés vont dans `data/private/` (vrais prénoms, gitignoré).
- Wikimedia renvoie des 429 aux rafales de requêtes : toujours grouper (50 titres ou ids par
  appel, `lookupWikipediaMany`). Le cron complète les ids Wikidata manquants depuis les liens.
  Le User-Agent donne l'URL du repo comme contact (accord du propriétaire, 2 décembre 2026).
- Déploiement : [docs/deploiement.md](docs/deploiement.md). Worker en ligne sur
  `https://necroloto.yoann-diguet.workers.dev`, bot `@necrolobot`, Mini App
  `https://t.me/necrolobot/necrolobot` (nom court `necrolobot`).
- Le conteneur définit `TELEGRAM_*` et `CLOUDFLARE_*` vides : pour wrangler, charger `.env`
  avec `set -a && . ./.env && set +a` (`node --env-file` ne remplace pas une variable déjà
  définie).
- Commandes : `npm test`, `npm run typecheck` (Worker et Mini App), `npm run web:dev`, `npx tsx` pour les scripts,
  `npm run deploy` (construit la Mini App puis déploie).

## Particularités connues de l'Excel (non reproduites)

- Un People sans pari y a une cote égale au nombre de joueurs (COUNTA d'un FILTER vide
  vaut 1) ; l'app utilise 0. Sans effet sur les gains.
- Le total des NecroScores d'un joueur y inclut les lignes décochées ; l'app ne compte
  que les paris réels.
