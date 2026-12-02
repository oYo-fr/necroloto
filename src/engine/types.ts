/** A calendar date as an ISO string, `YYYY-MM-DD`. */
export type IsoDate = string;

export interface GameConfig {
  /** Calendar year the game covers. */
  year: number;
  /** Stake points each player can spread over their bets. */
  budget: number;
}

export interface Person {
  id: string;
  name: string;
  birthDate: IsoDate;
  deathDate?: IsoDate | null;
  wikiUrl?: string | null;
}

export interface Bet {
  playerId: string;
  personId: string;
  stake: number;
}

export interface PersonStats {
  personId: string;
  age: number;
  necroScore: number;
  /** Number of players ÷ number of bets on this person; 0 when nobody bet on them. */
  odds: number;
  betCount: number;
  /** True when the person died during the game year (their bets pay out). */
  deadInGame: boolean;
}

export interface BetResult extends Bet {
  necroScore: number;
  odds: number;
  value: number;
  gain: number;
}

export interface PlayerStats {
  playerId: string;
  gains: number;
  stake: number;
  available: number;
  betCount: number;
  avgStake: number;
  necroScores: number;
  avgNecroScore: number;
}

export type Phase = "before" | "launch" | "running" | "over";
