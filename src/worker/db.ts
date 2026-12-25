import type { Bet, GameConfig, IsoDate, Person } from "../engine/index.js";
import type { NewsPlayer } from "../shared/api.js";

export type { NewsPlayer };

export interface GameRow {
  id: number;
  chat_id: number;
  year: number;
  budget: number;
  chat_title: string | null;
}

export interface PersonRow {
  id: number;
  game_id: number;
  name: string;
  birth_date: IsoDate;
  death_date: IsoDate | null;
  wiki_url: string | null;
  wikidata_id: string | null;
  added_by: number;
  /** Wikipedia picture: NULL not looked up yet, '' none. */
  wiki_image: string | null;
}

export interface PlayerRow {
  user_id: number;
  name: string;
}

export const DEFAULT_BUDGET = 20;

export function gameConfig(game: GameRow): GameConfig {
  return { year: game.year, budget: game.budget };
}

export function toPerson(row: PersonRow): Person {
  return {
    id: String(row.id),
    name: row.name,
    birthDate: row.birth_date,
    deathDate: row.death_date,
    wikiUrl: row.wiki_url,
  };
}

// --- Games ---------------------------------------------------------------

export async function getOrCreateGame(
  db: D1Database,
  chatId: number,
  year: number,
  chatTitle?: string,
): Promise<GameRow> {
  await db
    .prepare(
      `INSERT INTO games (chat_id, year, budget, chat_title) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (chat_id, year) DO UPDATE SET chat_title = COALESCE(?4, chat_title)`,
    )
    .bind(chatId, year, DEFAULT_BUDGET, chatTitle ?? null)
    .run();
  const game = await db
    .prepare("SELECT * FROM games WHERE chat_id = ?1 AND year = ?2")
    .bind(chatId, year)
    .first<GameRow>();
  return game!;
}

export function findGameById(db: D1Database, id: number): Promise<GameRow | null> {
  return db.prepare("SELECT * FROM games WHERE id = ?1").bind(id).first<GameRow>();
}

export function findGame(db: D1Database, chatId: number, year: number): Promise<GameRow | null> {
  return db
    .prepare("SELECT * FROM games WHERE chat_id = ?1 AND year = ?2")
    .bind(chatId, year)
    .first<GameRow>();
}

export async function listGameYears(db: D1Database, chatId: number): Promise<number[]> {
  const { results } = await db
    .prepare("SELECT year FROM games WHERE chat_id = ?1 ORDER BY year DESC")
    .bind(chatId)
    .all<{ year: number }>();
  return results.map((r) => r.year);
}

export async function listChatGames(db: D1Database, chatId: number): Promise<GameRow[]> {
  const { results } = await db.prepare("SELECT * FROM games WHERE chat_id = ?1").bind(chatId).all<GameRow>();
  return results;
}

export async function listGamesOfYear(db: D1Database, year: number): Promise<GameRow[]> {
  const { results } = await db.prepare("SELECT * FROM games WHERE year = ?1").bind(year).all<GameRow>();
  return results;
}

/** Groups with a game, the most recently played first. */
export async function listChats(db: D1Database): Promise<number[]> {
  const { results } = await db
    .prepare("SELECT chat_id FROM games GROUP BY chat_id ORDER BY MAX(year) DESC, chat_id")
    .all<{ chat_id: number }>();
  return results.map((r) => r.chat_id);
}

// --- People --------------------------------------------------------------

export async function listPeople(db: D1Database, gameId: number): Promise<PersonRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM people WHERE game_id = ?1 ORDER BY name COLLATE NOCASE")
    .bind(gameId)
    .all<PersonRow>();
  return results;
}

export function getPerson(db: D1Database, gameId: number, id: number): Promise<PersonRow | null> {
  return db
    .prepare("SELECT * FROM people WHERE game_id = ?1 AND id = ?2")
    .bind(gameId, id)
    .first<PersonRow>();
}

export interface PersonInput {
  name: string;
  birthDate: IsoDate;
  wikiUrl: string | null;
  wikidataId: string | null;
  /** As `PersonRow.wiki_image`. */
  wikiImage: string | null;
}

export async function insertPerson(
  db: D1Database,
  gameId: number,
  input: PersonInput,
  addedBy: number,
): Promise<PersonRow> {
  const row = await db
    .prepare(
      `INSERT INTO people (game_id, name, birth_date, wiki_url, wikidata_id, wiki_image, added_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING *`,
    )
    .bind(gameId, input.name, input.birthDate, input.wikiUrl, input.wikidataId, input.wikiImage, addedBy)
    .first<PersonRow>();
  return row!;
}

export async function updatePerson(
  db: D1Database,
  gameId: number,
  id: number,
  input: PersonInput,
): Promise<PersonRow> {
  const row = await db
    .prepare(
      `UPDATE people SET name = ?3, birth_date = ?4, wiki_url = ?5, wikidata_id = ?6, wiki_image = ?7
       WHERE game_id = ?1 AND id = ?2 RETURNING *`,
    )
    .bind(gameId, id, input.name, input.birthDate, input.wikiUrl, input.wikidataId, input.wikiImage)
    .first<PersonRow>();
  return row!;
}

export async function setDeathDate(db: D1Database, personId: number, deathDate: IsoDate) {
  await db.prepare("UPDATE people SET death_date = ?2 WHERE id = ?1").bind(personId, deathDate).run();
}

/** Removes a person and the bets on them, whose stakes go back to the players. */
export async function deletePerson(db: D1Database, gameId: number, personId: number) {
  await db.batch([
    db.prepare("DELETE FROM bets WHERE game_id = ?1 AND person_id = ?2").bind(gameId, personId),
    db.prepare("DELETE FROM people WHERE game_id = ?1 AND id = ?2").bind(gameId, personId),
  ]);
}

/** True when another person of the game has the same Wikidata id or the same name. */
export async function findDuplicate(
  db: D1Database,
  gameId: number,
  name: string,
  wikidataId: string | null,
  exceptId = 0,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT id FROM people WHERE game_id = ?1 AND id != ?4
       AND (lower(name) = lower(?2) OR (?3 IS NOT NULL AND wikidata_id = ?3)) LIMIT 1`,
    )
    .bind(gameId, name, wikidataId, exceptId)
    .first();
  return row !== null;
}

/** Alive people with a Wikidata id, of every game of every group: the death check watches them. */
export async function listAliveWatched(db: D1Database): Promise<(PersonRow & { chat_id: number })[]> {
  const { results } = await db
    .prepare(
      `SELECT p.*, g.chat_id FROM people p JOIN games g ON g.id = p.game_id
       WHERE p.death_date IS NULL AND p.wikidata_id IS NOT NULL`,
    )
    .all<PersonRow & { chat_id: number }>();
  return results;
}

/** Alive people with a Wikipedia link but no Wikidata id yet (imported, or lookup failed). */
export async function listMissingWikidata(db: D1Database): Promise<PersonRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM people WHERE death_date IS NULL AND wikidata_id IS NULL AND wiki_url IS NOT NULL")
    .all<PersonRow>();
  return results;
}

/** The rows of one person in every game of a group, found by Wikidata id or Wikipedia link. */
export async function listPersonInChat(
  db: D1Database,
  chatId: number,
  wikidataId: string,
  wikiUrl: string | null,
): Promise<PersonRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.* FROM people p JOIN games g ON g.id = p.game_id
       WHERE g.chat_id = ?1 AND (p.wikidata_id = ?2 OR (?3 IS NOT NULL AND p.wiki_url = ?3))`,
    )
    .bind(chatId, wikidataId, wikiUrl)
    .all<PersonRow>();
  return results;
}

/** People with a Wikipedia link whose picture was not looked up yet, a batch at a time. */
export async function listMissingImages(db: D1Database, limit: number): Promise<PersonRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM people WHERE wiki_url IS NOT NULL AND wiki_image IS NULL LIMIT ?1")
    .bind(limit)
    .all<PersonRow>();
  return results;
}

export async function setWikiImage(db: D1Database, personId: number, image: string) {
  await db.prepare("UPDATE people SET wiki_image = ?2 WHERE id = ?1").bind(personId, image).run();
}

export async function setWikidataId(db: D1Database, personId: number, wikidataId: string) {
  await db.prepare("UPDATE people SET wikidata_id = ?2 WHERE id = ?1").bind(personId, wikidataId).run();
}

// --- Players and bets ----------------------------------------------------

export async function listPlayers(db: D1Database, gameId: number): Promise<PlayerRow[]> {
  const { results } = await db
    .prepare("SELECT user_id, name FROM players WHERE game_id = ?1")
    .bind(gameId)
    .all<PlayerRow>();
  return results;
}

export async function listBets(db: D1Database, gameId: number): Promise<Bet[]> {
  const { results } = await db
    .prepare("SELECT user_id, person_id, stake FROM bets WHERE game_id = ?1")
    .bind(gameId)
    .all<{ user_id: number; person_id: number; stake: number }>();
  return results.map((r) => ({
    playerId: String(r.user_id),
    personId: String(r.person_id),
    stake: r.stake,
  }));
}

/** Sets the player's stake on a person; 0 removes the bet. Records the player's name the first time. */
export async function setBet(
  db: D1Database,
  gameId: number,
  userId: number,
  playerName: string,
  personId: number,
  stake: number,
) {
  const savePlayer = db
    .prepare(
      `INSERT INTO players (game_id, user_id, name) VALUES (?1, ?2, ?3)
       ON CONFLICT (game_id, user_id) DO UPDATE SET updated_at = datetime('now')`,
    )
    .bind(gameId, userId, playerName);
  const saveBet =
    stake > 0
      ? db
          .prepare(
            `INSERT INTO bets (game_id, user_id, person_id, stake) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT (game_id, user_id, person_id)
             DO UPDATE SET stake = ?4, updated_at = datetime('now')`,
          )
          .bind(gameId, userId, personId, stake)
      : db
          .prepare("DELETE FROM bets WHERE game_id = ?1 AND user_id = ?2 AND person_id = ?3")
          .bind(gameId, userId, personId);
  await db.batch([savePlayer, saveBet]);
}

export async function isPlayer(db: D1Database, gameId: number, userId: number): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 FROM players WHERE game_id = ?1 AND user_id = ?2")
    .bind(gameId, userId)
    .first();
  return row !== null;
}

/** Gives an imported player (negative id) and their bets to a Telegram user. */
/** The user played at least one game of the group. */
export async function isPlayerInChat(db: D1Database, chatId: number, userId: number): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS found FROM players p JOIN games g ON g.id = p.game_id
       WHERE g.chat_id = ?1 AND p.user_id = ?2 LIMIT 1`,
    )
    .bind(chatId, userId)
    .first<{ found: number }>();
  return row !== null;
}

export async function claimPlayer(db: D1Database, gameId: number, importedId: number, userId: number) {
  await db.batch([
    db.prepare("UPDATE bets SET user_id = ?3 WHERE game_id = ?1 AND user_id = ?2").bind(gameId, importedId, userId),
    db
      .prepare("UPDATE players SET user_id = ?3, updated_at = datetime('now') WHERE game_id = ?1 AND user_id = ?2")
      .bind(gameId, importedId, userId),
  ]);
}

// --- Membership cache ----------------------------------------------------

export async function memberCheckedSince(
  db: D1Database,
  chatId: number,
  userId: number,
  sinceMs: number,
): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 FROM chat_members WHERE chat_id = ?1 AND user_id = ?2 AND checked_at >= ?3")
    .bind(chatId, userId, sinceMs)
    .first();
  return row !== null;
}

export async function saveMemberCheck(db: D1Database, chatId: number, userId: number, nowMs: number) {
  await db
    .prepare(
      `INSERT INTO chat_members (chat_id, user_id, checked_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (chat_id, user_id) DO UPDATE SET checked_at = ?3`,
    )
    .bind(chatId, userId, nowMs)
    .run();
}

/** Forum topic where announcements go in this chat; undefined for the General topic. */
export async function getAnnounceThread(db: D1Database, chatId: number): Promise<number | undefined> {
  const row = await db
    .prepare("SELECT announce_thread_id FROM chat_settings WHERE chat_id = ?1")
    .bind(chatId)
    .first<{ announce_thread_id: number | null }>();
  return row?.announce_thread_id ?? undefined;
}

export async function setAnnounceThread(db: D1Database, chatId: number, threadId: number | undefined) {
  await db
    .prepare(
      `INSERT INTO chat_settings (chat_id, announce_thread_id) VALUES (?1, ?2)
       ON CONFLICT (chat_id) DO UPDATE SET announce_thread_id = ?2`,
    )
    .bind(chatId, threadId ?? null)
    .run();
}

// --- Death announcements ------------------------------------------------

export interface DeathNewsRow {
  id: number;
  chat_id: number;
  wikidata_id: string;
  name: string;
  birth_date: IsoDate | null;
  death_date: IsoDate;
  wiki_url: string | null;
  wiki_intro: string | null;
  wiki_image: string | null;
  game_id: number | null;
  provisional: number;
  winners_json: string;
  early_json: string;
  late_json: string;
  announced_by_name: string | null;
  recorded_at: number;
}

export function findDeathNews(db: D1Database, chatId: number, wikidataId: string) {
  return db
    .prepare("SELECT * FROM death_news WHERE chat_id = ?1 AND wikidata_id = ?2")
    .bind(chatId, wikidataId)
    .first<DeathNewsRow>();
}

export function findDeathNewsById(db: D1Database, chatId: number, id: number) {
  return db.prepare("SELECT * FROM death_news WHERE chat_id = ?1 AND id = ?2").bind(chatId, id).first<DeathNewsRow>();
}

export async function insertDeathNews(db: D1Database, row: Omit<DeathNewsRow, "id">): Promise<DeathNewsRow> {
  const inserted = await db
    .prepare(
      `INSERT INTO death_news
         (chat_id, wikidata_id, name, birth_date, death_date, wiki_url, wiki_intro, wiki_image, game_id,
          provisional, winners_json, early_json, late_json, announced_by_name, recorded_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15) RETURNING *`,
    )
    .bind(
      row.chat_id,
      row.wikidata_id,
      row.name,
      row.birth_date,
      row.death_date,
      row.wiki_url,
      row.wiki_intro,
      row.wiki_image,
      row.game_id,
      row.provisional,
      row.winners_json,
      row.early_json,
      row.late_json,
      row.announced_by_name,
      row.recorded_at,
    )
    .first<DeathNewsRow>();
  return inserted!;
}

/** Announcements of the group recorded since `sinceMs` that the user has not seen, oldest death first. */
export async function listUnseenDeathNews(
  db: D1Database,
  chatId: number,
  userId: number,
  sinceMs: number,
): Promise<DeathNewsRow[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM death_news n WHERE chat_id = ?1 AND recorded_at >= ?3
       AND NOT EXISTS (SELECT 1 FROM death_news_seen s WHERE s.news_id = n.id AND s.user_id = ?2)
       ORDER BY death_date, id`,
    )
    .bind(chatId, userId, sinceMs)
    .all<DeathNewsRow>();
  return results;
}

export async function markDeathNewsSeen(db: D1Database, chatId: number, userId: number, ids: number[]) {
  if (ids.length === 0) return;
  const insert = db.prepare(
    `INSERT OR IGNORE INTO death_news_seen (news_id, user_id)
     SELECT id, ?2 FROM death_news WHERE id = ?3 AND chat_id = ?1`,
  );
  await db.batch(ids.map((id) => insert.bind(chatId, userId, id)));
}

/** Bets on one person row, with the player's name. */
export async function listBetsOnPerson(
  db: D1Database,
  personId: number,
): Promise<{ user_id: number; stake: number; name: string | null }[]> {
  const { results } = await db
    .prepare(
      `SELECT b.user_id, b.stake, pl.name FROM bets b
       LEFT JOIN players pl ON pl.game_id = b.game_id AND pl.user_id = b.user_id
       WHERE b.person_id = ?1`,
    )
    .bind(personId)
    .all<{ user_id: number; stake: number; name: string | null }>();
  return results;
}

// --- Jobs ----------------------------------------------------------------

/**
 * Records that the job `name` runs now, unless it ran less than `minGapMs` ago. Returns
 * whether it may run.
 */
export async function setRun(db: D1Database, name: string, nowMs: number) {
  await db
    .prepare("INSERT INTO runs (name, at) VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET at = ?2")
    .bind(name, nowMs)
    .run();
}

export async function lastRun(db: D1Database, name: string): Promise<number | null> {
  const row = await db.prepare("SELECT at FROM runs WHERE name = ?1").bind(name).first<{ at: number }>();
  return row?.at ?? null;
}

export async function claimRun(db: D1Database, name: string, nowMs: number, minGapMs: number): Promise<boolean> {
  const row = await db
    .prepare(
      `INSERT INTO runs (name, at) VALUES (?1, ?2)
       ON CONFLICT (name) DO UPDATE SET at = ?2 WHERE at <= ?2 - ?3
       RETURNING at`,
    )
    .bind(name, nowMs, minGapMs)
    .first<{ at: number }>();
  return row !== null;
}

// --- Reviews of finished games ---------------------------------------------

export async function hasSeenRetro(db: D1Database, gameId: number, userId: number): Promise<boolean> {
  const row = await db
    .prepare("SELECT 1 AS seen FROM retro_seen WHERE game_id = ?1 AND user_id = ?2")
    .bind(gameId, userId)
    .first<{ seen: number }>();
  return row !== null;
}

export async function markRetroSeen(db: D1Database, gameId: number, userId: number) {
  await db
    .prepare("INSERT OR IGNORE INTO retro_seen (game_id, user_id) VALUES (?1, ?2)")
    .bind(gameId, userId)
    .run();
}

/** Announcements of a group's deaths, by Wikidata id: their Wikipedia intro and picture. */
export async function listChatDeathNews(db: D1Database, chatId: number): Promise<DeathNewsRow[]> {
  const { results } = await db.prepare("SELECT * FROM death_news WHERE chat_id = ?1").bind(chatId).all<DeathNewsRow>();
  return results;
}

/** A bet changed and not told in the group yet. */
export interface PendingBetRow {
  game_id: number;
  user_id: number;
  person_id: number;
  old_stake: number;
  changed_at: number;
}

/** Notes a bet change; the stake before the series of changes is kept. */
export async function notePendingBet(
  db: D1Database,
  gameId: number,
  userId: number,
  personId: number,
  oldStake: number,
  at: number,
) {
  await db
    .prepare(
      `INSERT INTO pending_bets (game_id, user_id, person_id, old_stake, changed_at) VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT (game_id, user_id, person_id) DO UPDATE SET changed_at = ?5`,
    )
    .bind(gameId, userId, personId, oldStake, at)
    .run();
}

/** Takes (reads and removes) the pending changes of players who have not changed a bet since `before`. */
export async function takeSettledBets(db: D1Database, before: number): Promise<PendingBetRow[]> {
  const settled = `(game_id, user_id) IN (
    SELECT game_id, user_id FROM pending_bets GROUP BY game_id, user_id HAVING MAX(changed_at) <= ?1)`;
  const [read] = await db.batch<PendingBetRow>([
    db.prepare(`SELECT * FROM pending_bets WHERE ${settled} ORDER BY game_id, user_id, changed_at`).bind(before),
    db.prepare(`DELETE FROM pending_bets WHERE ${settled}`).bind(before),
  ]);
  return read!.results;
}
