/** Contract between the Worker's API and the Mini App. No runtime code: types only. */

export type Phase = "before" | "launch" | "running" | "over";

export interface GameInfo {
  id: number;
  year: number;
  budget: number;
  chatTitle: string | null;
  phase: Phase;
  /** People and bets can still be added and changed (until January 15th). */
  open: boolean;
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
  /** First paragraph of the Wikipedia article, fetched when the death was recorded. */
  wikiIntro: string | null;
  /** Main picture of the Wikipedia article, fetched with the intro. */
  wikiImage: string | null;
}

/** Recent death of someone who was not in the list, announced by a member. */
export interface ExternalDeathView {
  id: number;
  name: string;
  birthDate: string | null;
  deathDate: string;
  wikiUrl: string;
  wikiIntro: string | null;
  wikiImage: string | null;
  announcedBy: string;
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
  /**
   * `isPlayer`: the caller already has a player in this game (bets, or a claimed import).
   * `unseenDeaths`: people whose recent death the caller has not seen announced in the
   * Mini App yet, oldest death first. `unseenExternalDeaths`: the same for `externalDeaths`.
   */
  me: { id: number; isPlayer: boolean; unseenDeaths: number[]; unseenExternalDeaths: number[] };
  /** Deaths of people outside the list announced in the last 30 days, oldest first. */
  externalDeaths: ExternalDeathView[];
}

/**
 * Players imported from a spreadsheet have a negative id until a group member claims
 * them ("C'est moi"), which gives them that member's Telegram id.
 */
export const isImportedPlayer = (playerId: number) => playerId < 0;

export interface GamesResponse {
  /** Years the Mini App can show, newest first. */
  years: number[];
  currentYear: number;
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
  | "death_outside_game"
  | "year_unavailable"
  | "already_player"
  | "not_claimable"
  | "wiki_not_found"
  | "already_announced"
  | "death_date_needed";
