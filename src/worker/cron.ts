import { canRecordDeath, todayIn } from "../engine/index.js";
import * as db from "./db.js";
import { recordDeaths } from "./deaths.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";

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

  const byGame = new Map<number, { person: db.PersonRow; date: string }[]>();
  for (const person of alive) {
    const date = deaths.get(person.wikidata_id!);
    const game = games.get(person.game_id)!;
    if (!date || !canRecordDeath(db.gameConfig(game), today, db.toPerson(person), date).ok) continue;
    byGame.set(game.id, [...(byGame.get(game.id) ?? []), { person, date }]);
  }

  let sent = 0;
  for (const [gameId, found] of byGame) sent += await recordDeaths(env, deps, games.get(gameId)!, found, today);
  return sent;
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
