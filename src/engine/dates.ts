import type { GameConfig, IsoDate, Phase } from "./types.js";

/** Age in completed years at `on`, like Excel's DATEDIF(birth, on, "Y"). */
export function ageAt(birth: IsoDate, on: IsoDate): number {
  const [by, bm, bd] = parse(birth);
  const [oy, om, od] = parse(on);
  let age = oy - by;
  if (om < bm || (om === bm && od < bd)) age--;
  return age;
}

/** Ages are computed and bets are frozen on this date (January 15th). */
export function refDate(config: GameConfig): IsoDate {
  return `${config.year}-01-15`;
}

export function gameStart(config: GameConfig): IsoDate {
  return `${config.year}-01-01`;
}

export function gameEnd(config: GameConfig): IsoDate {
  return `${config.year}-12-31`;
}

/**
 * Phase of the game on `today`. "before" is the preparation before January 1st, the
 * launch phase runs from January 1st to January 15th inclusive, and bets are frozen
 * from January 16th.
 */
export function phaseOn(config: GameConfig, today: IsoDate): Phase {
  if (today < gameStart(config)) return "before";
  if (today <= refDate(config)) return "launch";
  if (today <= gameEnd(config)) return "running";
  return "over";
}

/** People and bets can be added and changed until January 15th inclusive, from any earlier date. */
export function isOpen(config: GameConfig, today: IsoDate): boolean {
  return today <= refDate(config);
}

/**
 * Days left to place bets, today included, during the launch phase (15 on January 1st,
 * 1 on January 15th); null outside it.
 */
export function betDaysLeft(config: GameConfig, today: IsoDate): number | null {
  if (phaseOn(config, today) !== "launch") return null;
  return parse(refDate(config))[2] - parse(today)[2] + 1;
}

/** Time of day as `HH:MM` in the given IANA time zone. */
export function clockIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
}

/**
 * Year whose review players are invited to: from December 31st at 23:59 (when the bot wishes
 * a happy new year) to the end of January. Null the rest of the year.
 */
export function retroYear(today: IsoDate, clock: string): number | null {
  const year = Number(today.slice(0, 4));
  if (today.slice(5) === "12-31" && clock >= "23:59") return year;
  if (today.slice(5, 7) === "01") return year - 1;
  return null;
}

/** A game can be reviewed once it is over, or from December 31st at 23:59. */
export function canReview(gameYear: number, today: IsoDate, clock: string): boolean {
  return gameYear < Number(today.slice(0, 4)) || retroYear(today, clock) === gameYear;
}

/** Today's date as `YYYY-MM-DD` in the given IANA time zone. */
export function todayIn(timeZone: string, now: Date = new Date()): IsoDate {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
}

function parse(date: IsoDate): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new Error(`Invalid date: ${date}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}
