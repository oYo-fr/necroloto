import { Hono, type Context } from "hono";
import {
  canAddPerson,
  canEditPerson,
  canRecordDeath,
  canSetBet,
  todayIn,
  type IsoDate,
  type RuleCheck,
} from "../engine/index.js";
import type { ApiErrorCode, ExternalDeathView, GameResponse, GamesResponse } from "../shared/api.js";
import { isImportedPlayer } from "../shared/api.js";
import { displayName, verifyInitData, type TelegramUser } from "./auth.js";
import { announce } from "./announce.js";
import * as db from "./db.js";
import { recordDeaths } from "./deaths.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { externalDeathText } from "./messages.js";
import { buildGameState } from "./state.js";
import { parseWikipediaUrl } from "./wikidata.js";

type AppEnv = {
  Bindings: Env;
  Variables: { user: TelegramUser; chatId: number; today: IsoDate; game: db.GameRow };
};

/** Deaths recorded longer ago than this are not announced in the Mini App any more. */
const DEATH_NEWS_MS = 30 * 24 * 3600 * 1000;

/** Someone outside the list can be announced dead until this long after their death. */
const EXTERNAL_DEATH_MAX_AGE_MS = 60 * 24 * 3600 * 1000;

/** A membership check stays valid this long before Telegram is asked again. */
const MEMBER_CACHE_MS = 24 * 3600 * 1000;

type ApiError = ApiErrorCode;
// Fails to compile if an engine rule error is missing from the API contract.
type Assert<T extends true> = T;
export type RuleErrorsAreApiErrors = Assert<Extract<RuleCheck, { ok: false }>["error"] extends ApiError ? true : false>;

const fail = (c: Context, error: ApiError, status: 400 | 401 | 403 | 404 | 409) => c.json({ error }, status);

function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

async function readJson(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

function parseId(value: string | undefined): number | null {
  return value && /^-?\d{1,15}$/.test(value) ? Number(value) : null;
}

const currentYear = (today: IsoDate) => Number(today.slice(0, 4));

export function createApi(deps: Deps) {
  const api = new Hono<AppEnv>();

  // Every request carries the Mini App's initData: `Authorization: tma <initData>`.
  // The group comes from the `startapp` parameter of the link that opened the Mini App.
  api.use("*", async (c, next) => {
    const header = c.req.header("Authorization") ?? "";
    if (!header.startsWith("tma ")) return fail(c, "unauthorized", 401);
    const now = deps.now();
    const init = await verifyInitData(header.slice(4), c.env.TELEGRAM_BOT_TOKEN, now.getTime());
    if (!init) return fail(c, "unauthorized", 401);
    if (!init.startParam || !/^-\d{1,15}$/.test(init.startParam)) return fail(c, "no_game", 400);
    const chatId = Number(init.startParam);

    const userId = init.user.id;
    const cached = await db.memberCheckedSince(c.env.DB, chatId, userId, now.getTime() - MEMBER_CACHE_MS);
    if (!cached) {
      if (!(await deps.isChatMember(c.env.TELEGRAM_BOT_TOKEN, chatId, userId))) {
        return fail(c, "not_a_member", 403);
      }
      await db.saveMemberCheck(c.env.DB, chatId, userId, now.getTime());
    }

    c.set("user", init.user);
    c.set("chatId", chatId);
    c.set("today", todayIn(c.env.TIME_ZONE, now));
    await next();
  });

  /** Years to offer: the games of the group, plus this year's and next year's. */
  api.get("/games", async (c) => {
    const year = currentYear(c.var.today);
    const years = new Set([...(await db.listGameYears(c.env.DB, c.var.chatId)), year, year + 1]);
    return c.json({ years: [...years].sort((a, b) => b - a), currentYear: year } satisfies GamesResponse);
  });

  /** Prefills the person form from a Wikipedia link. */
  api.get("/lookup", async (c) => {
    const url = c.req.query("url") ?? "";
    if (!parseWikipediaUrl(url)) return fail(c, "bad_request", 400);
    const person = await deps.lookupWikipedia(url).catch(() => null);
    return person ? c.json(person) : fail(c, "not_found", 404);
  });

  // --- One game: /games/:year/... -----------------------------------------

  const game = new Hono<AppEnv>();

  // Past games must exist; this year's and next year's are created on first visit.
  game.use("*", async (c, next) => {
    const year = parseId(c.req.param("year"));
    const thisYear = currentYear(c.var.today);
    if (year === null || year > thisYear + 1) return fail(c, "year_unavailable", 404);
    const row =
      year >= thisYear
        ? await db.getOrCreateGame(c.env.DB, c.var.chatId, year)
        : await db.findGame(c.env.DB, c.var.chatId, year);
    if (!row) return fail(c, "year_unavailable", 404);
    c.set("game", row);
    await next();
  });

  async function gameState(c: Context<AppEnv>): Promise<GameResponse> {
    const g = c.var.game;
    const since = deps.now().getTime() - DEATH_NEWS_MS;
    const [people, bets, players, isPlayer, seen, external, seenExternal] = await Promise.all([
      db.listPeople(c.env.DB, g.id),
      db.listBets(c.env.DB, g.id),
      db.listPlayers(c.env.DB, g.id),
      db.isPlayer(c.env.DB, g.id, c.var.user.id),
      db.listSeenDeaths(c.env.DB, g.id, c.var.user.id),
      db.listExternalDeaths(c.env.DB, g.id, since),
      db.listSeenExternalDeaths(c.env.DB, g.id, c.var.user.id),
    ]);
    const state = buildGameState(g, people, bets, players, c.var.today);
    const recent = new Set(
      people.filter((p) => p.death_recorded_at !== null && p.death_recorded_at >= since).map((p) => p.id),
    );
    const unseenDeaths = state.people
      .filter((p) => p.deadInGame && recent.has(p.id) && !seen.has(p.id))
      .sort((a, b) => a.deathDate!.localeCompare(b.deathDate!))
      .map((p) => p.id);
    const externalDeaths: ExternalDeathView[] = external.map((d) => ({
      id: d.id,
      name: d.name,
      birthDate: d.birth_date,
      deathDate: d.death_date,
      wikiUrl: d.wiki_url,
      wikiIntro: d.wiki_intro,
      wikiImage: d.wiki_image,
      announcedBy: d.announced_by_name,
    }));
    const unseenExternalDeaths = external.filter((d) => !seenExternal.has(d.id)).map((d) => d.id);
    return {
      ...state,
      externalDeaths,
      me: { id: c.var.user.id, isPlayer, unseenDeaths, unseenExternalDeaths },
    };
  }

  /** Validates a person form and resolves its Wikidata id from the Wikipedia link. */
  async function readPersonInput(c: Context<AppEnv>) {
    const body = await readJson(c);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const birthDate = body?.birthDate;
    const wikiUrl = typeof body?.wikiUrl === "string" && body.wikiUrl.trim() ? body.wikiUrl.trim() : null;
    if (!name || name.length > 100 || !isIsoDate(birthDate) || birthDate > c.var.today) return null;
    if (wikiUrl && !parseWikipediaUrl(wikiUrl)) return null;
    const wiki = wikiUrl ? await deps.lookupWikipedia(wikiUrl).catch(() => null) : null;
    return {
      input: { name, birthDate, wikiUrl, wikidataId: wiki?.wikidataId ?? null } satisfies db.PersonInput,
      deathDate: wiki?.deathDate ?? null,
    };
  }

  async function findPerson(c: Context<AppEnv>) {
    const id = parseId(c.req.param("id"));
    return id === null ? null : db.getPerson(c.env.DB, c.var.game.id, id);
  }

  game.get("/", async (c) => c.json(await gameState(c)));

  game.post("/people", async (c) => {
    const g = c.var.game;
    const form = await readPersonInput(c);
    if (!form) return fail(c, "bad_request", 400);
    const check = canAddPerson(db.gameConfig(g), c.var.today, {
      id: "new",
      name: form.input.name,
      birthDate: form.input.birthDate,
      deathDate: form.deathDate,
    });
    if (!check.ok) return fail(c, check.error, 409);
    if (await db.findDuplicate(c.env.DB, g.id, form.input.name, form.input.wikidataId)) {
      return fail(c, "duplicate_person", 409);
    }
    await db.insertPerson(c.env.DB, g.id, form.input, c.var.user.id);
    return c.json(await gameState(c), 201);
  });

  game.patch("/people/:id", async (c) => {
    const g = c.var.game;
    const row = await findPerson(c);
    if (!row) return fail(c, "not_found", 404);
    const check = canEditPerson(db.gameConfig(g), c.var.today, db.toPerson(row));
    if (!check.ok) return fail(c, check.error, 409);
    const form = await readPersonInput(c);
    if (!form) return fail(c, "bad_request", 400);
    if (await db.findDuplicate(c.env.DB, g.id, form.input.name, form.input.wikidataId, row.id)) {
      return fail(c, "duplicate_person", 409);
    }
    await db.updatePerson(c.env.DB, g.id, row.id, form.input);
    return c.json(await gameState(c));
  });

  /**
   * Records a death by hand, when the Wikidata check has not seen it, and announces it like
   * that check does. A death before the game started removes the person and gives the stakes back.
   */
  game.post("/people/:id/death", async (c) => {
    const g = c.var.game;
    const row = await findPerson(c);
    if (!row) return fail(c, "not_found", 404);
    const body = await readJson(c);
    if (!isIsoDate(body?.deathDate)) return fail(c, "bad_request", 400);
    const check = canRecordDeath(db.gameConfig(g), c.var.today, db.toPerson(row), body.deathDate);
    if (!check.ok) return fail(c, check.error, 409);
    await recordDeaths(c.env, deps, g, [{ person: row, date: body.deathDate }], c.var.today);
    return c.json(await gameState(c));
  });

  /** Sets the caller's stake on a person; a stake of 0 removes the bet. */
  game.put("/bets/:id", async (c) => {
    const g = c.var.game;
    const personId = parseId(c.req.param("id"));
    const body = await readJson(c);
    const stake = body?.stake;
    if (personId === null || typeof stake !== "number") return fail(c, "bad_request", 400);
    const row = await db.getPerson(c.env.DB, g.id, personId);
    const me = String(c.var.user.id);
    const myBets = (await db.listBets(c.env.DB, g.id)).filter((b) => b.playerId === me);
    const check = canSetBet(db.gameConfig(g), c.var.today, row ? db.toPerson(row) : undefined, myBets, stake);
    if (!check.ok) return fail(c, check.error, check.error === "unknown_person" ? 404 : 409);
    await db.setBet(c.env.DB, g.id, c.var.user.id, displayName(c.var.user), personId, stake);
    return c.json(await gameState(c));
  });

  /** "C'est moi": the caller takes over an imported player and their bets. */
  game.post("/players/:id/claim", async (c) => {
    const g = c.var.game;
    const importedId = parseId(c.req.param("id"));
    if (importedId === null || !isImportedPlayer(importedId) || !(await db.isPlayer(c.env.DB, g.id, importedId))) {
      return fail(c, "not_claimable", 409);
    }
    if (await db.isPlayer(c.env.DB, g.id, c.var.user.id)) return fail(c, "already_player", 409);
    await db.claimPlayer(c.env.DB, g.id, importedId, c.var.user.id);
    return c.json(await gameState(c));
  });

  /** First paragraph and picture of a Wikipedia article; missing ones never block a death. */
  async function summaryOf(url: string) {
    try {
      return (await deps.fetchSummaries([url])).get(url) ?? null;
    } catch (err) {
      console.error("Could not fetch the Wikipedia summary", err);
      return null;
    }
  }

  /**
   * Announces the death of someone who is not in the list, from their Wikipedia link. When
   * Wikidata does not know the death yet, the caller gives the date (`death_date_needed`).
   */
  game.post("/external-deaths", async (c) => {
    const g = c.var.game;
    const body = await readJson(c);
    const url = typeof body?.wikiUrl === "string" ? body.wikiUrl.trim() : "";
    const page = parseWikipediaUrl(url);
    if (!page) return fail(c, "bad_request", 400);
    let wiki;
    try {
      wiki = await deps.lookupWikipedia(url);
    } catch (err) {
      console.error("Wikipedia lookup failed", err);
      return fail(c, "wiki_not_found", 404);
    }
    if (!wiki) return fail(c, "wiki_not_found", 404);
    const deathDate = wiki.deathDate ?? (isIsoDate(body?.deathDate) ? body.deathDate : null);

    // Someone in the list: same as "Signaler le décès" on their card.
    const inList = (await db.listPeople(c.env.DB, g.id)).find(
      (p) => p.wikidata_id === wiki.wikidataId || p.wiki_url === url,
    );
    if (inList) {
      if (inList.death_date) return fail(c, "person_died", 409);
      if (!deathDate) return fail(c, "death_date_needed", 409);
      const check = canRecordDeath(db.gameConfig(g), c.var.today, db.toPerson(inList), deathDate);
      if (!check.ok) return fail(c, check.error, 409);
      await recordDeaths(c.env, deps, g, [{ person: inList, date: deathDate }], c.var.today);
      return c.json(await gameState(c));
    }

    if (await db.findExternalDeath(c.env.DB, g.id, wiki.wikidataId)) return fail(c, "already_announced", 409);
    if (!deathDate) return fail(c, "death_date_needed", 409);
    // Only recent deaths: this is news, not an obituary archive.
    const oldest = new Date(deps.now().getTime() - EXTERNAL_DEATH_MAX_AGE_MS).toISOString().slice(0, 10);
    if (deathDate > c.var.today || deathDate < oldest || (wiki.birthDate && deathDate < wiki.birthDate)) {
      return fail(c, "invalid_date", 409);
    }

    const summary = await summaryOf(url);
    const death = {
      game_id: g.id,
      name: wiki.name ?? page.title,
      birth_date: wiki.birthDate,
      death_date: deathDate,
      wiki_url: url,
      wikidata_id: wiki.wikidataId,
      wiki_intro: summary?.intro ?? null,
      wiki_image: summary?.image ?? null,
      announced_by: c.var.user.id,
      announced_by_name: displayName(c.var.user),
      recorded_at: deps.now().getTime(),
    };
    const id = await db.insertExternalDeath(c.env.DB, death);
    // The announcer has seen it; the others get it in the group and in the Mini App.
    await db.markExternalDeathsSeen(c.env.DB, g.id, c.var.user.id, [id]);
    await announce(c.env, deps, g.chat_id, externalDeathText(death)).catch((err) =>
      console.error("Could not announce the external death", err),
    );
    return c.json(await gameState(c));
  });

  /** The caller has seen these deaths announced: the Mini App will not show them again. */
  game.post("/deaths/seen", async (c) => {
    const body = await readJson(c);
    const ids = (list: unknown): number[] | null =>
      list === undefined ? [] : Array.isArray(list) && list.every((id) => Number.isInteger(id)) ? list : null;
    const personIds = ids(body?.personIds);
    const externalIds = ids(body?.externalIds);
    if (!personIds || !externalIds) return fail(c, "bad_request", 400);
    await db.markDeathsSeen(c.env.DB, c.var.game.id, c.var.user.id, personIds);
    await db.markExternalDeathsSeen(c.env.DB, c.var.game.id, c.var.user.id, externalIds);
    return c.json({ ok: true });
  });

  api.route("/games/:year", game);
  return api;
}
