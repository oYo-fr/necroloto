import { Hono, type Context } from "hono";
import {
  canAddPerson,
  canEditPerson,
  canRecordDeath,
  canSetBet,
  deathOutcome,
  todayIn,
  type IsoDate,
  type RuleCheck,
} from "../engine/index.js";
import type { ApiErrorCode, GameResponse, GamesResponse } from "../shared/api.js";
import { isImportedPlayer } from "../shared/api.js";
import { displayName, verifyInitData, type TelegramUser } from "./auth.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import { buildGameState } from "./state.js";
import { parseWikipediaUrl } from "./wikidata.js";

type AppEnv = {
  Bindings: Env;
  Variables: { user: TelegramUser; chatId: number; today: IsoDate; game: db.GameRow };
};

/** Deaths recorded longer ago than this are not announced in the Mini App any more. */
const DEATH_NEWS_MS = 30 * 24 * 3600 * 1000;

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
    const [people, bets, players, isPlayer, seen] = await Promise.all([
      db.listPeople(c.env.DB, g.id),
      db.listBets(c.env.DB, g.id),
      db.listPlayers(c.env.DB, g.id),
      db.isPlayer(c.env.DB, g.id, c.var.user.id),
      db.listSeenDeaths(c.env.DB, g.id, c.var.user.id),
    ]);
    const state = buildGameState(g, people, bets, players, c.var.today);
    const since = deps.now().getTime() - DEATH_NEWS_MS;
    const recent = new Set(
      people.filter((p) => p.death_recorded_at !== null && p.death_recorded_at >= since).map((p) => p.id),
    );
    const unseenDeaths = state.people
      .filter((p) => p.deadInGame && recent.has(p.id) && !seen.has(p.id))
      .sort((a, b) => a.deathDate!.localeCompare(b.deathDate!))
      .map((p) => p.id);
    return { ...state, me: { id: c.var.user.id, isPlayer, unseenDeaths } };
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
   * Records a death by hand, when the Wikidata check has not seen it. A death
   * before the game started removes the person and gives the stakes back.
   */
  game.post("/people/:id/death", async (c) => {
    const g = c.var.game;
    const row = await findPerson(c);
    if (!row) return fail(c, "not_found", 404);
    const body = await readJson(c);
    if (!isIsoDate(body?.deathDate)) return fail(c, "bad_request", 400);
    const check = canRecordDeath(db.gameConfig(g), c.var.today, db.toPerson(row), body.deathDate);
    if (!check.ok) return fail(c, check.error, 409);
    if (deathOutcome(db.gameConfig(g), body.deathDate) === "voids") await db.deletePerson(c.env.DB, g.id, row.id);
    else await db.setDeathDate(c.env.DB, row.id, body.deathDate, deps.now().getTime());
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

  /** The caller has seen these deaths announced: the Mini App will not show them again. */
  game.post("/deaths/seen", async (c) => {
    const ids = (await readJson(c))?.personIds;
    if (!Array.isArray(ids) || !ids.every((id) => Number.isInteger(id))) return fail(c, "bad_request", 400);
    await db.markDeathsSeen(c.env.DB, c.var.game.id, c.var.user.id, ids as number[]);
    return c.json({ ok: true });
  });

  api.route("/games/:year", game);
  return api;
}
