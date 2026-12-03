import * as db from "./db.js";
import type { Deps, LinkButton } from "./deps.js";
import type { Env } from "./env.js";

/** Posts in the chat's announcement topic (set with /ici), or in General if that topic is gone. */
export async function announce(env: Env, deps: Deps, chatId: number, text: string, button?: LinkButton, image?: string) {
  const threadId = await db.getAnnounceThread(env.DB, chatId);
  try {
    await deps.sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, text, threadId, button, image);
  } catch (err) {
    if (threadId === undefined) throw err;
    console.error(`Announcement topic ${threadId} of chat ${chatId} failed, posting in General`, err);
    await deps.sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, text, undefined, button, image);
  }
}
