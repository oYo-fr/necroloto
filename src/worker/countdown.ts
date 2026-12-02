import { betDaysLeft, todayIn } from "../engine/index.js";
import { announce } from "./announce.js";
import { miniAppUrl } from "./bot.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { countdownText } from "./messages.js";

/**
 * Run at midnight (Paris time): from January 1st to 15th, tells every group how many days
 * are left to place bets. Groups that played last year or prepared this year's game count.
 */
export async function sendCountdown(env: Env, deps: Deps): Promise<number> {
  const today = todayIn(env.TIME_ZONE, deps.now());
  const year = Number(today.slice(0, 4));
  const days = betDaysLeft({ year, budget: 0 }, today);
  if (days === null) return 0;

  const chatIds = new Set((await db.listGamesOfYears(env.DB, [year - 1, year])).map((g) => g.chat_id));
  const text = countdownText(year, days);
  for (const chatId of chatIds) {
    await announce(env, deps, chatId, text, { text: "Ouvrir le Nécroloto", url: miniAppUrl(env, chatId) }).catch((err) =>
      console.error(`Could not send the countdown to chat ${chatId}`, err),
    );
  }
  return chatIds.size;
}
