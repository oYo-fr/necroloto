import { canRecordDeath, todayIn } from "../engine/index.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { deathText } from "./messages.js";
import { buildGameState } from "./state.js";

/**
 * Daily check: records the deaths Wikidata knows about and announces them in each group.
 * Games of the previous year are still checked in January, for late Wikidata updates.
 */
export async function checkDeaths(env: Env, deps: Deps): Promise<number> {
  const today = todayIn(env.TIME_ZONE, deps.now());
  const year = Number(today.slice(0, 4));
  const years = today.slice(5, 7) === "01" ? [year, year - 1] : [year];

  const games = new Map((await db.listGamesOfYears(env.DB, years)).map((g) => [g.id, g]));
  const alive = await db.listAliveWithWikidata(env.DB, [...games.keys()]);
  if (alive.length === 0) return 0;
  const deaths = await deps.fetchDeathDates([...new Set(alive.map((p) => p.wikidata_id!))]);

  const deadByGame = new Map<number, number[]>();
  for (const person of alive) {
    const date = deaths.get(person.wikidata_id!);
    const game = games.get(person.game_id)!;
    if (!date || !canRecordDeath(db.gameConfig(game), today, db.toPerson(person), date).ok) continue;
    await db.setDeathDate(env.DB, person.id, date);
    deadByGame.set(game.id, [...(deadByGame.get(game.id) ?? []), person.id]);
  }

  let recorded = 0;
  for (const [gameId, personIds] of deadByGame) {
    const game = games.get(gameId)!;
    const [people, bets, players] = await Promise.all([
      db.listPeople(env.DB, gameId),
      db.listBets(env.DB, gameId),
      db.listPlayers(env.DB, gameId),
    ]);
    const state = buildGameState(game, people, bets, players, today);
    for (const personId of personIds) {
      recorded++;
      await deps
        .sendMessage(env.TELEGRAM_BOT_TOKEN, game.chat_id, deathText(state, personId))
        .catch((err) => console.error(`Could not announce death in chat ${game.chat_id}`, err));
    }
  }
  return recorded;
}
