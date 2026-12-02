# Déploiement

Tout tourne dans un seul Worker Cloudflare (offre gratuite) : le webhook du bot, l'API de la
Mini App et ses fichiers statiques. Les données sont dans une base D1.

## Une seule fois

1. **Bot Telegram.** Avec [@BotFather](https://t.me/BotFather) :
   - `/newbot` → noter le token dans `.env` (`TELEGRAM_BOT_TOKEN`) ;
   - `/newapp` → créer la Mini App, avec pour URL celle du Worker (étape 4) et pour image
     `assets/botfather-640x360.png`. Son nom court (par exemple `app`) et le nom du bot
     (sans @) vont dans `wrangler.toml` (`MINI_APP_NAME`, `BOT_USERNAME`).
2. **Secret du webhook.** Générer une valeur aléatoire et la mettre dans `.env`
   (`TELEGRAM_WEBHOOK_SECRET`) :
   ```sh
   openssl rand -hex 32
   ```
3. **Cloudflare.** Se connecter (`npx wrangler login`, ou `CLOUDFLARE_API_TOKEN` dans `.env`),
   puis créer la base :
   ```sh
   npx wrangler d1 create necroloto
   ```
   Recopier le `database_id` affiché dans `wrangler.toml` (ce n'est pas un secret), puis :
   ```sh
   npm run db:migrate:remote
   npx wrangler secret put TELEGRAM_BOT_TOKEN
   npx wrangler secret put TELEGRAM_WEBHOOK_SECRET
   ```
4. **Premier déploiement.**
   ```sh
   npm run deploy
   ```
   Mettre l'URL affichée (`https://necroloto.<sous-domaine>.workers.dev`) dans `.env`
   (`WORKER_URL`), puis brancher le webhook et les commandes du bot :
   ```sh
   npm run telegram:setup
   ```
5. Ajouter le bot au groupe et taper `/necroloto`.

## Ensuite

- Déployer : `npm test && npm run typecheck && npm run deploy` (construit aussi la Mini App).
  Les nouveaux fichiers peuvent mettre quelques secondes à être servis.
- Nouvelle migration : ajouter `migrations/000N_nom.sql`, puis `npm run db:migrate:remote`.

## Importer une partie depuis un tableur

Préparer un JSON dans `data/private/` (format décrit en tête de `scripts/import-game.ts`),
vérifier que la partie visée est vide, puis :

```sh
npx tsx scripts/import-game.ts data/private/import-2026.json <id du groupe> > data/private/import-2026.sql
npx wrangler d1 execute necroloto --remote --file data/private/import-2026.sql
```

## En local

Pour travailler sur l'interface, sans Telegram ni Cloudflare :

```sh
npm run web:dev
```

La Mini App tourne alors sur une fausse API, avec le vrai code du Worker et des données
fictives. `?as=2` dans l'URL change de joueur, `?date=2027-03-01` change de date (et donc de
phase).

Pour lancer le Worker lui-même, copier `.dev.vars.example` en `.dev.vars`, puis :

```sh
npm run db:migrate:local
npm run dev
```

Telegram ne peut pas joindre `localhost` : pour tester le bot de bout en bout, utiliser un
second bot de test et un tunnel, ou se contenter des tests (`npm test`), qui couvrent l'API,
le cron et l'authentification.

## Fonctionnement

| Route | Rôle |
|---|---|
| `POST /telegram/webhook` | Mises à jour du bot, authentifiées par `TELEGRAM_WEBHOOK_SECRET`. |
| `/` | Mini App (fichiers de `web/dist`). |
| `/api/*` | API de la Mini App, authentifiée par la signature `initData` de Telegram. |
| `GET /health` | Vérification que le Worker répond. |
| Cron toutes les 15 minutes | Cherche les décès sur Wikidata (P570) et les annonce dans le groupe (dans le sujet choisi avec `/ici` pour un groupe à sujets). |

La Mini App est ouverte par un lien `https://t.me/<bot>/<app>?startapp=<id du groupe>` : le
paramètre signé `start_param` désigne la partie, et le Worker vérifie auprès de Telegram que
l'utilisateur est membre du groupe (vérification gardée 24 h en cache).
