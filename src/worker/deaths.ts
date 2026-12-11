import { ageAt, deathOutcome, isOpen, type IsoDate } from "../engine/index.js";
import type { DeathNews, NewsPlayer } from "../shared/api.js";
import { announce } from "./announce.js";
import { miniAppUrl } from "./bot.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { deathNewsText } from "./messages.js";
import { buildGameState } from "./state.js";
import type { WikiSummary } from "./wikidata.js";

/** Who died, as Wikidata and Wikipedia tell it. */
export interface DeathFacts {
  wikidataId: string;
  name: string;
  birthDate: IsoDate | null;
  deathDate: IsoDate;
  wikiUrl: string | null;
  summary: WikiSummary | null;
}

/**
 * Records a death in every game of a group and announces it: the one path for deaths found
 * by the periodic check and for those announced with the candle button. `rows` are the
 * person's alive rows in the group's games (none for someone outside every list).
 * - In the game of the death's year, the person dies and the bets on them pay.
 * - In a later game, the death came before it started: the person leaves it and the
 *   stakes are given back.
 * - In an earlier game, the person outlived it: the death is only noted.
 * A death found by the check (`announcedBy` null) on which nobody bet, in any game, is
 * recorded without an announcement: returns null.
 */
export async function recordDeath(
  env: Env,
  deps: Deps,
  chatId: number,
  facts: DeathFacts,
  rows: db.PersonRow[],
  today: IsoDate,
  announcedBy: string | null,
): Promise<db.DeathNewsRow | null> {
  const year = Number(facts.deathDate.slice(0, 4));
  const games = new Map((await db.listChatGames(env.DB, chatId)).map((g) => [g.id, g]));
  const deathGame = [...games.values()].find((g) => g.year === year) ?? null;

  let winners: NewsPlayer[] = [];
  const early = new Map<number, NewsPlayer>();
  const late = new Map<number, NewsPlayer>();
  const add = (list: Map<number, NewsPlayer>, bet: { user_id: number; stake: number; name: string | null }, y: number) => {
    const player = list.get(bet.user_id) ?? { playerId: bet.user_id, name: bet.name ?? "?", gain: 0, stake: 0, years: [] };
    if (list === early) player.stake += bet.stake;
    player.years = [...new Set([...player.years, y])].sort();
    list.set(bet.user_id, player);
  };

  let paidRow: db.PersonRow | null = null;
  let anyBet = false;
  for (const row of rows) {
    const game = games.get(row.game_id);
    if (!game) continue;
    const bets = await db.listBetsOnPerson(env.DB, row.id);
    if (bets.length > 0) anyBet = true;
    const outcome = deathOutcome(db.gameConfig(game), facts.deathDate);
    if (outcome === "pays") {
      await db.setDeathDate(env.DB, row.id, facts.deathDate);
      paidRow = row;
    } else if (outcome === "voids") {
      bets.forEach((b) => add(early, b, game.year));
      await db.deletePerson(env.DB, game.id, row.id);
    } else {
      bets.forEach((b) => add(late, b, game.year));
      await db.setDeathDate(env.DB, row.id, facts.deathDate);
    }
  }

  if (!anyBet && announcedBy === null) return null;

  if (paidRow && deathGame) {
    const [people, bets, players] = await Promise.all([
      db.listPeople(env.DB, deathGame.id),
      db.listBets(env.DB, deathGame.id),
      db.listPlayers(env.DB, deathGame.id),
    ]);
    const state = buildGameState(deathGame, people, bets, players, today);
    winners = state.bets
      .filter((b) => b.personId === paidRow!.id && b.gain > 0)
      .sort((a, b) => b.gain - a.gain)
      .map((b) => ({ playerId: b.playerId, name: b.playerName, gain: b.gain, stake: b.stake, years: [year] }));
  }
  // Those who had the person in the right year are only winners.
  const winnerIds = new Set(winners.map((w) => w.playerId));
  const others = (list: Map<number, NewsPlayer>) => [...list.values()].filter((p) => !winnerIds.has(p.playerId));

  const news = await db.insertDeathNews(env.DB, {
    chat_id: chatId,
    wikidata_id: facts.wikidataId,
    name: facts.name,
    birth_date: facts.birthDate,
    death_date: facts.deathDate,
    wiki_url: facts.wikiUrl,
    wiki_intro: facts.summary?.intro ?? null,
    wiki_image: facts.summary?.image ?? null,
    game_id: deathGame?.id ?? null,
    provisional: deathGame && winners.length > 0 && isOpen(db.gameConfig(deathGame), today) ? 1 : 0,
    winners_json: JSON.stringify(winners),
    early_json: JSON.stringify(others(early)),
    late_json: JSON.stringify(others(late)),
    announced_by_name: announcedBy,
    recorded_at: deps.now().getTime(),
  });
  const button = { text: "🕯️ Voir dans le Nécroloto", url: miniAppUrl(env, chatId, news.id) };
  await announce(env, deps, chatId, deathNewsText(toDeathNews(news, null)), button, news.wiki_image ?? undefined).catch((err) =>
    console.error(`Could not announce the death of ${facts.name} in chat ${chatId}`, err),
  );
  return news;
}

/** What the Mini App and the bot's message show of an announcement. */
export function toDeathNews(row: db.DeathNewsRow, myRank: DeathNews["myRank"]): DeathNews {
  const year = Number(row.death_date.slice(0, 4));
  return {
    id: row.id,
    name: row.name,
    birthDate: row.birth_date,
    deathDate: row.death_date,
    age: row.birth_date ? ageAt(row.birth_date, `${year}-01-15`) : null,
    wikiUrl: row.wiki_url,
    wikiIntro: row.wiki_intro,
    wikiImage: row.wiki_image,
    year,
    provisional: row.provisional === 1,
    winners: JSON.parse(row.winners_json),
    early: JSON.parse(row.early_json),
    late: JSON.parse(row.late_json),
    announcedBy: row.announced_by_name,
    myRank,
  };
}
