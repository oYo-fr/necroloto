import { betDaysLeft, todayIn } from "../engine/index.js";
import { announce } from "./announce.js";
import { miniAppUrl } from "./bot.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { bettingOpenText, countdownText } from "./messages.js";

/**
 * Run at midnight (Paris time). On December 1st, tells every group that next year's bets
 * are open; from January 1st to 15th, how many days are left to place them.
 * Returns the groups told.
 */
export async function sendCountdown(env: Env, deps: Deps): Promise<number> {
  const today = todayIn(env.TIME_ZONE, deps.now());
  const year = Number(today.slice(0, 4));
  const days = betDaysLeft({ year, budget: 0 }, today);
  const text = today.slice(5) === "12-01" ? bettingOpenText(year + 1) : days !== null ? countdownText(year, days) : null;
  if (text === null) return 0;

  const chatIds = await db.listChats(env.DB);
  for (const chatId of chatIds) {
    await announce(env, deps, chatId, text, { text: "Ouvrir le Nécroloto", url: miniAppUrl(env, chatId) }).catch((err) =>
      console.error(`Could not send the countdown to chat ${chatId}`, err),
    );
  }
  return chatIds.length;
}
