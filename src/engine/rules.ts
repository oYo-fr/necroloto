import { gameEnd, gameStart, isOpen } from "./dates.js";
import { diedDuringGame } from "./scoring.js";
import type { Bet, GameConfig, IsoDate, Person } from "./types.js";

export type RuleError =
  | "not_in_launch_phase"
  | "person_died"
  | "person_died_before_game"
  | "invalid_stake"
  | "over_budget"
  | "unknown_person"
  | "invalid_date"
  | "death_outside_game";

export type RuleCheck = { ok: true } | { ok: false; error: RuleError };

const ok: RuleCheck = { ok: true };
const fail = (error: RuleError): RuleCheck => ({ ok: false, error });

/** People can be added until January 15th, if they were alive when the game started. */
export function canAddPerson(config: GameConfig, today: IsoDate, person: Person): RuleCheck {
  if (!isOpen(config, today)) return fail("not_in_launch_phase");
  if (person.deathDate && !diedDuringGame(config, person)) return fail("person_died_before_game");
  if (person.deathDate) return fail("person_died");
  return ok;
}

/** People can be edited until January 15th, unless they already died. */
export function canEditPerson(config: GameConfig, today: IsoDate, person: Person): RuleCheck {
  if (!isOpen(config, today)) return fail("not_in_launch_phase");
  if (person.deathDate) return fail("person_died");
  return ok;
}

/**
 * Checks that a player may set their bet on `person` to `stake` (0 removes the bet).
 * A player has at most one bet per person: betting more means raising that stake.
 * Bets on a person who already died are locked.
 */
export function canSetBet(
  config: GameConfig,
  today: IsoDate,
  person: Person | undefined,
  playerBets: readonly Bet[],
  stake: number,
): RuleCheck {
  if (!isOpen(config, today)) return fail("not_in_launch_phase");
  if (!person) return fail("unknown_person");
  if (person.deathDate) return fail("person_died");
  if (!Number.isInteger(stake) || stake < 0) return fail("invalid_stake");
  const others = playerBets
    .filter((b) => b.personId !== person.id)
    .reduce((total, b) => total + b.stake, 0);
  if (others + stake > config.budget) return fail("over_budget");
  return ok;
}

/**
 * What a death on `deathDate` does to a game:
 * - "pays": during the game year, bets on the person pay out;
 * - "voids": before the game started, the person leaves the game and stakes are given back;
 * - "outside": after the game year, nothing.
 */
export type DeathOutcome = "pays" | "voids" | "outside";

export function deathOutcome(config: GameConfig, deathDate: IsoDate): DeathOutcome {
  if (deathDate < gameStart(config)) return "voids";
  if (deathDate > gameEnd(config)) return "outside";
  return "pays";
}

/**
 * Checks that `person` may be recorded as dead on `deathDate`, by hand or by the
 * Wikidata check. The date cannot be in the future, and a death after the game
 * year does not count.
 */
export function canRecordDeath(
  config: GameConfig,
  today: IsoDate,
  person: Person,
  deathDate: IsoDate,
): RuleCheck {
  if (person.deathDate) return fail("person_died");
  if (deathDate > today || deathDate < person.birthDate) return fail("invalid_date");
  if (deathOutcome(config, deathDate) === "outside") return fail("death_outside_game");
  return ok;
}
