import { canRecordDeath, deathOutcome, todayIn } from "../engine/index.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { deathText, voidedDeathText } from "./messages.js";
import { buildGameState } from "./state.js";

/**
 * Periodic check (every 15 minutes): records the deaths Wikidata knows about and announces them in each group.
 * Next year's games are checked too (a death before they start removes the person), and
 * the previous year's in January, for late Wikidata updates.
 */
export async function checkDeaths(env: Env, deps: Deps): Promise<number> {
  const today = todayIn(env.TIME_ZONE, deps.now());
  const year = Number(today.slice(0, 4));
  const years = today.slice(5, 7) === "01" ? [year - 1, year, year + 1] : [year, year + 1];

  const games = new Map((await db.listGamesOfYears(env.DB, years)).map((g) => [g.id, g]));
  await resolveWikidataIds(env, deps, [...games.keys()]);
  const alive = await db.listAliveWithWikidata(env.DB, [...games.keys()]);
  if (alive.length === 0) return 0;
  const deaths = await deps.fetchDeathDates([...new Set(alive.map((p) => p.wikidata_id!))]);

  const messages: { chatId: number; text: string }[] = [];
  const paidByGame = new Map<number, number[]>();
  for (const person of alive) {
    const date = deaths.get(person.wikidata_id!);
    const game = games.get(person.game_id)!;
    const config = db.gameConfig(game);
    if (!date || !canRecordDeath(config, today, db.toPerson(person), date).ok) continue;
    if (deathOutcome(config, date) === "voids") {
      await db.deletePerson(env.DB, game.id, person.id);
      messages.push({ chatId: game.chat_id, text: voidedDeathText(person.name, date, game.year) });
    } else {
      await db.setDeathDate(env.DB, person.id, date);
      paidByGame.set(game.id, [...(paidByGame.get(game.id) ?? []), person.id]);
    }
  }

  for (const [gameId, personIds] of paidByGame) {
    const game = games.get(gameId)!;
    const [people, bets, players] = await Promise.all([
      db.listPeople(env.DB, gameId),
      db.listBets(env.DB, gameId),
      db.listPlayers(env.DB, gameId),
    ]);
    const state = buildGameState(game, people, bets, players, today);
    for (const personId of personIds) messages.push({ chatId: game.chat_id, text: deathText(state, personId) });
  }

  for (const { chatId, text } of messages) {
    await announce(env, deps, chatId, text).catch((err) =>
      console.error(`Could not announce death in chat ${chatId}`, err),
    );
  }
  return messages.length;
}

/** Finds the Wikidata id of people who only have a Wikipedia link, so they are watched too. */
async function resolveWikidataIds(env: Env, deps: Deps, gameIds: number[]) {
  const missing = await db.listMissingWikidata(env.DB, gameIds);
  if (missing.length === 0) return;
  try {
    const found = await deps.lookupWikipediaMany([...new Set(missing.map((p) => p.wiki_url!))]);
    for (const person of missing) {
      const qid = found.get(person.wiki_url!)?.wikidataId;
      if (qid) await db.setWikidataId(env.DB, person.id, qid);
    }
  } catch (err) {
    console.error("Could not resolve Wikidata ids", err);
  }
}

/** Posts in the chat's announcement topic, or in General if that topic is gone. */
async function announce(env: Env, deps: Deps, chatId: number, text: string) {
  const threadId = await db.getAnnounceThread(env.DB, chatId);
  try {
    await deps.sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, text, threadId);
  } catch (err) {
    if (threadId === undefined) throw err;
    console.error(`Announcement topic ${threadId} of chat ${chatId} failed, posting in General`, err);
    await deps.sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, text);
  }
}
