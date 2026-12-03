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
  /** Main picture of the Wikipedia article, for the avatar. */
  wikiImage: string | null;
  addedBy: number;
  age: number;
  necroScore: number;
  odds: number;
  betCount: number;
  deadInGame: boolean;
}

/** A player in one of the lists of a death announcement. */
export interface NewsPlayer {
  playerId: number;
  name: string;
  /** Winners: what the bet pays (provisional until January 15th); others: 0. */
  gain: number;
  /** Winners and `early`: the stake on the person (given back for `early`); `late`: 0. */
  stake: number;
  /** `early` and `late`: the games where they had the person. */
  years: number[];
}

/**
 * Death of someone, announced once to each member of the group: in the bot's message, and
 * in the Mini App when they open it. Covers every game of the group the person was in.
 */
export interface DeathNews {
  id: number;
  name: string;
  birthDate: string | null;
  deathDate: string;
  /** Age on January 15th of the death's year, as in the game. */
  age: number | null;
  wikiUrl: string | null;
  /** First paragraph and main picture of the Wikipedia article. */
  wikiIntro: string | null;
  wikiImage: string | null;
  /** The death's year: the game where bets on the person pay. */
  year: number;
  /** The death happened before January 15th: gains are provisional and the bets locked. */
  provisional: boolean;
  /** Had the person in the death's year, and win. */
  winners: NewsPlayer[];
  /** Had the person in a later game only ("avant l'heure, c'est pas l'heure"). */
  early: NewsPlayer[];
  /** Had the person in earlier games only ("après l'heure, c'est plus l'heure"). */
  late: NewsPlayer[];
  /** Member who announced it with the candle button; null when the bot found it. */
  announcedBy: string | null;
  /** The caller's place in the death year's ranking, when they are among the winners. */
  myRank: { rank: number; of: number } | null;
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
   * `unseenDeaths`: recent deaths, of any year, the caller has not seen announced in the
   * Mini App yet, oldest death first.
   */
  /** When deaths were last checked on Wikidata (ISO date and time), if ever. */
  lastDeathCheck: string | null;
  me: {
    id: number;
    isPlayer: boolean;
    unseenDeaths: DeathNews[];
    /** In January, the finished year whose review the caller (a player of it) has not seen. */
    unseenRetro: number | null;
  };
}

/**
 * Players imported from a spreadsheet have a negative id until a group member claims
 * them ("C'est moi"), which gives them that member's Telegram id.
 */
export const isImportedPlayer = (playerId: number) => playerId < 0;

/** Review of a finished game, for one player: the Mini App shows it as a series of windows. */
export interface RetroView {
  year: number;
  /** Deaths the player won on, by death date. */
  found: DeathNews[];
  /** Deaths others won on but not the player, by death date. */
  missed: DeathNews[];
  /** The player's People who died after the game, by death date (one `late` entry: the player). */
  late: DeathNews[];
  /** The player's gains and place, and the final ranking. */
  myGains: number;
  myRank: { rank: number; of: number } | null;
  ranking: { playerId: number; name: string; gains: number }[];
}

export interface GamesResponse {
  /** Years the Mini App can show, newest first. */
  years: number[];
  currentYear: number;
}

/** A Wikipedia article proposed when announcing a death by name. */
export interface WikiCandidate {
  url: string;
  title: string;
  description: string | null;
  image: string | null;
}

/** What the candle button shows before announcing: the person, and whether they died. */
export interface DeathPreview {
  url: string;
  name: string;
  birthDate: string | null;
  /** Null when Wikidata does not know of a death (yet). */
  deathDate: string | null;
  intro: string | null;
  image: string | null;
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
  | "year_unavailable"
  | "already_player"
  | "not_claimable"
  | "wiki_not_found"
  | "already_announced"
  | "death_not_confirmed";
