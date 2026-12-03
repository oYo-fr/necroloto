import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { verifyInitData } from "../src/worker/auth.js";
import { sendCountdown } from "../src/worker/countdown.js";
import { checkDeaths } from "../src/worker/cron.js";
import type { Deps, LinkButton } from "../src/worker/deps.js";
import type { Env } from "../src/worker/env.js";
import { setAnnounceThread } from "../src/worker/db.js";
import { formatDate } from "../src/worker/messages.js";
import { createApp } from "../src/worker/index.js";
import type { GameResponse } from "../src/shared/api.js";
import { claimDate, firstParagraph, lookupWikipediaMany, parseWikipediaUrl } from "../src/worker/wikidata.js";
import { createTestD1 } from "./helpers/d1.js";

const BOT_TOKEN = "123456:test-token";
const CHAT_ID = -100123;

/** Signs initData the way Telegram does, independently of the Worker's code. */
function signInitData(fields: Record<string, string>, token = BOT_TOKEN): string {
  const dataCheckString = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(dataCheckString).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

function initDataFor(userId: number, firstName: string, nowMs: number, startParam = String(CHAT_ID)) {
  return signInitData({
    auth_date: String(Math.floor(nowMs / 1000)),
    user: JSON.stringify({ id: userId, first_name: firstName }),
    start_param: startParam,
  });
}

describe("initData", () => {
  const now = Date.parse("2027-01-05T12:00:00Z");

  it("accepts data signed with the bot token", async () => {
    const data = await verifyInitData(initDataFor(7, "Joueur 1", now), BOT_TOKEN, now);
    expect(data?.user.id).toBe(7);
    expect(data?.startParam).toBe(String(CHAT_ID));
  });

  it("rejects tampered, foreign or stale data", async () => {
    const raw = initDataFor(7, "Joueur 1", now);
    expect(await verifyInitData(raw.replace("start_param=-100123", "start_param=-100999"), BOT_TOKEN, now)).toBeNull();
    expect(await verifyInitData(raw, "999:other-token", now)).toBeNull();
    expect(await verifyInitData(raw, BOT_TOKEN, now + 2 * 24 * 3600 * 1000)).toBeNull();
    expect(await verifyInitData("user=x", BOT_TOKEN, now)).toBeNull();
  });
});

describe("messages", () => {
  it("writes the first day of a month as « 1er »", () => {
    expect(formatDate("2027-05-01")).toBe("1er mai 2027");
    expect(formatDate("2027-05-11")).toBe("11 mai 2027");
  });
});

describe("wikidata parsing", () => {
  it("keeps the first paragraph of a Wikipedia intro, without the holes of removed notes", () => {
    expect(firstParagraph("\nJean Dujardin ( ), né le 19 juin 1972 , est un acteur.\nDeuxième paragraphe.")).toBe(
      "Jean Dujardin, né le 19 juin 1972, est un acteur.",
    );
    const long = "Une phrase assez longue pour remplir. ".repeat(30);
    expect(firstParagraph(long)!.length).toBeLessThanOrEqual(600);
    expect(firstParagraph(long)!.endsWith(".")).toBe(true);
    expect(firstParagraph("  \n ")).toBeNull();
  });

  it("reads Wikipedia links", () => {
    expect(parseWikipediaUrl("https://fr.wikipedia.org/wiki/Jean_Dupont_(acteur)")).toEqual({
      lang: "fr",
      title: "Jean Dupont (acteur)",
    });
    expect(parseWikipediaUrl("https://fr.m.wikipedia.org/wiki/%C3%89lise")).toEqual({ lang: "fr", title: "Élise" });
    expect(parseWikipediaUrl("http://fr.wikipedia.org/wiki/X")).toBeNull();
    expect(parseWikipediaUrl("https://evil.example/wiki/X")).toBeNull();
  });

  it("keeps only day-precise dates, preferring the preferred rank", () => {
    const claim = (time: string, precision: number, rank = "normal") => ({
      rank,
      mainsnak: { datavalue: { value: { time, precision } } },
    });
    expect(claimDate({ P570: [claim("+2026-03-04T00:00:00Z", 11)] }, "P570")).toBe("2026-03-04");
    expect(claimDate({ P570: [claim("+2026-00-00T00:00:00Z", 9)] }, "P570")).toBeNull();
    expect(
      claimDate({ P569: [claim("+1930-01-01T00:00:00Z", 11), claim("+1931-02-02T00:00:00Z", 11, "preferred")] }, "P569"),
    ).toBe("1931-02-02");
    expect(claimDate({}, "P570")).toBeNull();
  });
});

describe("batched Wikipedia lookup", () => {
  it("resolves many links in one request per site, following redirects", async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: string) => {
      calls.push(input);
      const json = input.includes("wikipedia.org")
        ? {
            query: {
              redirects: [{ from: "Juan Carlos Ier", to: "Juan Carlos Ier d'Espagne" }],
              pages: {
                "1": { title: "Akihito", pageprops: { wikibase_item: "Q1" } },
                "2": { title: "Juan Carlos Ier d'Espagne", pageprops: { wikibase_item: "Q2" } },
                "-1": { title: "Inconnu", missing: "" },
              },
            },
          }
        : {
            entities: {
              Q1: { labels: { fr: { value: "Akihito" } }, claims: { P569: [{ mainsnak: { datavalue: { value: { time: "+1933-12-23T00:00:00Z", precision: 11 } } } }] } },
              Q2: { labels: { fr: { value: "Juan Carlos" } }, claims: {} },
            },
          };
      return new Response(JSON.stringify(json));
    }) as unknown as typeof fetch;

    const urls = [
      "https://fr.wikipedia.org/wiki/Akihito",
      "https://fr.wikipedia.org/wiki/Juan_Carlos_Ier",
      "https://fr.wikipedia.org/wiki/Inconnu",
    ];
    const found = await lookupWikipediaMany(urls, fakeFetch);
    expect(calls).toHaveLength(2);
    expect(found.get(urls[0]!)).toMatchObject({ wikidataId: "Q1", name: "Akihito", birthDate: "1933-12-23" });
    expect(found.get(urls[1]!)).toMatchObject({ wikidataId: "Q2", birthDate: null });
    expect(found.get(urls[2]!)).toBeNull();
  });
});

describe("worker", () => {
  let env: Env;
  let now: Date;
  let members: Set<number>;
  let wikidataDeaths: Map<string, string>;
  let sent: { chatId: number; text: string; threadId?: number; button?: LinkButton }[];
  const deps: Deps = {
    now: () => now,
    isChatMember: async (_token, chatId, userId) => chatId === CHAT_ID && members.has(userId),
    lookupWikipedia: async (url) =>
      url.endsWith("/Doyenne")
        ? { wikidataId: "Q1", name: "Doyenne", birthDate: "1930-03-01", deathDate: null }
        : url.endsWith("/Deja_morte")
          ? { wikidataId: "Q9", name: "Déjà morte", birthDate: "1930-03-01", deathDate: "2026-12-01" }
          : url.endsWith("/Hors_liste")
            ? { wikidataId: "Q7", name: "Hors Liste", birthDate: "1940-02-01", deathDate: "2027-04-30" }
            : url.endsWith("/Pas_encore")
              ? { wikidataId: "Q8", name: "Pas Encore", birthDate: null, deathDate: null }
              : null,
    lookupWikipediaMany: async (urls) =>
      new Map(urls.map((u) => [u, u.endsWith("/Cadet") ? { wikidataId: "Q5", name: "Cadet", birthDate: null, deathDate: null } : null])),
    fetchSummaries: async (urls) =>
      new Map(urls.map((u) => [u, { intro: `Intro de ${u.split("/").pop()}.`, image: `${u}.jpg` }])),
    fetchDeathDates: async (ids) => new Map([...wikidataDeaths].filter(([id]) => ids.includes(id))),
    sendMessage: async (_token, chatId, text, threadId, button) => void sent.push({ chatId, text, threadId, button }),
  };
  const app = createApp(deps);

  beforeEach(() => {
    env = {
      DB: createTestD1(),
      TELEGRAM_BOT_TOKEN: BOT_TOKEN,
      TELEGRAM_WEBHOOK_SECRET: "webhook-secret",
      BOT_USERNAME: "test_bot",
      MINI_APP_NAME: "app",
      TIME_ZONE: "Europe/Paris",
    };
    now = new Date("2027-01-05T12:00:00Z");
    members = new Set([1, 2]);
    wikidataDeaths = new Map();
    sent = [];
  });

  async function call(userId: number, method: string, path: string, body?: unknown) {
    const name = `Joueur ${userId}`;
    const res = await app.request(
      `/api${path}`,
      {
        method,
        headers: {
          Authorization: `tma ${initDataFor(userId, name, now.getTime())}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    );
    return { status: res.status, json: (await res.json()) as GameResponse & { error?: string } };
  }

  async function addPerson(userId: number, name: string, birthDate: string, wikiUrl?: string) {
    return call(userId, "POST", "/games/2027/people", { name, birthDate, wikiUrl });
  }

  it("refuses requests without valid initData or from outside the group", async () => {
    expect((await app.request("/api/games/2027", {}, env)).status).toBe(401);
    expect((await call(3, "GET", "/games/2027")).status).toBe(403);
  });

  it("creates the game of the year on first visit", async () => {
    const { status, json } = await call(1, "GET", "/games/2027");
    expect(status).toBe(200);
    expect(json.game).toMatchObject({ year: 2027, budget: 20, phase: "launch", refDate: "2027-01-15" });
    expect(json.people).toEqual([]);
  });

  it("plays a whole game: people, bets, freeze, death", async () => {
    expect((await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne")).status).toBe(201);
    expect((await addPerson(2, "Cadet", "1950-06-01")).status).toBe(201);

    // Validation and duplicates.
    expect((await addPerson(1, "", "1950-06-01")).json.error).toBe("bad_request");
    expect((await addPerson(1, "X", "1950-02-30")).json.error).toBe("bad_request");
    expect((await addPerson(1, "cadet", "1951-01-01")).json.error).toBe("duplicate_person");
    expect(
      (await addPerson(1, "Déjà morte", "1930-03-01", "https://fr.wikipedia.org/wiki/Deja_morte")).json.error,
    ).toBe("person_died_before_game");

    const { json: state } = await call(1, "GET", "/games/2027");
    const doyenne = state.people.find((p) => p.name === "Doyenne")!;
    const cadet = state.people.find((p) => p.name === "Cadet")!;
    expect(doyenne).toMatchObject({ age: 96, necroScore: 1 });
    expect(cadet).toMatchObject({ age: 76, necroScore: 21 });

    // Bets: one per player and person, within the budget.
    expect((await call(1, "PUT", `/games/2027/bets/${cadet.id}`, { stake: 15 })).status).toBe(200);
    expect((await call(1, "PUT", `/games/2027/bets/${doyenne.id}`, { stake: 6 })).json.error).toBe("over_budget");
    expect((await call(1, "PUT", `/games/2027/bets/${doyenne.id}`, { stake: 5 })).status).toBe(200);
    expect((await call(2, "PUT", `/games/2027/bets/${cadet.id}`, { stake: 3 })).status).toBe(200);
    expect((await call(2, "PUT", `/games/2027/bets/${cadet.id}`, { stake: 4 })).status).toBe(200);
    expect((await call(2, "PUT", "/games/2027/bets/999", { stake: 1 })).json.error).toBe("unknown_person");

    // Removing a bet with a stake of 0.
    expect((await call(1, "PUT", `/games/2027/bets/${doyenne.id}`, { stake: 0 })).status).toBe(200);
    const { json: afterBets } = await call(2, "GET", "/games/2027");
    expect(afterBets.bets).toHaveLength(2);
    expect(afterBets.people.find((p) => p.id === cadet.id)).toMatchObject({ betCount: 2, odds: 1 });
    expect(afterBets.ranking.map((p) => p.name).sort()).toEqual(["Joueur 1", "Joueur 2"]);

    // Bets and people are frozen after January 15th, Paris time.
    now = new Date("2027-01-15T23:30:00Z");
    expect((await call(1, "PUT", `/games/2027/bets/${cadet.id}`, { stake: 1 })).json.error).toBe("not_in_launch_phase");
    expect((await call(1, "PATCH", `/games/2027/people/${cadet.id}`, { name: "C", birthDate: "1950-06-01" })).json.error).toBe(
      "not_in_launch_phase",
    );

    // A death recorded by hand pays out.
    now = new Date("2027-03-10T12:00:00Z");
    expect((await call(1, "POST", `/games/2027/people/${cadet.id}/death`, { deathDate: "2027-03-11" })).json.error).toBe(
      "invalid_date",
    );
    const { status, json: end } = await call(1, "POST", `/games/2027/people/${cadet.id}/death`, { deathDate: "2027-03-09" });
    expect(status).toBe(200);
    const gains = Object.fromEntries(end.ranking.map((p) => [p.name, p.gains]));
    // Stake × NecroScore 21 × odds 2 players / 2 bets.
    expect(gains).toEqual({ "Joueur 1": 15 * 21, "Joueur 2": 4 * 21 });
    expect(end.ranking[0]!.name).toBe("Joueur 1");
  });

  it("records deaths found on Wikidata once, and announces them in the group", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    await addPerson(1, "Cadet", "1950-06-01");
    const { json } = await call(1, "GET", "/games/2027");
    const doyenne = json.people.find((p) => p.name === "Doyenne")!;
    await call(1, "PUT", `/games/2027/bets/${doyenne.id}`, { stake: 2 });

    now = new Date("2027-05-02T07:00:00Z");
    expect(await checkDeaths(env, deps)).toBe(0);

    wikidataDeaths.set("Q1", "2027-05-01");
    expect(await checkDeaths(env, deps)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.chatId).toBe(CHAT_ID);
    expect(sent[0]!.text).toContain("Doyenne");
    expect(sent[0]!.text).toContain("Joueur 1 : +2 👼");
    expect(sent[0]!.text).toContain("<i>Intro de Doyenne.</i>\n<a href=\"https://fr.wikipedia.org/wiki/Doyenne\">Wikipédia ↗</a>");

    expect(sent[0]!.threadId).toBeUndefined();

    expect(await checkDeaths(env, deps)).toBe(0);
    const { json: after } = await call(1, "GET", "/games/2027");
    expect(after.people.find((p) => p.name === "Doyenne")!.deathDate).toBe("2027-05-01");
  });

  it("announces deaths in the chosen forum topic, or in General if it is gone", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    await setAnnounceThread(env.DB, CHAT_ID, 42);
    now = new Date("2027-05-02T07:00:00Z");
    wikidataDeaths.set("Q1", "2027-05-01");
    const failing: Deps = {
      ...deps,
      sendMessage: async (token, chatId, text, threadId) => {
        if (threadId === 42) throw new Error("message thread not found");
        return deps.sendMessage(token, chatId, text, threadId);
      },
    };
    expect(await checkDeaths(env, failing)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.threadId).toBeUndefined();
  });

  it("posts announcements in the topic set with /ici", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    await setAnnounceThread(env.DB, CHAT_ID, 42);
    now = new Date("2027-05-02T07:00:00Z");
    wikidataDeaths.set("Q1", "2027-05-01");
    expect(await checkDeaths(env, deps)).toBe(1);
    expect(sent[0]!.threadId).toBe(42);
  });

  it("finds the Wikidata id of people imported with only a Wikipedia link", async () => {
    await addPerson(1, "Cadet", "1950-06-01");
    const { id } = (await call(1, "GET", "/games/2027")).json.people[0]!;
    await env.DB.prepare("UPDATE people SET wiki_url = 'https://fr.wikipedia.org/wiki/Cadet' WHERE id = ?1").bind(id).run();
    now = new Date("2027-05-02T07:00:00Z");
    wikidataDeaths.set("Q5", "2027-05-01");
    expect(await checkDeaths(env, deps)).toBe(1);
    expect(sent[0]!.text).toContain("Cadet");
  });

  it("ignores Wikidata deaths outside the game year", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    now = new Date("2028-01-03T07:00:00Z");
    wikidataDeaths.set("Q1", "2028-01-02");
    expect(await checkDeaths(env, deps)).toBe(0);
    expect(sent).toEqual([]);
  });

  it("opens next year's game before January 1st, and only that one", async () => {
    now = new Date("2026-12-10T12:00:00Z");
    const { json: games } = (await call(1, "GET", "/games")) as unknown as { json: { years: number[] } };
    expect(games.years).toEqual([2027, 2026]);
    expect((await call(1, "GET", "/games/2028")).json.error).toBe("year_unavailable");
    expect((await call(1, "GET", "/games/2020")).json.error).toBe("year_unavailable");

    const { json } = await call(1, "GET", "/games/2027");
    expect(json.game).toMatchObject({ phase: "before", open: true });
    expect((await addPerson(1, "Cadet", "1950-06-01")).status).toBe(201);
    const id = (await call(1, "GET", "/games/2027")).json.people[0]!.id;
    expect((await call(1, "PUT", `/games/2027/bets/${id}`, { stake: 3 })).status).toBe(200);
    expect((await call(1, "GET", "/games/2026")).json.game.open).toBe(false);
  });

  it("removes a person who dies before the game starts and gives the stakes back", async () => {
    now = new Date("2026-12-10T12:00:00Z");
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    await addPerson(1, "Cadet", "1950-06-01");
    const people = (await call(1, "GET", "/games/2027")).json.people;
    const [doyenne, cadet] = ["Doyenne", "Cadet"].map((n) => people.find((p) => p.name === n)!);
    await call(1, "PUT", `/games/2027/bets/${doyenne!.id}`, { stake: 15 });
    await call(1, "PUT", `/games/2027/bets/${cadet!.id}`, { stake: 5 });

    // By hand…
    const { json } = await call(1, "POST", `/games/2027/people/${cadet!.id}/death`, { deathDate: "2026-12-09" });
    expect(json.people.map((p) => p.name)).toEqual(["Doyenne"]);
    expect(json.bets.map((b) => b.stake)).toEqual([15]);

    // …and from Wikidata, with an announcement.
    wikidataDeaths.set("Q1", "2026-12-10");
    expect(await checkDeaths(env, deps)).toBe(1);
    expect(sent[0]!.text).toContain("avant le début de la partie 2027");
    const after = (await call(1, "GET", "/games/2027")).json;
    expect(after.people).toEqual([]);
    expect(after.bets).toEqual([]);
  });

  it("lets a member claim an imported player and their bets, once", async () => {
    await addPerson(1, "Cadet", "1950-06-01");
    const game = (await call(1, "GET", "/games/2027")).json.game;
    const personId = (await call(1, "GET", "/games/2027")).json.people[0]!.id;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO players (game_id, user_id, name) VALUES (?1, -1, 'Importé')").bind(game.id),
      env.DB.prepare("INSERT INTO bets (game_id, user_id, person_id, stake) VALUES (?1, -1, ?2, 4)").bind(game.id, personId),
    ]);
    const before = (await call(2, "GET", "/games/2027")).json;
    expect(before.me.isPlayer).toBe(false);
    expect(before.ranking.map((p) => p.playerId)).toEqual([-1]);

    expect((await call(2, "POST", "/games/2027/players/1/claim")).json.error).toBe("not_claimable");
    const { json } = await call(2, "POST", "/games/2027/players/-1/claim");
    expect(json.me.isPlayer).toBe(true);
    expect(json.ranking).toMatchObject([{ playerId: 2, name: "Importé", stake: 4 }]);
    expect((await call(1, "POST", "/games/2027/players/-1/claim")).json.error).toBe("not_claimable");

    // A player cannot claim a second imported player.
    await env.DB.prepare("INSERT INTO players (game_id, user_id, name) VALUES (?1, -2, 'Autre')").bind(game.id).run();
    expect((await call(2, "POST", "/games/2027/players/-2/claim")).json.error).toBe("already_player");
  });

  it("tells each member once about recent deaths, in the Mini App", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    now = new Date("2027-05-02T07:00:00Z");
    wikidataDeaths.set("Q1", "2027-05-01");
    await checkDeaths(env, deps);

    const { json } = await call(1, "GET", "/games/2027");
    const doyenne = json.people.find((p) => p.name === "Doyenne")!;
    expect(json.me.unseenDeaths).toEqual([doyenne.id]);

    expect((await call(1, "POST", "/games/2027/deaths/seen", { personIds: [doyenne.id] })).status).toBe(200);
    expect((await call(1, "GET", "/games/2027")).json.me.unseenDeaths).toEqual([]);
    expect((await call(2, "GET", "/games/2027")).json.me.unseenDeaths).toEqual([doyenne.id]);

    now = new Date("2027-06-15T07:00:00Z"); // over 30 days later: old news
    expect((await call(2, "GET", "/games/2027")).json.me.unseenDeaths).toEqual([]);
  });

  it("announces the death of someone outside the list", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    now = new Date("2027-05-02T07:00:00Z");
    const post = (userId: number, body: object) => call(userId, "POST", "/games/2027/external-deaths", body);

    expect((await post(1, { wikiUrl: "https://fr.wikipedia.org/wiki/Inconnu" })).json.error).toBe("wiki_not_found");

    const { status, json } = await post(1, { wikiUrl: "https://fr.wikipedia.org/wiki/Hors_liste" });
    expect(status).toBe(200);
    expect(json.externalDeaths).toEqual([
      {
        id: expect.any(Number),
        name: "Hors Liste",
        birthDate: "1940-02-01",
        deathDate: "2027-04-30",
        wikiUrl: "https://fr.wikipedia.org/wiki/Hors_liste",
        wikiIntro: "Intro de Hors_liste.",
        wikiImage: "https://fr.wikipedia.org/wiki/Hors_liste.jpg",
        announcedBy: "Joueur 1",
      },
    ]);
    expect(json.me.unseenExternalDeaths).toEqual([]); // the announcer has seen it
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("<b>Hors Liste nous a quittés</b>\nPersonne ne l'avait celui-ci.");
    expect(sent[0]!.text).toContain("<i>Intro de Hors_liste.</i>");
    expect(sent[0]!.text).toContain("à 87 ans");

    expect((await post(2, { wikiUrl: "https://fr.wikipedia.org/wiki/Hors_liste" })).json.error).toBe("already_announced");
    const other = (await call(2, "GET", "/games/2027")).json;
    expect(other.me.unseenExternalDeaths).toEqual([json.externalDeaths[0]!.id]);
    await call(2, "POST", "/games/2027/deaths/seen", { externalIds: [json.externalDeaths[0]!.id] });
    expect((await call(2, "GET", "/games/2027")).json.me.unseenExternalDeaths).toEqual([]);

    // Wikidata does not know the death yet: the date is asked.
    const late = "https://fr.wikipedia.org/wiki/Pas_encore";
    expect((await post(1, { wikiUrl: late })).json.error).toBe("death_date_needed");
    expect((await post(1, { wikiUrl: late, deathDate: "2027-05-03" })).json.error).toBe("invalid_date");
    expect((await post(1, { wikiUrl: late, deathDate: "2027-05-01" })).status).toBe(200);
  });

  it("records a death reported by hand like a death found on Wikidata", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    await addPerson(1, "Cadet", "1950-06-01");
    const { json } = await call(1, "GET", "/games/2027");
    const [cadet, doyenne] = [json.people.find((p) => p.name === "Cadet")!, json.people.find((p) => p.name === "Doyenne")!];
    await call(2, "PUT", `/games/2027/bets/${doyenne.id}`, { stake: 3 });
    now = new Date("2027-05-02T07:00:00Z");

    // "Signaler le décès" on a card.
    await call(1, "POST", `/games/2027/people/${cadet.id}/death`, { deathDate: "2027-05-01" });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Décès de <b>Cadet</b>");

    // The candle button with the Wikipedia page of someone in the list.
    const post = (body: object) => call(1, "POST", "/games/2027/external-deaths", body);
    expect((await post({ wikiUrl: "https://fr.wikipedia.org/wiki/Doyenne" })).json.error).toBe("death_date_needed");
    const res = await post({ wikiUrl: "https://fr.wikipedia.org/wiki/Doyenne", deathDate: "2027-05-01" });
    expect(res.json.people.find((p) => p.name === "Doyenne")!.deathDate).toBe("2027-05-01");
    expect(res.json.externalDeaths).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(sent[1]!.text).toContain("Décès de <b>Doyenne</b>");
    expect(sent[1]!.text).toContain("Joueur 2 : +");
    expect(sent[1]!.text).toContain("<i>Intro de Doyenne.</i>");
    expect((await call(2, "GET", "/games/2027")).json.me.unseenDeaths).toContain(doyenne.id);
    expect((await post({ wikiUrl: "https://fr.wikipedia.org/wiki/Doyenne" })).json.error).toBe("person_died");
  });

  it("counts down the days left to bet at midnight, from January 1st to 15th", async () => {
    now = new Date("2026-12-20T12:00:00Z");
    await addPerson(1, "Doyenne", "1930-03-01"); // prepares the 2027 game in this chat

    now = new Date("2026-12-30T23:00:00Z"); // December 31st, midnight in Paris
    expect(await sendCountdown(env, deps)).toBe(0);

    now = new Date("2026-12-31T23:00:05Z"); // January 1st
    expect(await sendCountdown(env, deps)).toBe(1);
    expect(sent[0]!.chatId).toBe(CHAT_ID);
    expect(sent[0]!.text).toContain("bienvenue dans le Nécroloto 2027");
    expect(sent[0]!.text).toContain("Il vous reste 15 jours pour dépenser vos 💀 ou les redistribuer !");
    expect(sent[0]!.button).toEqual({
      text: "Ouvrir le Nécroloto",
      url: `https://t.me/test_bot/app?startapp=${CHAT_ID}`,
    });

    await setAnnounceThread(env.DB, CHAT_ID, 42);
    now = new Date("2027-01-01T23:00:05Z"); // January 2nd
    await sendCountdown(env, deps);
    expect(sent[1]!.text).toBe(
      "Ne soyez pas en Petretard sur votre Nécroloto ! Il vous reste 14 jours pour dépenser vos 💀 ou les redistribuer !",
    );
    expect(sent[1]!.threadId).toBe(42);

    now = new Date("2027-01-14T23:00:05Z"); // January 15th
    await sendCountdown(env, deps);
    expect(sent[2]!.text).toContain("Il vous reste 1 jour pour");

    now = new Date("2027-01-15T23:00:05Z"); // January 16th: bets are frozen
    expect(await sendCountdown(env, deps)).toBe(0);
  });

  it("rejects webhook calls without the secret token", async () => {
    const res = await app.request("/telegram/webhook", { method: "POST", body: "{}" }, env);
    expect(res.status).toBe(401);
  });
});
