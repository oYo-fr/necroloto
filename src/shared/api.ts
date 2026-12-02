/** Contract between the Worker's API and the Mini App. No runtime code: types only. */

export type Phase = "before" | "launch" | "running" | "over";

export interface GameInfo {
  id: number;
  year: number;
  budget: number;
  chatTitle: string | null;
  phase: Phase;
  /** Today in the game's time zone, `YYYY-MM-DD`. */
  today: string;
  refDate: string;
}

export interface PersonView {
  id: number;
  name: string;
  birthDate: string;
  deathDate: string | null;
  wikiUrl: string | null;
  addedBy: number;
  age: number;
  necroScore: number;
  odds: number;
  betCount: number;
  deadInGame: boolean;
}

export interface BetView {
  playerId: number;
  playerName: string;
  personId: number;
  stake: number;
  necroScore: number;
  odds: number;
  value: number;
  gain: number;
}

export interface PlayerView {
  playerId: number;
  name: string;
  gains: number;
  stake: number;
  available: number;
  betCount: number;
  avgStake: number;
  necroScores: number;
  avgNecroScore: number;
}

export interface GameState {
  game: GameInfo;
  people: PersonView[];
  bets: BetView[];
  ranking: PlayerView[];
}

export interface GameResponse extends GameState {
  me: { id: number };
}

export interface WikiPerson {
  wikidataId: string;
  name: string | null;
  birthDate: string | null;
  deathDate: string | null;
}

export type ApiErrorCode =
  | "unauthorized"
  | "no_game"
  | "not_a_member"
  | "bad_request"
  | "not_found"
  | "duplicate_person"
  | "not_in_launch_phase"
  | "person_died"
  | "person_died_before_game"
  | "invalid_stake"
  | "over_budget"
  | "unknown_person"
  | "invalid_date"
  | "death_outside_game";
