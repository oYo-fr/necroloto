import type { Bet, GameConfig, IsoDate, Person } from "../engine/index.js";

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
  death_recorded_at: number | null;
  wiki_intro: string | null;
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

export async function listGamesOfYears(db: D1Database, years: number[]): Promise<GameRow[]> {
  const marks = years.map((_, i) => `?${i + 1}`).join(", ");
  const { results } = await db
    .prepare(`SELECT * FROM games WHERE year IN (${marks})`)
    .bind(...years)
    .all<GameRow>();
  return results;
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
}

export async function insertPerson(
  db: D1Database,
  gameId: number,
  input: PersonInput,
  addedBy: number,
): Promise<PersonRow> {
  const row = await db
    .prepare(
      `INSERT INTO people (game_id, name, birth_date, wiki_url, wikidata_id, added_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING *`,
    )
    .bind(gameId, input.name, input.birthDate, input.wikiUrl, input.wikidataId, addedBy)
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
      `UPDATE people SET name = ?3, birth_date = ?4, wiki_url = ?5, wikidata_id = ?6
       WHERE game_id = ?1 AND id = ?2 RETURNING *`,
    )
    .bind(gameId, id, input.name, input.birthDate, input.wikiUrl, input.wikidataId)
    .first<PersonRow>();
  return row!;
}

export async function setDeathDate(db: D1Database, personId: number, deathDate: IsoDate, nowMs: number) {
  await db
    .prepare("UPDATE people SET death_date = ?2, death_recorded_at = ?3 WHERE id = ?1 AND death_date IS NULL")
    .bind(personId, deathDate, nowMs)
    .run();
}

/** People of the game whose death the user has already seen announced in the Mini App. */
export async function listSeenDeaths(db: D1Database, gameId: number, userId: number): Promise<Set<number>> {
  const { results } = await db
    .prepare("SELECT person_id FROM deaths_seen WHERE game_id = ?1 AND user_id = ?2")
    .bind(gameId, userId)
    .all<{ person_id: number }>();
  return new Set(results.map((r) => r.person_id));
}

export async function markDeathsSeen(db: D1Database, gameId: number, userId: number, personIds: number[]) {
  if (personIds.length === 0) return;
  const insert = db.prepare(
    "INSERT OR IGNORE INTO deaths_seen (game_id, user_id, person_id) VALUES (?1, ?2, ?3)",
  );
  await db.batch(personIds.map((id) => insert.bind(gameId, userId, id)));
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

/** Alive people of the given games who have a Wikidata id, for the death check. */
export async function listAliveWithWikidata(db: D1Database, gameIds: number[]): Promise<PersonRow[]> {
  if (gameIds.length === 0) return [];
  const marks = gameIds.map((_, i) => `?${i + 1}`).join(", ");
  const { results } = await db
    .prepare(
      `SELECT * FROM people WHERE game_id IN (${marks})
       AND death_date IS NULL AND wikidata_id IS NOT NULL`,
    )
    .bind(...gameIds)
    .all<PersonRow>();
  return results;
}

/** Alive people with a Wikipedia link but no Wikidata id yet (imported, or lookup failed). */
export async function listMissingWikidata(db: D1Database, gameIds: number[]): Promise<PersonRow[]> {
  if (gameIds.length === 0) return [];
  const marks = gameIds.map((_, i) => `?${i + 1}`).join(", ");
  const { results } = await db
    .prepare(
      `SELECT * FROM people WHERE game_id IN (${marks})
       AND death_date IS NULL AND wikidata_id IS NULL AND wiki_url IS NOT NULL`,
    )
    .bind(...gameIds)
    .all<PersonRow>();
  return results;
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

export async function setWikiSummary(db: D1Database, personId: number, intro: string | null, image: string | null) {
  await db.prepare("UPDATE people SET wiki_intro = ?2, wiki_image = ?3 WHERE id = ?1").bind(personId, intro, image).run();
}

// --- Deaths of people outside the list -------------------------------------

export interface ExternalDeathRow {
  id: number;
  game_id: number;
  name: string;
  birth_date: IsoDate | null;
  death_date: IsoDate;
  wiki_url: string;
  wikidata_id: string;
  wiki_intro: string | null;
  wiki_image: string | null;
  announced_by: number;
  announced_by_name: string;
  recorded_at: number;
}

/** External deaths of the game recorded since `sinceMs`, oldest death first. */
export async function listExternalDeaths(db: D1Database, gameId: number, sinceMs: number): Promise<ExternalDeathRow[]> {
  const { results } = await db
    .prepare("SELECT * FROM external_deaths WHERE game_id = ?1 AND recorded_at >= ?2 ORDER BY death_date, id")
    .bind(gameId, sinceMs)
    .all<ExternalDeathRow>();
  return results;
}

export async function findExternalDeath(db: D1Database, gameId: number, wikidataId: string) {
  return db
    .prepare("SELECT id FROM external_deaths WHERE game_id = ?1 AND wikidata_id = ?2")
    .bind(gameId, wikidataId)
    .first<{ id: number }>();
}

export async function insertExternalDeath(db: D1Database, row: Omit<ExternalDeathRow, "id">): Promise<number> {
  const inserted = await db
    .prepare(
      `INSERT INTO external_deaths
         (game_id, name, birth_date, death_date, wiki_url, wikidata_id, wiki_intro, wiki_image,
          announced_by, announced_by_name, recorded_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11) RETURNING id`,
    )
    .bind(
      row.game_id,
      row.name,
      row.birth_date,
      row.death_date,
      row.wiki_url,
      row.wikidata_id,
      row.wiki_intro,
      row.wiki_image,
      row.announced_by,
      row.announced_by_name,
      row.recorded_at,
    )
    .first<{ id: number }>();
  return inserted!.id;
}

export async function listSeenExternalDeaths(db: D1Database, gameId: number, userId: number): Promise<Set<number>> {
  const { results } = await db
    .prepare("SELECT death_id FROM external_deaths_seen WHERE game_id = ?1 AND user_id = ?2")
    .bind(gameId, userId)
    .all<{ death_id: number }>();
  return new Set(results.map((r) => r.death_id));
}

export async function markExternalDeathsSeen(db: D1Database, gameId: number, userId: number, ids: number[]) {
  if (ids.length === 0) return;
  const insert = db.prepare(
    `INSERT OR IGNORE INTO external_deaths_seen (game_id, user_id, death_id)
     SELECT ?1, ?2, id FROM external_deaths WHERE id = ?3 AND game_id = ?1`,
  );
  await db.batch(ids.map((id) => insert.bind(gameId, userId, id)));
}
