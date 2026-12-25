import { Hono, type Context } from "hono";
import { webhookCallback } from "grammy";
import { createApi } from "./api.js";
import { createBot } from "./bot.js";
import { sendCountdown, sendNewYear } from "./countdown.js";
import { sendBetNews } from "./bet-news.js";
import { checkDeaths } from "./cron.js";
import { liveDeps, type Deps } from "./deps.js";
import type { Env } from "./env.js";

export function createApp(deps: Deps) {
  const app = new Hono<{ Bindings: Env }>();
  // One bot per isolate: grammY calls getMe once, on the first update.
  let webhook: { token: string; handle: (c: Context) => Promise<Response> } | undefined;

  app.route("/api", createApi(deps));

  // Telegram calls this for every update, with the secret given to setWebhook.
  app.post("/telegram/webhook", async (c) => {
    // Checked before grammY, which would otherwise call Telegram for unauthenticated requests.
    if (c.req.header("X-Telegram-Bot-Api-Secret-Token") !== c.env.TELEGRAM_WEBHOOK_SECRET) {
      return c.text("unauthorized", 401);
    }
    if (webhook?.token !== c.env.TELEGRAM_BOT_TOKEN) {
      const bot = createBot(c.env, deps);
      webhook = { token: c.env.TELEGRAM_BOT_TOKEN, handle: webhookCallback(bot, "hono") };
    }
    return webhook.handle(c);
  });

  app.get("/health", (c) => c.text("ok"));
  return app;
}

/** Must match wrangler.toml: 23:00 UTC is midnight in Paris in winter (UTC+1). */
const COUNTDOWN_CRON = "0 23 * * *";
/** Must match wrangler.toml: 22:59 UTC on December 31st is 23:59 in Paris. */
const NEW_YEAR_CRON = "59 22 31 12 *";

const app = createApp(liveDeps);

export default {
  fetch: app.fetch,
  scheduled(controller, env, ctx) {
    if (controller.cron === NEW_YEAR_CRON) {
      // Cron triggers fire on the minute: wait for 23:59:59.
      const wait = Math.max(0, 59_000 - (Date.now() % 60_000));
      ctx.waitUntil(
        new Promise((resolve) => setTimeout(resolve, wait))
          .then(() => sendNewYear(env, liveDeps))
          .then((n) => console.log(`New year wished to ${n} chats`)),
      );
    } else if (controller.cron === COUNTDOWN_CRON) {
      ctx.waitUntil(sendCountdown(env, liveDeps).then((n) => console.log(`Countdown sent to ${n} chats`)));
    } else {
      // Every minute: the bets to tell; every 15 minutes, the deaths.
      ctx.waitUntil(sendBetNews(env, liveDeps).then((n) => n > 0 && console.log(`Bet news sent: ${n}`)));
      if (new Date(controller.scheduledTime).getUTCMinutes() % 15 === 0) {
        ctx.waitUntil(checkDeaths(env, liveDeps).then((n) => console.log(`Deaths recorded: ${n}`)));
      }
    }
  },
} satisfies ExportedHandler<Env>;
