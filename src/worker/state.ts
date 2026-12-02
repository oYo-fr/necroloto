import { computeGame, isOpen, phaseOn, refDate, type IsoDate } from "../engine/index.js";
import { gameConfig, toPerson, type GameRow, type PersonRow, type PlayerRow } from "./db.js";
import type { Bet } from "../engine/index.js";
import type { GameState } from "../shared/api.js";

/** Everything the Mini App shows for a game, computed by the engine. */
export function buildGameState(
  game: GameRow,
  peopleRows: PersonRow[],
  bets: Bet[],
  players: PlayerRow[],
  today: IsoDate,
): GameState {
  const config = gameConfig(game);
  const phase = phaseOn(config, today);
  // A player is a member of the group with at least one bet.
  const playerIds = [...new Set(bets.map((b) => b.playerId))];
  const names = new Map(players.map((p) => [String(p.user_id), p.name]));
  const nameOf = (id: string) => names.get(id) ?? "?";

  const people = peopleRows.map(toPerson);
  const { peopleStats, betResults, ranking } = computeGame(config, people, playerIds, bets);

  return {
    game: {
      id: game.id,
      year: game.year,
      budget: game.budget,
      chatTitle: game.chat_title,
      phase,
      open: isOpen(config, today),
      today,
      refDate: refDate(config),
    },
    people: peopleRows.map((row) => {
      const s = peopleStats.get(String(row.id))!;
      return {
        id: row.id,
        name: row.name,
        birthDate: row.birth_date,
        deathDate: row.death_date,
        wikiUrl: row.wiki_url,
        addedBy: row.added_by,
        age: s.age,
        necroScore: s.necroScore,
        odds: s.odds,
        betCount: s.betCount,
        deadInGame: s.deadInGame,
        wikiIntro: row.wiki_intro,
        wikiImage: row.wiki_image,
      };
    }),
    bets: betResults.map((b) => ({
      playerId: Number(b.playerId),
      playerName: nameOf(b.playerId),
      personId: Number(b.personId),
      stake: b.stake,
      necroScore: b.necroScore,
      odds: b.odds,
      value: b.value,
      gain: b.gain,
    })),
    ranking: ranking.map((p) => ({ ...p, playerId: Number(p.playerId), name: nameOf(p.playerId) })),
  };
}

export type { GameState };
