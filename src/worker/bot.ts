import { Bot, InlineKeyboard, type Context } from "grammy";
import { todayIn } from "../engine/index.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { phaseText, rankingText } from "./messages.js";
import { buildGameState } from "./state.js";

const HELP = [
  "Le Nécroloto se joue dans un groupe Telegram.",
  "",
  "/necroloto — ouvrir la partie de l'année",
  "/classement — afficher le classement",
  "/ici — publier les annonces de décès dans ce sujet du groupe",
  "/aide — cette aide",
].join("\n");

/** Link that opens the Mini App on this group's game, and on an announced death if given. */
export function miniAppUrl(env: Env, chatId: number, newsId?: number): string {
  const start = newsId === undefined ? `${chatId}` : `${chatId}_${newsId}`;
  return `https://t.me/${env.BOT_USERNAME}/${env.MINI_APP_NAME}?startapp=${start}`;
}

const isGroup = (ctx: Context) => ctx.chat?.type === "group" || ctx.chat?.type === "supergroup";

export function createBot(env: Env, deps: Deps): Bot {
  const bot = new Bot(env.TELEGRAM_BOT_TOKEN);

  async function currentGame(ctx: Context) {
    const today = todayIn(env.TIME_ZONE, deps.now());
    const title = ctx.chat && "title" in ctx.chat ? ctx.chat.title : undefined;
    const game = await db.getOrCreateGame(env.DB, ctx.chat!.id, Number(today.slice(0, 4)), title);
    return { game, today };
  }

  async function openGame(ctx: Context) {
    if (!isGroup(ctx)) {
      await ctx.reply(`Ajoutez-moi dans votre groupe puis tapez /necroloto là-bas.\n\n${HELP}`);
      return;
    }
    const { game, today } = await currentGame(ctx);
    const state = buildGameState(game, await db.listPeople(env.DB, game.id), [], [], today);
    let text = `🎲 <b>Nécroloto ${game.year}</b>\n${phaseText(state.game.phase, game.year)}`;
    // In December, the next game is open for preparation.
    if (today.slice(5, 7) === "12") {
      text += `\n\n🆕 La partie ${game.year + 1} est ouverte : ajoutez des People et pariez jusqu'au 15 janvier.`;
    }
    await ctx.reply(text, {
      parse_mode: "HTML",
      // Telegram allows web_app buttons only in private chats: a t.me link opens the Mini App in groups.
      reply_markup: new InlineKeyboard().url("Ouvrir le Nécroloto", miniAppUrl(env, ctx.chat!.id)),
    });
  }

  bot.command(["start", "necroloto"], openGame);
  bot.command("aide", (ctx) => ctx.reply(HELP));
  bot.command("classement", async (ctx) => {
    if (!isGroup(ctx)) return ctx.reply(HELP);
    const { game, today } = await currentGame(ctx);
    const [people, bets, players] = await Promise.all([
      db.listPeople(env.DB, game.id),
      db.listBets(env.DB, game.id),
      db.listPlayers(env.DB, game.id),
    ]);
    await ctx.reply(rankingText(buildGameState(game, people, bets, players, today)), { parse_mode: "HTML" });
  });

  bot.command("ici", async (ctx) => {
    if (!isGroup(ctx)) return ctx.reply(HELP);
    // In a forum, message_thread_id is also set on replies outside topics: only topic messages count.
    const threadId = ctx.msg.is_topic_message ? ctx.msg.message_thread_id : undefined;
    await db.setAnnounceThread(env.DB, ctx.chat.id, threadId);
    await ctx.reply(
      threadId === undefined
        ? "📣 Les annonces de décès seront publiées dans le fil principal du groupe."
        : "📣 Les annonces de décès seront publiées dans ce sujet.",
    );
  });

  bot.catch((err) => console.error("Bot error", err.error));
  return bot;
}
