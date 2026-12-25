import { Hono, type Context } from "hono";
import {
  canAddPerson,
  canEditPerson,
  canReview,
  canSetBet,
  clockIn,
  retroYear,
  todayIn,
  type IsoDate,
  type RuleCheck,
} from "../engine/index.js";
import type { ApiErrorCode, DeathNews, NewsPlayer, DeathPreview, GameResponse, GameState, GamesResponse, RetroView } from "../shared/api.js";
import { isImportedPlayer } from "../shared/api.js";
import { displayName, verifyInitData, type TelegramUser } from "./auth.js";
import * as db from "./db.js";
import { checkDeaths } from "./cron.js";
import { recordDeath, toDeathNews } from "./deaths.js";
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

/** Someone outside every list can be announced dead until this long after their death. */
const EXTERNAL_DEATH_MAX_AGE_MS = 60 * 24 * 3600 * 1000;

/** A check asked from the Mini App runs at most this often. */
const CHECK_GAP_MS = 60 * 1000;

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

/** An https link to a picture, short enough to store. */
function isImageUrl(value: string): boolean {
  if (value.length > 500) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function parseId(value: string | undefined): number | null {
  return value && /^-?\d{1,15}$/.test(value) ? Number(value) : null;
}

const currentYear = (today: IsoDate) => Number(today.slice(0, 4));

/** Next year's game opens on December 1st. */
const nextYearOpen = (today: IsoDate) => today.slice(5, 7) === "12";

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
    // `<chat_id>`, or `<chat_id>_<announcement id>` from the button of a death announcement.
    // Opened from the bot's profile (main Mini App), there is none: the member's group is used.
    const userId = init.user.id;
    const isMember = async (chatId: number) => {
      if (await db.memberCheckedSince(c.env.DB, chatId, userId, now.getTime() - MEMBER_CACHE_MS)) return true;
      if (!(await deps.isChatMember(c.env.TELEGRAM_BOT_TOKEN, chatId, userId))) return false;
      await db.saveMemberCheck(c.env.DB, chatId, userId, now.getTime());
      return true;
    };
    const start = /^(-\d{1,15})(?:_\d{1,10})?$/.exec(init.startParam ?? "");
    let chatId: number | undefined;
    if (start) {
      chatId = Number(start[1]);
      if (!(await isMember(chatId))) return fail(c, "not_a_member", 403);
    } else {
      for (const chat of await db.listChats(c.env.DB)) {
        if (await isMember(chat)) {
          chatId = chat;
          break;
        }
      }
      if (chatId === undefined) return fail(c, "no_game", 400);
    }

    c.set("user", init.user);
    c.set("chatId", chatId);
    c.set("today", todayIn(c.env.TIME_ZONE, now));
    await next();
  });

  /** Years to offer: the games of the group, plus this year's, and next year's in December. */
  api.get("/games", async (c) => {
    const year = currentYear(c.var.today);
    const years = new Set([...(await db.listGameYears(c.env.DB, c.var.chatId)), year]);
    if (nextYearOpen(c.var.today)) years.add(year + 1);
    return c.json({ years: [...years].sort((a, b) => b - a), currentYear: year } satisfies GamesResponse);
  });

  /**
   * Runs the periodic check now (deaths, missing Wikidata ids and pictures), for every group,
   * at most once a minute. `ran: false` when it ran less than a minute ago.
   */
  api.post("/check", async (c) => {
    if (!(await db.claimRun(c.env.DB, "check", deps.now().getTime(), CHECK_GAP_MS))) return c.json({ ran: false, deaths: 0 });
    const deaths = await checkDeaths(c.env, deps);
    return c.json({ ran: true, deaths });
  });

  /**
   * The candle button's search: a Wikipedia link gives that article, a name the articles
   * that match it (best first).
   */
  api.get("/search", async (c) => {
    const query = (c.req.query("q") ?? "").trim();
    if (!query || query.length > 200) return fail(c, "bad_request", 400);
    if (parseWikipediaUrl(query)) return c.json({ results: [{ url: query, title: "", description: null, image: null }] });
    try {
      return c.json({ results: await deps.searchWikipedia(query) });
    } catch (err) {
      console.error("Wikipedia search failed", err);
      return fail(c, "wiki_not_found", 404);
    }
  });

  /** One announcement of the group, opened from the button of the bot's message. */
  api.get("/deaths/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const row = Number.isInteger(id) ? await db.findDeathNewsById(c.env.DB, c.var.chatId, id) : null;
    if (!row) return fail(c, "not_found", 404);
    return c.json(await newsFor(c, row));
  });

  /** What the candle button shows of a person before announcing their death. */
  api.get("/preview", async (c) => {
    const url = c.req.query("url") ?? "";
    if (!parseWikipediaUrl(url)) return fail(c, "bad_request", 400);
    const [wiki, summary] = await Promise.all([
      deps.lookupWikipedia(url).catch(() => null),
      deps.fetchSummaries([url]).then((found) => found.get(url) ?? null, () => null),
    ]);
    if (!wiki) return fail(c, "wiki_not_found", 404);
    const preview: DeathPreview = {
      url,
      name: wiki.name ?? parseWikipediaUrl(url)!.title,
      birthDate: wiki.birthDate,
      deathDate: wiki.deathDate,
      intro: summary?.intro ?? null,
      image: summary?.image ?? null,
    };
    return c.json(preview);
  });

  /**
   * A player's Telegram profile photo, for the podium. Only for players of the caller's
   * group; the phone keeps it a day.
   */
  api.get("/players/:id/photo", async (c) => {
    const userId = parseId(c.req.param("id"));
    if (userId === null || isImportedPlayer(userId) || !(await db.isPlayerInChat(c.env.DB, c.var.chatId, userId))) {
      return fail(c, "not_found", 404);
    }
    const photo = await deps.fetchProfilePhoto(c.env.TELEGRAM_BOT_TOKEN, userId).catch(() => null);
    const cacheControl = "private, max-age=86400";
    return photo
      ? new Response(photo, { headers: { "Content-Type": "image/jpeg", "Cache-Control": cacheControl } })
      : new Response(null, { status: 404, headers: { "Cache-Control": cacheControl } });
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

  // Past games must exist; this year's, and next year's from December 1st, are created on first visit.
  game.use("*", async (c, next) => {
    const year = parseId(c.req.param("year"));
    const thisYear = currentYear(c.var.today);
    if (year === null || year > thisYear + 1 || (year === thisYear + 1 && !nextYearOpen(c.var.today))) {
      return fail(c, "year_unavailable", 404);
    }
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
    const [people, bets, players, isPlayer, news] = await Promise.all([
      db.listPeople(c.env.DB, g.id),
      db.listBets(c.env.DB, g.id),
      db.listPlayers(c.env.DB, g.id),
      db.isPlayer(c.env.DB, g.id, c.var.user.id),
      db.listUnseenDeathNews(c.env.DB, c.var.chatId, c.var.user.id, deps.now().getTime() - DEATH_NEWS_MS),
    ]);
    const state = buildGameState(g, people, bets, players, c.var.today);
    const unseenDeaths: DeathNews[] = [];
    for (const row of news) unseenDeaths.push(await newsFor(c, row));
    const checked = await db.lastRun(c.env.DB, "deaths-checked");
    return {
      ...state,
      lastDeathCheck: checked === null ? null : new Date(checked).toISOString(),
      me: { id: c.var.user.id, isPlayer, unseenDeaths, unseenRetro: await unseenRetro(c) },
    };
  }

  /** From December 31st 23:59 to January 31st, the game just over, if the caller played it and has not seen its review. */
  async function unseenRetro(c: Context<AppEnv>): Promise<number | null> {
    const year = retroYear(c.var.today, clockIn(c.env.TIME_ZONE, deps.now()));
    if (year === null) return null;
    const last = await db.findGame(c.env.DB, c.var.chatId, year);
    if (!last || !(await db.isPlayer(c.env.DB, last.id, c.var.user.id))) return null;
    return (await db.hasSeenRetro(c.env.DB, last.id, c.var.user.id)) ? null : last.year;
  }

  /** An announcement as the caller sees it: with their place in the ranking if they won. */
  async function newsFor(c: Context<AppEnv>, row: db.DeathNewsRow): Promise<DeathNews> {
    const won = (JSON.parse(row.winners_json) as { playerId: number }[]).some((w) => w.playerId === c.var.user.id);
    return toDeathNews(row, won && row.game_id !== null ? await rankIn(c, row.game_id) : null);
  }

  /** The caller's place in a game's ranking (ties share a place). */
  async function rankIn(c: Context<AppEnv>, gameId: number): Promise<DeathNews["myRank"]> {
    const g = await db.findGameById(c.env.DB, gameId);
    if (!g) return null;
    const [people, bets, players] = await Promise.all([
      db.listPeople(c.env.DB, g.id),
      db.listBets(c.env.DB, g.id),
      db.listPlayers(c.env.DB, g.id),
    ]);
    const { ranking } = buildGameState(g, people, bets, players, c.var.today);
    const me = ranking.find((p) => p.playerId === c.var.user.id);
    if (!me) return null;
    return { rank: ranking.filter((p) => p.gains > me.gains).length + 1, of: ranking.length };
  }

  /** Validates a person form and resolves its Wikidata id from the Wikipedia link. */
  async function readPersonInput(c: Context<AppEnv>) {
    const body = await readJson(c);
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const birthDate = body?.birthDate;
    const wikiUrl = typeof body?.wikiUrl === "string" && body.wikiUrl.trim() ? body.wikiUrl.trim() : null;
    if (!name || name.length > 100 || !isIsoDate(birthDate) || birthDate > c.var.today) return null;
    if (wikiUrl && !parseWikipediaUrl(wikiUrl)) return null;
    const [wiki, summary] = wikiUrl
      ? await Promise.all([
          deps.lookupWikipedia(wikiUrl).catch(() => null),
          // undefined when Wikipedia did not answer: the periodic check will try again.
          deps.fetchSummaries([wikiUrl]).then((found) => found.get(wikiUrl) ?? null, () => undefined),
        ])
      : [null, null];
    const wikiImage = summary === undefined ? null : (summary?.image ?? (wikiUrl ? "" : null));
    return {
      input: { name, birthDate, wikiUrl, wikidataId: wiki?.wikidataId ?? null, wikiImage } satisfies db.PersonInput,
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
    if (form.deathDate) return fail(c, "person_died", 409);
    if (await db.findDuplicate(c.env.DB, g.id, form.input.name, form.input.wikidataId, row.id)) {
      return fail(c, "duplicate_person", 409);
    }
    await db.updatePerson(c.env.DB, g.id, row.id, form.input);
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
    // Told in the group 5 minutes after the player's last change (see bet-news.ts).
    const before = myBets.find((b) => b.personId === String(personId))?.stake ?? 0;
    await db.notePendingBet(c.env.DB, g.id, c.var.user.id, personId, before, deps.now().getTime());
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

  /**
   * The candle button: announces a death from a Wikipedia link, once Wikidata knows it.
   * Same path as the periodic check, whether the person is in the group's lists or not.
   */
  game.post("/deaths", async (c) => {
    const chatId = c.var.chatId;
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
    if (!wiki.deathDate) return fail(c, "death_not_confirmed", 409);
    const deathDate = wiki.deathDate;
    if (await db.findDeathNews(c.env.DB, chatId, wiki.wikidataId)) return fail(c, "already_announced", 409);

    const rows = await db.listPersonInChat(c.env.DB, chatId, wiki.wikidataId, url);
    const alive = rows.filter((r) => r.death_date === null);
    // Already recorded dead with bets on them, before announcements existed. Without any bet,
    // the check recorded them silently: they can still be announced, like someone outside every list.
    if (rows.length > 0 && alive.length === 0) {
      const bets = await Promise.all(rows.map((r) => db.listBetsOnPerson(c.env.DB, r.id)));
      if (bets.some((b) => b.length > 0)) return fail(c, "already_announced", 409);
    }
    // Outside every list, only recent deaths: this is news, not an obituary archive.
    const oldest = new Date(deps.now().getTime() - EXTERNAL_DEATH_MAX_AGE_MS).toISOString().slice(0, 10);
    if (deathDate > c.var.today || (alive.length === 0 && deathDate < oldest)) return fail(c, "invalid_date", 409);

    const summary = await deps.fetchSummaries([url]).then(
      (found) => found.get(url) ?? null,
      (err) => {
        console.error("Could not fetch the Wikipedia summary", err);
        return null;
      },
    );
    // A picture given by hand replaces the article's, for the announcement and the lists.
    const imageUrl = typeof body?.imageUrl === "string" ? body.imageUrl.trim() : "";
    if (imageUrl && !isImageUrl(imageUrl)) return fail(c, "bad_request", 400);
    if (imageUrl) {
      for (const row of rows) await db.setWikiImage(c.env.DB, row.id, imageUrl);
    }
    const facts = {
      wikidataId: wiki.wikidataId,
      name: rows[0]?.name ?? wiki.name ?? page.title,
      birthDate: rows[0]?.birth_date ?? wiki.birthDate,
      deathDate,
      wikiUrl: url,
      summary: imageUrl ? { intro: summary?.intro ?? null, image: imageUrl } : summary,
    };
    await recordDeath(c.env, deps, chatId, facts, alive, c.var.today, displayName(c.var.user));
    return c.json(await gameState(c));
  });

  /**
   * Review of a finished game for the caller: the deaths they won on, those they missed but
   * others had, and the final ranking. Wikipedia intros come from the announcements, or are
   * looked up for deaths recorded before announcements existed.
   */
  game.get("/retro", async (c) => {
    const g = c.var.game;
    if (!canReview(g.year, c.var.today, clockIn(c.env.TIME_ZONE, deps.now()))) return fail(c, "year_unavailable", 404);
    const [people, bets, players, news] = await Promise.all([
      db.listPeople(c.env.DB, g.id),
      db.listBets(c.env.DB, g.id),
      db.listPlayers(c.env.DB, g.id),
      db.listChatDeathNews(c.env.DB, c.var.chatId),
    ]);
    const state = buildGameState(g, people, bets, players, c.var.today);
    const rows = new Map(people.map((p) => [p.id, p]));
    const newsOf = new Map(news.map((n) => [n.wikidata_id, n]));
    const dead = state.people
      .filter((p) => p.deadInGame)
      .sort((a, b) => a.deathDate!.localeCompare(b.deathDate!) || a.name.localeCompare(b.name));

    // Intros missing from the announcements, in one batch.
    const intros = new Map<string, string | null>();
    const lookup = dead
      .map((p) => rows.get(p.id)!)
      .filter((r) => r.wiki_url && !(r.wikidata_id && newsOf.get(r.wikidata_id)?.wiki_intro));
    if (lookup.length > 0) {
      const found = await deps.fetchSummaries(lookup.map((r) => r.wiki_url!)).catch(() => new Map());
      for (const r of lookup) intros.set(r.wiki_url!, found.get(r.wiki_url!)?.intro ?? null);
    }

    const me = c.var.user.id;
    const view = (p: GameState["people"][number]): DeathNews => {
      const row = rows.get(p.id)!;
      const n = row.wikidata_id ? newsOf.get(row.wikidata_id) : undefined;
      const intro = n?.wiki_intro ?? (p.wikiUrl ? (intros.get(p.wikiUrl) ?? null) : null);
      return deathInGame(state, p, n, intro);
    };
    const views = dead.map(view);

    // The caller's People who died after the game: « après l'heure, c'est plus l'heure ».
    const end = `${g.year}-12-31`;
    const late = state.people
      .filter((p) => p.deathDate && p.deathDate > end && state.bets.some((b) => b.personId === p.id && b.playerId === me))
      .sort((a, b) => a.deathDate!.localeCompare(b.deathDate!) || a.name.localeCompare(b.name))
      .map((p): DeathNews => {
        const row = rows.get(p.id)!;
        const n = row.wikidata_id ? newsOf.get(row.wikidata_id) : undefined;
        const announced = n && (JSON.parse(n.late_json) as NewsPlayer[]).find((l) => l.playerId === me);
        const name = state.ranking.find((r) => r.playerId === me)?.name ?? "";
        return { ...view(p), year: Number(p.deathDate!.slice(0, 4)), late: [announced ?? { playerId: me, name, gain: 0, stake: 0, years: [g.year] }] };
      });
    const mine = state.ranking.find((p) => p.playerId === me);
    const retro: RetroView = {
      year: g.year,
      found: views.filter((v) => v.winners.some((w) => w.playerId === me)),
      missed: views.filter((v) => v.winners.length > 0 && !v.winners.some((w) => w.playerId === me)),
      late,
      myGains: mine?.gains ?? 0,
      myRank: mine
        ? { rank: state.ranking.filter((p) => p.gains > mine.gains).length + 1, of: state.ranking.length }
        : null,
      ranking: state.ranking.map((p) => ({ playerId: p.playerId, name: p.name, gains: p.gains })),
    };
    return c.json(retro);
  });

  /**
   * The window of a People who died during the game, opened from the ranking's chart: the
   * group's announcement when there is one, otherwise (deaths imported with the game) the
   * same window built from the game.
   */
  game.get("/people/:id/death", async (c) => {
    const g = c.var.game;
    const id = Number(c.req.param("id"));
    const [people, bets, players] = await Promise.all([
      db.listPeople(c.env.DB, g.id),
      db.listBets(c.env.DB, g.id),
      db.listPlayers(c.env.DB, g.id),
    ]);
    const state = buildGameState(g, people, bets, players, c.var.today);
    const p = state.people.find((x) => x.id === id);
    const row = people.find((x) => x.id === id);
    if (!p || !row || !p.deadInGame) return fail(c, "not_found", 404);
    const news = row.wikidata_id
      ? (await db.listChatDeathNews(c.env.DB, c.var.chatId)).find((n) => n.wikidata_id === row.wikidata_id)
      : undefined;
    if (news && news.game_id === g.id) return c.json(await newsFor(c, news));
    let intro = news?.wiki_intro ?? null;
    if (!intro && p.wikiUrl) {
      intro = (await deps.fetchSummaries([p.wikiUrl]).catch(() => new Map())).get(p.wikiUrl)?.intro ?? null;
    }
    return c.json(deathInGame(state, p, news, intro));
  });

  game.post("/retro/seen", async (c) => {
    await db.markRetroSeen(c.env.DB, c.var.game.id, c.var.user.id);
    return c.json({ ok: true });
  });

  /** The caller has seen these deaths announced: the Mini App will not show them again. */
  game.post("/deaths/seen", async (c) => {
    const ids = (await readJson(c))?.newsIds;
    if (!Array.isArray(ids) || !ids.every((id) => Number.isInteger(id))) return fail(c, "bad_request", 400);
    await db.markDeathNewsSeen(c.env.DB, c.var.chatId, c.var.user.id, ids as number[]);
    return c.json({ ok: true });
  });

  api.route("/games/:year", game);
  return api;
}

/** The window of a People who died during a game, built from the game itself. */
function deathInGame(
  state: GameState,
  p: GameState["people"][number],
  news: db.DeathNewsRow | undefined,
  intro: string | null,
): DeathNews {
  const year = state.game.year;
  return {
    id: p.id,
    name: p.name,
    birthDate: p.birthDate,
    deathDate: p.deathDate!,
    age: p.age,
    wikiUrl: p.wikiUrl,
    wikiIntro: intro,
    wikiImage: p.wikiImage ?? news?.wiki_image ?? null,
    year,
    provisional: false,
    winners: state.bets
      .filter((b) => b.personId === p.id && b.gain > 0)
      .sort((a, b) => b.gain - a.gain)
      .map((b) => ({ playerId: b.playerId, name: b.playerName, gain: b.gain, stake: b.stake, years: [year] })),
    early: [],
    late: [],
    announcedBy: null,
    myRank: null,
  };
}
