# Nécroloto — mémoire du projet

Ce fichier est la mémoire du projet pour Claude Code. Il est versionné dans le repo : toute
décision ou convention durable doit être notée ici, et pas dans une mémoire locale.

## Le projet

Un bot Telegram avec une Mini App pour jouer au Nécroloto à plusieurs dans un groupe
Telegram. Il remplace un fichier Excel (« Nécroloto 2026.xlsx », gardé hors du repo).
Les règles de calcul sont dans [docs/regles.md](docs/regles.md), qui fait référence.

## Décisions prises

- Paris visibles par tous les joueurs, même pendant la phase de lancement.
- Phase de lancement du 1er au 15 janvier : tout joueur peut ajouter et modifier des People
  et parier.
  Le 15 janvier, les paris et les cotes sont figés.
- Interface : Mini App Telegram avec onglets (People, Mes paris, Stats et classement),
  plus des commandes de bot dans le groupe.
- Langage : TypeScript.
- Un seul pari par joueur et par People ; pour miser plus, on augmente la mise.
- Une People qui meurt pendant la phase de lancement rapporte ses points, mais elle et les
  paris qui la concernent deviennent non modifiables, et aucun nouveau pari n'est possible.
- Git : Claude peut commiter et pousser librement sur le repo.

## Stack (validée)

- **Cloudflare Workers** (offre gratuite) : un seul Worker sert le webhook du bot, l'API de
  la Mini App et les fichiers statiques de la Mini App, en HTTPS.
- **Cloudflare D1** (SQLite) pour les données.
- **Cron Trigger** quotidien pour détecter les décès via Wikidata (propriété P570).
- **grammY** pour le bot, **Hono** pour l'API, **Vite** pour la Mini App.
- Les requêtes de la Mini App sont authentifiées en vérifiant la signature `initData`
  fournie par Telegram.

## Points à trancher

- L'Excel 2026 sera-t-il importé dans l'application ?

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
- Commandes : `npm test`, `npm run typecheck`.

## Particularités connues de l'Excel (non reproduites)

- Une People sans pari y a une cote égale au nombre de joueurs (COUNTA d'un FILTER vide
  vaut 1) ; l'app utilise 0. Sans effet sur les gains.
- Le total des NecroScores d'un joueur y inclut les lignes décochées ; l'app ne compte
  que les paris réels.
