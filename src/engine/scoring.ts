import { ageAt, gameEnd, gameStart, refDate } from "./dates.js";
import type {
  Bet,
  BetResult,
  GameConfig,
  Person,
  PersonStats,
  PlayerStats,
} from "./types.js";

export function diedDuringGame(config: GameConfig, person: Person): boolean {
  const d = person.deathDate;
  return !!d && d >= gameStart(config) && d <= gameEnd(config);
}

/**
 * Age, NecroScore and odds of every person.
 * - NecroScore = age of the oldest person − age + 1 (the oldest scores 1).
 * - Odds = number of players ÷ number of bets on the person (0 without bets).
 */
export function computePeopleStats(
  config: GameConfig,
  people: readonly Person[],
  bets: readonly Bet[],
  playerCount: number,
): Map<string, PersonStats> {
  const ref = refDate(config);
  const ages = new Map(people.map((p) => [p.id, ageAt(p.birthDate, ref)]));
  const maxAge = Math.max(...ages.values());

  const betCounts = new Map<string, number>();
  for (const b of bets) betCounts.set(b.personId, (betCounts.get(b.personId) ?? 0) + 1);

  const stats = new Map<string, PersonStats>();
  for (const p of people) {
    const age = ages.get(p.id)!;
    const betCount = betCounts.get(p.id) ?? 0;
    stats.set(p.id, {
      personId: p.id,
      age,
      necroScore: maxAge - age + 1,
      odds: betCount > 0 ? playerCount / betCount : 0,
      betCount,
      deadInGame: diedDuringGame(config, p),
    });
  }
  return stats;
}

/** Value = stake × NecroScore × odds; gain = value when the person died during the game. */
export function computeBetResults(
  bets: readonly Bet[],
  peopleStats: ReadonlyMap<string, PersonStats>,
): BetResult[] {
  return bets.map((b) => {
    const s = peopleStats.get(b.personId);
    if (!s) throw new Error(`Bet on unknown person ${b.personId}`);
    const value = b.stake * s.necroScore * s.odds;
    return { ...b, necroScore: s.necroScore, odds: s.odds, value, gain: s.deadInGame ? value : 0 };
  });
}

export function computePlayerStats(
  config: GameConfig,
  playerIds: readonly string[],
  results: readonly BetResult[],
): PlayerStats[] {
  return playerIds.map((playerId) => {
    const own = results.filter((r) => r.playerId === playerId);
    const stake = sum(own.map((r) => r.stake));
    const necroScores = sum(own.map((r) => r.necroScore));
    const betCount = own.length;
    return {
      playerId,
      gains: sum(own.map((r) => r.gain)),
      stake,
      available: config.budget - stake,
      betCount,
      avgStake: betCount ? stake / betCount : 0,
      necroScores,
      avgNecroScore: betCount ? necroScores / betCount : 0,
    };
  });
}

/** Players sorted by gains, highest first. */
export function ranking(stats: readonly PlayerStats[]): PlayerStats[] {
  return [...stats].sort((a, b) => b.gains - a.gains);
}

/** Runs the whole computation for a game. */
export function computeGame(
  config: GameConfig,
  people: readonly Person[],
  playerIds: readonly string[],
  bets: readonly Bet[],
) {
  const peopleStats = computePeopleStats(config, people, bets, playerIds.length);
  const betResults = computeBetResults(bets, peopleStats);
  const playerStats = computePlayerStats(config, playerIds, betResults);
  return { peopleStats, betResults, playerStats, ranking: ranking(playerStats) };
}

function sum(xs: readonly number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}
