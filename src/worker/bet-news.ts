import { announce } from "./announce.js";
import { miniAppUrl } from "./bot.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { betNewsText, type BetChange } from "./messages.js";

/** A player's bets are told once they have not changed any for this long. */
export const BET_NEWS_DELAY_MS = 5 * 60_000;

/**
 * Tells in each group the bets of players who stopped changing them 5 minutes ago: one message
 * per player, with the picture of the People they put the most on. Returns the messages sent.
 */
export async function sendBetNews(env: Env, deps: Deps): Promise<number> {
  const pending = await db.takeSettledBets(env.DB, deps.now().getTime() - BET_NEWS_DELAY_MS);
  const byPlayer = new Map<string, db.PendingBetRow[]>();
  for (const row of pending) {
    const key = `${row.game_id}:${row.user_id}`;
    byPlayer.set(key, [...(byPlayer.get(key) ?? []), row]);
  }

  let sent = 0;
  for (const rows of byPlayer.values()) {
    const { game_id: gameId, user_id: userId } = rows[0]!;
    const game = await db.findGameById(env.DB, gameId);
    if (!game) continue;
    const [people, bets, players] = await Promise.all([
      db.listPeople(env.DB, gameId),
      db.listBets(env.DB, gameId),
      db.listPlayers(env.DB, gameId),
    ]);
    const changes: (BetChange & { image: string | null })[] = [];
    for (const row of rows) {
      const person = people.find((p) => p.id === row.person_id);
      if (!person) continue;
      const stake = bets.find((b) => b.playerId === String(userId) && b.personId === String(row.person_id))?.stake ?? 0;
      // Changed back to where it was: nothing to tell.
      if (stake === row.old_stake) continue;
      changes.push({ person: person.name, oldStake: row.old_stake, stake, image: person.wiki_image });
    }
    if (changes.length === 0) continue;
    const player = players.find((p) => p.user_id === userId)?.name ?? "Quelqu'un";
    const image = [...changes].sort((a, b) => b.stake - a.stake).find((c) => c.image && c.stake > 0)?.image;
    const button = { text: "🎯 Voir les paris", url: miniAppUrl(env, game.chat_id) };
    try {
      await announce(env, deps, game.chat_id, betNewsText(player, changes), button, image ?? undefined);
      sent++;
    } catch (err) {
      console.error(`Could not tell the bets of ${userId} in chat ${game.chat_id}`, err);
    }
  }
  return sent;
}
