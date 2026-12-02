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
import { displayName, verifyInitData, type TelegramUser } from "./auth.js";
import * as db from "./db.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";
import type { ApiErrorCode, GameResponse } from "../shared/api.js";
import { buildGameState } from "./state.js";
import { parseWikipediaUrl } from "./wikidata.js";

type AppEnv = {
  Bindings: Env;
  Variables: { user: TelegramUser; chatId: number; today: IsoDate };
};

/** A membership check stays valid this long before Telegram is asked again. */
const MEMBER_CACHE_MS = 24 * 3600 * 1000;

type ApiError = ApiErrorCode;
// Fails to compile if an engine rule error is missing from the API contract.
type Assert<T extends true> = T;
export type RuleErrorsAreApiErrors = Assert<Extract<RuleCheck, { ok: false }>["error"] extends ApiError ? true : false>;

const fail = (c: Context, error: ApiError, status: 400 | 401 | 403 | 404 | 409) =>
  c.json({ error }, status);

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

function parseId(value: string): number | null {
  return /^\d{1,15}$/.test(value) ? Number(value) : null;
}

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

  const currentGame = (c: Context<AppEnv>) =>
    db.getOrCreateGame(c.env.DB, c.var.chatId, Number(c.var.today.slice(0, 4)));

  async function gameState(c: Context<AppEnv>, game: db.GameRow): Promise<GameResponse> {
    const [people, bets, players] = await Promise.all([
      db.listPeople(c.env.DB, game.id),
      db.listBets(c.env.DB, game.id),
      db.listPlayers(c.env.DB, game.id),
    ]);
    return { ...buildGameState(game, people, bets, players, c.var.today), me: { id: c.var.user.id } };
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

  api.get("/game", async (c) => c.json(await gameState(c, await currentGame(c))));

  /** Prefills the person form from a Wikipedia link. */
  api.get("/lookup", async (c) => {
    const url = c.req.query("url") ?? "";
    if (!parseWikipediaUrl(url)) return fail(c, "bad_request", 400);
    const person = await deps.lookupWikipedia(url).catch(() => null);
    return person ? c.json(person) : fail(c, "not_found", 404);
  });

  api.post("/people", async (c) => {
    const game = await currentGame(c);
    const form = await readPersonInput(c);
    if (!form) return fail(c, "bad_request", 400);
    const check = canAddPerson(db.gameConfig(game), c.var.today, {
      id: "new",
      name: form.input.name,
      birthDate: form.input.birthDate,
      deathDate: form.deathDate,
    });
    if (!check.ok) return fail(c, check.error, 409);
    if (await db.findDuplicate(c.env.DB, game.id, form.input.name, form.input.wikidataId)) {
      return fail(c, "duplicate_person", 409);
    }
    await db.insertPerson(c.env.DB, game.id, form.input, c.var.user.id);
    return c.json(await gameState(c, game), 201);
  });

  api.patch("/people/:id", async (c) => {
    const game = await currentGame(c);
    const id = parseId(c.req.param("id"));
    const row = id === null ? null : await db.getPerson(c.env.DB, game.id, id);
    if (!row) return fail(c, "not_found", 404);
    const check = canEditPerson(db.gameConfig(game), c.var.today, db.toPerson(row));
    if (!check.ok) return fail(c, check.error, 409);
    const form = await readPersonInput(c);
    if (!form) return fail(c, "bad_request", 400);
    if (await db.findDuplicate(c.env.DB, game.id, form.input.name, form.input.wikidataId, row.id)) {
      return fail(c, "duplicate_person", 409);
    }
    await db.updatePerson(c.env.DB, game.id, row.id, form.input);
    return c.json(await gameState(c, game));
  });

  /** Records a death by hand, when the daily Wikidata check has not seen it. */
  api.post("/people/:id/death", async (c) => {
    const game = await currentGame(c);
    const id = parseId(c.req.param("id"));
    const row = id === null ? null : await db.getPerson(c.env.DB, game.id, id);
    if (!row) return fail(c, "not_found", 404);
    const body = await readJson(c);
    if (!isIsoDate(body?.deathDate)) return fail(c, "bad_request", 400);
    const check = canRecordDeath(db.gameConfig(game), c.var.today, db.toPerson(row), body.deathDate);
    if (!check.ok) return fail(c, check.error, 409);
    await db.setDeathDate(c.env.DB, row.id, body.deathDate);
    return c.json(await gameState(c, game));
  });

  /** Sets the caller's stake on a person; a stake of 0 removes the bet. */
  api.put("/bets/:personId", async (c) => {
    const game = await currentGame(c);
    const personId = parseId(c.req.param("personId"));
    const body = await readJson(c);
    const stake = body?.stake;
    if (personId === null || typeof stake !== "number") return fail(c, "bad_request", 400);
    const row = await db.getPerson(c.env.DB, game.id, personId);
    const me = String(c.var.user.id);
    const myBets = (await db.listBets(c.env.DB, game.id)).filter((b) => b.playerId === me);
    const check = canSetBet(db.gameConfig(game), c.var.today, row ? db.toPerson(row) : undefined, myBets, stake);
    if (!check.ok) return fail(c, check.error, check.error === "unknown_person" ? 404 : 409);
    await db.setBet(c.env.DB, game.id, c.var.user.id, displayName(c.var.user), personId, stake);
    return c.json(await gameState(c, game));
  });

  return api;
}
