import { deathOutcome, type IsoDate } from "../engine/index.js";
import { announce } from "./announce.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { deathText, voidedDeathText } from "./messages.js";
import { buildGameState } from "./state.js";

/**
 * Records deaths of people in a game's list and announces them in the group: the one path
 * for deaths found on Wikidata, reported with "Signaler le décès" or with the candle button.
 * A death before the game starts removes the person; any other pays the bets on them.
 * The caller has checked the deaths with canRecordDeath. Returns the messages sent.
 */
export async function recordDeaths(
  env: Env,
  deps: Deps,
  game: db.GameRow,
  deaths: { person: db.PersonRow; date: IsoDate }[],
  today: IsoDate,
): Promise<number> {
  const config = db.gameConfig(game);
  const texts: string[] = [];
  const paid: db.PersonRow[] = [];
  for (const { person, date } of deaths) {
    if (deathOutcome(config, date) === "voids") {
      await db.deletePerson(env.DB, game.id, person.id);
      texts.push(voidedDeathText(person.name, date, game.year));
    } else {
      await db.setDeathDate(env.DB, person.id, date, deps.now().getTime());
      paid.push(person);
    }
  }

  if (paid.length > 0) {
    await saveSummaries(env, deps, paid);
    const [people, bets, players] = await Promise.all([
      db.listPeople(env.DB, game.id),
      db.listBets(env.DB, game.id),
      db.listPlayers(env.DB, game.id),
    ]);
    const state = buildGameState(game, people, bets, players, today);
    for (const person of paid) texts.push(deathText(state, person.id));
  }

  for (const text of texts) {
    await announce(env, deps, game.chat_id, text).catch((err) =>
      console.error(`Could not announce a death in chat ${game.chat_id}`, err),
    );
  }
  return texts.length;
}

/** Stores the Wikipedia intro and picture of the people who just died, in one batch. */
async function saveSummaries(env: Env, deps: Deps, people: db.PersonRow[]) {
  const urls = [...new Set(people.filter((p) => p.wiki_url).map((p) => p.wiki_url!))];
  if (urls.length === 0) return;
  try {
    const summaries = await deps.fetchSummaries(urls);
    for (const person of people) {
      const summary = person.wiki_url ? summaries.get(person.wiki_url) : undefined;
      if (summary) await db.setWikiSummary(env.DB, person.id, summary.intro, summary.image);
    }
  } catch (err) {
    console.error("Could not fetch Wikipedia summaries", err);
  }
}
