import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { verifyInitData } from "../src/worker/auth.js";
import { sendCountdown, sendNewYear } from "../src/worker/countdown.js";
import { sendBetNews } from "../src/worker/bet-news.js";
import { checkDeaths } from "../src/worker/cron.js";
import type { Deps, LinkButton } from "../src/worker/deps.js";
import type { Env } from "../src/worker/env.js";
import { setAnnounceThread } from "../src/worker/db.js";
import { formatDate, yearsText } from "../src/worker/messages.js";
import { createApp } from "../src/worker/index.js";
import type { DeathNews, GameResponse, RetroView, WikiPerson } from "../src/shared/api.js";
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

  it("lists years the French way", () => {
    expect(yearsText([2025])).toBe("2025");
    expect(yearsText([2024, 2025])).toBe("2024 et 2025");
    expect(yearsText([2023, 2024, 2025])).toBe("2023, 2024, et 2025");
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
  /** Death dates Wikidata knows, by id: the periodic check and the candle button read them. */
  let wikidataDeaths: Map<string, string>;
  let sent: { chatId: number; text: string; threadId?: number; button?: LinkButton; image?: string }[];
  const wiki: Record<string, WikiPerson> = {
    Doyenne: { wikidataId: "Q1", name: "Doyenne", birthDate: "1930-03-01", deathDate: null },
    Deja_morte: { wikidataId: "Q9", name: "Déjà morte", birthDate: "1930-03-01", deathDate: "2026-12-01" },
    Morte_en_janvier: { wikidataId: "Q10", name: "Morte en janvier", birthDate: "1930-03-01", deathDate: "2027-01-03" },
    Hors_liste: { wikidataId: "Q7", name: "Hors Liste", birthDate: "1940-02-01", deathDate: null },
    Sans_photo: { wikidataId: "Q11", name: "Sans Photo", birthDate: "1940-02-01", deathDate: null },
  };
  const deps: Deps = {
    now: () => now,
    isChatMember: async (_token, chatId, userId) => chatId === CHAT_ID && members.has(userId),
    fetchProfilePhoto: async (_token, userId) => (userId === 1 ? (new TextEncoder().encode("jpeg of 1").buffer as ArrayBuffer) : null),
    lookupWikipedia: async (url) => {
      const person = wiki[url.split("/").pop()!];
      return person ? { ...person, deathDate: wikidataDeaths.get(person.wikidataId) ?? person.deathDate } : null;
    },
    lookupWikipediaMany: async (urls) =>
      new Map(urls.map((u) => [u, u.endsWith("/Cadet") ? { wikidataId: "Q5", name: "Cadet", birthDate: null, deathDate: null } : null])),
    fetchSummaries: async (urls) =>
      new Map(
        urls.map((u) => [u, { intro: `Intro de ${u.split("/").pop()}.`, image: u.endsWith("/Sans_photo") ? null : `${u}.jpg` }]),
      ),
    searchWikipedia: async (query) =>
      Object.entries(wiki)
        .filter(([, p]) => p.name!.toLowerCase().includes(query.toLowerCase()))
        .map(([page, p]) => ({ url: `https://fr.wikipedia.org/wiki/${page}`, title: p.name!, description: null, image: null })),
    fetchDeathDates: async (ids) => new Map([...wikidataDeaths].filter(([id]) => ids.includes(id))),
    sendMessage: async (_token, chatId, text, threadId, button, image) => void sent.push({ chatId, text, threadId, button, image }),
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
    members = new Set([1, 2, 3]);
    wikidataDeaths = new Map();
    sent = [];
  });

  async function call(userId: number, method: string, path: string, body?: unknown, startParam?: string) {
    const name = `Joueur ${userId}`;
    const res = await app.request(
      `/api${path}`,
      {
        method,
        headers: {
          Authorization: `tma ${initDataFor(userId, name, now.getTime(), startParam)}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      env,
    );
    return { status: res.status, json: (await res.json()) as GameResponse & { error?: string } };
  }

  async function addPerson(userId: number, name: string, birthDate: string, wikiUrl?: string, year = 2027) {
    return call(userId, "POST", `/games/${year}/people`, { name, birthDate, wikiUrl });
  }

  /** Adds a person to a game and puts the given players' stakes on them. */
  async function personWithBets(year: number, name: string, stakes: Record<number, number>) {
    const added = await addPerson(1, name, "1930-03-01", `https://fr.wikipedia.org/wiki/${name}`, year);
    const id = added.json.people.find((p) => p.name === name)!.id;
    for (const [user, stake] of Object.entries(stakes)) await call(Number(user), "PUT", `/games/${year}/bets/${id}`, { stake });
    return id;
  }

  const announce = (userId: number, wikiUrl: string) => call(userId, "POST", "/games/2027/deaths", { wikiUrl });

  it("refuses requests without valid initData or from outside the group", async () => {
    expect((await app.request("/api/games/2027", {}, env)).status).toBe(401);
    expect((await call(4, "GET", "/games/2027")).status).toBe(403);
  });

  it("opened from the bot's profile, without a group, uses the member's group", async () => {
    await call(1, "GET", "/games/2027"); // the group has a game
    expect((await call(1, "GET", "/games/2027", undefined, "")).status).toBe(200);
    expect((await call(4, "GET", "/games/2027", undefined, "")).json.error).toBe("no_game");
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

    // A death found on Wikidata pays out.
    now = new Date("2027-03-10T12:00:00Z");
    await env.DB.prepare("UPDATE people SET wikidata_id = 'Q5' WHERE id = ?1").bind(cadet.id).run();
    wikidataDeaths.set("Q5", "2027-03-09");
    expect(await checkDeaths(env, deps)).toBe(1);
    const { json: end } = await call(1, "GET", "/games/2027");
    const gains = Object.fromEntries(end.ranking.map((p) => [p.name, p.gains]));
    // Stake × NecroScore 21 × odds 2 players / 2 bets.
    expect(gains).toEqual({ "Joueur 1": 15 * 21, "Joueur 2": 4 * 21 });
  });

  it("refuses dead people in the list, and new bets on people who died", async () => {
    expect((await addPerson(1, "Déjà morte", "1930-03-01", "https://fr.wikipedia.org/wiki/Deja_morte")).json.error).toBe(
      "person_died_before_game",
    );
    expect(
      (await addPerson(1, "Morte en janvier", "1930-03-01", "https://fr.wikipedia.org/wiki/Morte_en_janvier")).json.error,
    ).toBe("person_died");

    // Added on January 1st, dead on the 5th: once the death is found, nobody can bet on her.
    const id = await personWithBets(2027, "Doyenne", { 1: 3 });
    expect((await call(1, "PATCH", `/games/2027/people/${id}`, {
      name: "Doyenne", birthDate: "1930-03-01", wikiUrl: "https://fr.wikipedia.org/wiki/Deja_morte",
    })).json.error).toBe("person_died");
    wikidataDeaths.set("Q1", "2027-01-05");
    await checkDeaths(env, deps);
    expect((await call(2, "PUT", `/games/2027/bets/${id}`, { stake: 2 })).json.error).toBe("person_died");
    expect((await call(1, "PUT", `/games/2027/bets/${id}`, { stake: 1 })).json.error).toBe("person_died");
  });

  it("announces a death once, with the winners, Wikipedia and a note while bets are open", async () => {
    await personWithBets(2027, "Doyenne", { 1: 2 });
    expect(await checkDeaths(env, deps)).toBe(0);

    wikidataDeaths.set("Q1", "2027-01-04");
    expect(await checkDeaths(env, deps)).toBe(1);
    expect(await checkDeaths(env, deps)).toBe(0);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.chatId).toBe(CHAT_ID);
    expect(sent[0]!.threadId).toBeUndefined();
    expect(sent[0]!.text).toBe(
      [
        "💀 Décès de <b>Doyenne</b> le 4 janvier 2027, à 96 ans au 15 janvier.",
        "<i>Intro de Doyenne.</i>",
        "",
        "Félicitations ! Un petit nouveau dans votre cimetière...",
        "• Joueur 1 : +2 👼",
        "(Gains provisoires : les cotes sont figées le 15 janvier.)",
      ].join("\n"),
    );
    const { json } = await call(1, "GET", "/games/2027");
    expect(json.people[0]!.deathDate).toBe("2027-01-04");
    // The button opens the Mini App on this announcement, which any member can read.
    const newsId = json.me.unseenDeaths[0]!.id;
    expect(sent[0]!.button).toEqual({
      text: "🕯️ Voir dans le Nécroloto",
      url: `https://t.me/test_bot/app?startapp=${CHAT_ID}_${newsId}`,
    });
    const opened = await call(1, "GET", `/deaths/${newsId}`, undefined, `${CHAT_ID}_${newsId}`);
    expect(opened.json).toMatchObject({ id: newsId, name: "Doyenne", myRank: { rank: 1 } });
    expect((await call(2, "GET", "/deaths/999")).json.error).toBe("not_found");
  });

  it("records silently a death nobody bet on, which the candle can still announce", async () => {
    await personWithBets(2027, "Doyenne", {});
    wikidataDeaths.set("Q1", "2027-01-04");
    expect(await checkDeaths(env, deps)).toBe(0);
    expect(sent).toEqual([]);
    const { json } = await call(1, "GET", "/games/2027");
    expect(json.people[0]!.deathDate).toBe("2027-01-04");
    expect(json.me.unseenDeaths).toEqual([]);

    expect((await announce(1, "https://fr.wikipedia.org/wiki/Doyenne")).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Personne ne l'avait celui-ci.");
  });

  it("tells a player's bets in the group 5 minutes after their last change, in one message", async () => {
    const doyenne = await personWithBets(2027, "Doyenne", {});
    const cadet = await personWithBets(2027, "Sans_photo", {});
    const later = (minutes: number) => (now = new Date(now.getTime() + minutes * 60_000));
    const bet = (user: number, id: number, stake: number) => call(user, "PUT", `/games/2027/bets/${id}`, { stake });

    await bet(1, doyenne, 2);
    later(4);
    expect(await sendBetNews(env, deps)).toBe(0);
    // Still changing: the 5 minutes start again.
    await bet(1, doyenne, 5);
    await bet(1, cadet, 3);
    later(4);
    expect(await sendBetNews(env, deps)).toBe(0);
    later(1);
    expect(await sendBetNews(env, deps)).toBe(1);
    expect(sent[0]!.text).toBe(
      ["🎯 <b>Joueur 1</b> a fait ses paris :", "• 5 💀 sur <b>Doyenne</b>", "• 3 💀 sur <b>Sans_photo</b>"].join("\n"),
    );
    // The picture of the People with the biggest stake, and a button to the Mini App.
    expect(sent[0]!.image).toBe("https://fr.wikipedia.org/wiki/Doyenne.jpg");
    expect(sent[0]!.button).toEqual({ text: "🎯 Voir les paris", url: `https://t.me/test_bot/app?startapp=${CHAT_ID}` });
    expect(await sendBetNews(env, deps)).toBe(0);

    // One change; a change undone tells nothing.
    await bet(1, doyenne, 4);
    await bet(2, cadet, 1);
    await bet(2, cadet, 0);
    later(5);
    expect(await sendBetNews(env, deps)).toBe(1);
    expect(sent[1]!.text).toBe("🎯 <b>Joueur 1</b> a misé 4 💀 sur <b>Doyenne</b> (au lieu de 5 💀).");
    await bet(1, cadet, 0);
    later(5);
    await sendBetNews(env, deps);
    expect(sent[2]!.text).toBe("🎯 <b>Joueur 1</b> a retiré sa mise sur <b>Sans_photo</b> (3 💀).");
    expect(sent[2]!.image).toBeUndefined();
  });

  it("opens the window of a People who died during the game, announced or not", async () => {
    const doyenne = await personWithBets(2027, "Doyenne", { 1: 2 });
    const silent = await personWithBets(2027, "Hors_liste", {});
    const alive = await personWithBets(2027, "Sans_photo", { 2: 1 });
    wikidataDeaths.set("Q1", "2027-01-04");
    wikidataDeaths.set("Q7", "2027-01-04");
    await checkDeaths(env, deps);
    const { json } = await call(1, "GET", "/games/2027");
    const announced = (await call(2, "GET", `/games/2027/people/${doyenne}/death`)).json as unknown as DeathNews;
    expect(announced).toMatchObject({ id: json.me.unseenDeaths[0]!.id, name: "Doyenne", winners: [{ playerId: 1 }] });
    // Recorded without an announcement: built from the game.
    const built = (await call(2, "GET", `/games/2027/people/${silent}/death`)).json as unknown as DeathNews;
    expect(built).toMatchObject({ id: silent, deathDate: "2027-01-04", winners: [], wikiIntro: "Intro de Hors_liste." });
    expect((await call(2, "GET", `/games/2027/people/${alive}/death`)).json.error).toBe("not_found");
  });

  it("tells who had the person a year too late or too early, and removes them from later games", async () => {
    // 2026: players 2 and 3 had Doyenne; 2027: player 1 has her, and player 3 again.
    now = new Date("2026-01-05T12:00:00Z");
    await personWithBets(2026, "Doyenne", { 2: 4, 3: 1 });
    now = new Date("2026-12-10T12:00:00Z");
    await personWithBets(2027, "Doyenne", { 1: 5, 3: 2 });
    await call(2, "GET", "/games/2027");

    // She dies in 2027, before the 2028 game where player 2 had her.
    now = new Date("2027-12-05T12:00:00Z");
    await personWithBets(2028, "Doyenne", { 2: 6 });
    wikidataDeaths.set("Q1", "2027-12-04");
    expect(await checkDeaths(env, deps)).toBe(1);

    const text = sent[0]!.text;
    expect(text).toContain("Félicitations ! Un petit nouveau dans votre cimetière...\n• Joueur 1 : +");
    expect(text).toContain("• Joueur 3 : +");
    expect(text).toContain(
      "<b>L'heure, c'est l'heure...</b>\n\n<b>...avant l'heure, c'est pas l'heure</b>\n" +
        "<i>C'est quand même pas de bol... Vous l'avez mis dans votre liste pour l'an prochain...</i>\n• Joueur 2",
    );
    expect(text).toContain(
      "<b>...après l'heure, c'est plus l'heure</b>\n<i>Petit ange parti trop tard</i>\n• Joueur 2 - <i>L'avait en 2026</i>",
    );
    expect(text).not.toContain("Joueur 3 - "); // a winner is only a winner
    expect(text).not.toContain("Gains provisoires");

    // Gone from 2028 with the stake given back; noted in 2026, where it pays nothing.
    expect((await call(2, "GET", "/games/2028")).json.people).toEqual([]);
    const past = (await call(2, "GET", "/games/2026")).json;
    expect(past.people[0]!.deathDate).toBe("2027-12-04");
    expect(past.ranking.every((p) => p.gains === 0)).toBe(true);

    // In the Mini App, each member gets the announcement once, with their own place.
    const forPlayer1 = (await call(1, "GET", "/games/2028")).json.me.unseenDeaths;
    expect(forPlayer1).toHaveLength(1);
    expect(forPlayer1[0]).toMatchObject({
      name: "Doyenne",
      year: 2027,
      provisional: false,
      early: [{ playerId: 2, stake: 6, years: [2028] }],
      late: [{ playerId: 2, years: [2026] }],
      myRank: { rank: 1, of: 2 },
    });
    expect((await call(2, "GET", "/games/2028")).json.me.unseenDeaths[0]!.myRank).toBeNull();
    await call(1, "POST", "/games/2028/deaths/seen", { newsIds: [forPlayer1[0]!.id] });
    expect((await call(1, "GET", "/games/2027")).json.me.unseenDeaths).toEqual([]);
    expect((await call(2, "GET", "/games/2027")).json.me.unseenDeaths).toHaveLength(1);

    now = new Date("2028-01-10T12:00:00Z"); // over 30 days later: old news
    expect((await call(2, "GET", "/games/2028")).json.me.unseenDeaths).toEqual([]);
  });

  it("announces deaths in the chosen forum topic, or in General if it is gone", async () => {
    await personWithBets(2027, "Doyenne", { 1: 1 });
    await setAnnounceThread(env.DB, CHAT_ID, 42);
    wikidataDeaths.set("Q1", "2027-01-04");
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
    expect(sent[0]!.text).toContain("\n\nFélicitations !");
  });

  it("shows the Wikipedia picture of People, and looks it up later for those without", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    await addPerson(1, "Cadet", "1950-06-01");
    const people = (await call(1, "GET", "/games/2027")).json.people;
    expect(people.find((p) => p.name === "Doyenne")!.wikiImage).toBe("https://fr.wikipedia.org/wiki/Doyenne.jpg");
    expect(people.find((p) => p.name === "Cadet")!.wikiImage).toBeNull();

    // Imported with a link but no picture yet: the periodic check fills it in.
    const cadet = people.find((p) => p.name === "Cadet")!;
    await env.DB.prepare("UPDATE people SET wiki_url = 'https://fr.wikipedia.org/wiki/Cadet' WHERE id = ?1").bind(cadet.id).run();
    await checkDeaths(env, deps);
    const after = (await call(1, "GET", "/games/2027")).json.people;
    expect(after.find((p) => p.name === "Cadet")!.wikiImage).toBe("https://fr.wikipedia.org/wiki/Cadet.jpg");
  });

  it("runs the check on demand from the Mini App, at most once a minute", async () => {
    await personWithBets(2027, "Doyenne", { 1: 1 });
    wikidataDeaths.set("Q1", "2027-01-04");
    const check = async () => (await call(1, "POST", "/check")).json as unknown as { ran: boolean; deaths: number };
    expect(await check()).toEqual({ ran: true, deaths: 1 });
    expect((await call(1, "GET", "/games/2027")).json.lastDeathCheck).toBe(now.toISOString());
    now = new Date(now.getTime() + 30_000);
    expect(await check()).toEqual({ ran: false, deaths: 0 });
    now = new Date(now.getTime() + 31_000);
    expect(await check()).toEqual({ ran: true, deaths: 0 });
  });

  it("serves the Telegram photo of the group's players only", async () => {
    await personWithBets(2027, "Doyenne", { 1: 2, 2: 1 });
    const photo = (userId: number, as = 2) =>
      app.request(`/api/players/${userId}/photo`, { headers: { Authorization: `tma ${initDataFor(as, "X", now.getTime())}` } }, env);
    const res = await photo(1);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/jpeg");
    expect(await res.text()).toBe("jpeg of 1");
    expect((await photo(2)).status).toBe(404); // no photo the bot can see
    expect((await photo(3)).status).toBe(404); // a member, but not a player
    expect((await photo(1, 4)).status).toBe(403); // asked from outside the group
  });

  it("posts announcements in the topic set with /ici", async () => {
    await personWithBets(2027, "Doyenne", { 1: 1 });
    await setAnnounceThread(env.DB, CHAT_ID, 42);
    wikidataDeaths.set("Q1", "2027-01-04");
    expect(await checkDeaths(env, deps)).toBe(1);
    expect(sent[0]!.threadId).toBe(42);
  });

  it("finds the Wikidata id of people imported with only a Wikipedia link", async () => {
    await addPerson(1, "Cadet", "1950-06-01");
    const { id } = (await call(1, "GET", "/games/2027")).json.people[0]!;
    await env.DB.prepare("UPDATE people SET wiki_url = 'https://fr.wikipedia.org/wiki/Cadet' WHERE id = ?1").bind(id).run();
    await call(1, "PUT", `/games/2027/bets/${id}`, { stake: 1 });
    wikidataDeaths.set("Q5", "2027-01-04");
    expect(await checkDeaths(env, deps)).toBe(1);
    expect(sent[0]!.text).toContain("Cadet");
  });

  it("opens next year's game on December 1st", async () => {
    now = new Date("2026-11-30T12:00:00Z");
    const games = async () => ((await call(1, "GET", "/games")) as unknown as { json: { years: number[] } }).json.years;
    expect(await games()).toEqual([2026]);
    expect((await call(1, "GET", "/games/2027")).json.error).toBe("year_unavailable");

    now = new Date("2026-12-01T12:00:00Z");
    expect(await games()).toEqual([2027, 2026]);
    expect((await call(1, "GET", "/games/2028")).json.error).toBe("year_unavailable");
    expect((await call(1, "GET", "/games/2020")).json.error).toBe("year_unavailable");
    const { json } = await call(1, "GET", "/games/2027");
    expect(json.game).toMatchObject({ phase: "before", open: true });
    expect((await addPerson(1, "Cadet", "1950-06-01")).status).toBe(201);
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

  it("announces with the candle button only deaths Wikidata confirms", async () => {
    now = new Date("2027-05-02T07:00:00Z");
    expect((await announce(1, "https://fr.wikipedia.org/wiki/Inconnu")).json.error).toBe("wiki_not_found");
    expect((await announce(1, "https://fr.wikipedia.org/wiki/Hors_liste")).json.error).toBe("death_not_confirmed");

    // Outside every list.
    wikidataDeaths.set("Q7", "2027-04-30");
    const { status, json } = await announce(1, "https://fr.wikipedia.org/wiki/Hors_liste");
    expect(status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toBe(
      [
        "💀 Décès de <b>Hors Liste</b> le 30 avril 2027, à 86 ans au 15 janvier.",
        "<i>Intro de Hors_liste.</i>",
        "",
        "Personne ne l'avait celui-ci.",
        "",
        "Signalé par Joueur 1.",
      ].join("\n"),
    );
    expect(sent[0]!.image).toBe("https://fr.wikipedia.org/wiki/Hors_liste.jpg");
    expect(json.me.unseenDeaths).toMatchObject([
      { name: "Hors Liste", wikiImage: "https://fr.wikipedia.org/wiki/Hors_liste.jpg", announcedBy: "Joueur 1" },
    ]);
    expect((await announce(2, "https://fr.wikipedia.org/wiki/Hors_liste")).json.error).toBe("already_announced");

    // Too old to be news.
    wikidataDeaths.set("Q9", "2026-12-01");
    expect((await announce(1, "https://fr.wikipedia.org/wiki/Deja_morte")).json.error).toBe("invalid_date");
  });

  it("finds people for the candle button by name or link, and shows them before announcing", async () => {
    now = new Date("2027-05-02T07:00:00Z");
    const search = async (q: string) => ((await call(1, "GET", `/search?q=${encodeURIComponent(q)}`)).json as unknown as { results: { url: string }[] }).results;
    expect((await search("hors")).map((r) => r.url)).toEqual(["https://fr.wikipedia.org/wiki/Hors_liste"]);
    expect(await search("https://fr.wikipedia.org/wiki/Doyenne")).toMatchObject([{ url: "https://fr.wikipedia.org/wiki/Doyenne" }]);

    const preview = async (url: string) => (await call(1, "GET", `/preview?url=${encodeURIComponent(url)}`)).json;
    expect(await preview("https://fr.wikipedia.org/wiki/Hors_liste")).toEqual({
      url: "https://fr.wikipedia.org/wiki/Hors_liste",
      name: "Hors Liste",
      birthDate: "1940-02-01",
      deathDate: null,
      intro: "Intro de Hors_liste.",
      image: "https://fr.wikipedia.org/wiki/Hors_liste.jpg",
    });

    // No picture in the article: the announcer gives one (they may also replace the article's).
    wikidataDeaths.set("Q11", "2027-05-01");
    expect((await preview("https://fr.wikipedia.org/wiki/Sans_photo")) as unknown).toMatchObject({ deathDate: "2027-05-01", image: null });
    const post = (imageUrl: string) =>
      call(1, "POST", "/games/2027/deaths", { wikiUrl: "https://fr.wikipedia.org/wiki/Sans_photo", imageUrl });
    expect((await post("javascript:alert(1)")).json.error).toBe("bad_request");
    const { json } = await post("https://example.org/photo.jpg");
    expect(json.me.unseenDeaths[0]).toMatchObject({ name: "Sans Photo", wikiImage: "https://example.org/photo.jpg" });
  });

  it("records a death announced with the candle button like the periodic check", async () => {
    await personWithBets(2027, "Doyenne", { 2: 3 });
    now = new Date("2027-05-02T07:00:00Z");
    wikidataDeaths.set("Q1", "2027-05-01");
    const { json } = await announce(1, "https://fr.wikipedia.org/wiki/Doyenne");
    expect(json.people[0]!.deathDate).toBe("2027-05-01");
    expect(sent[0]!.text).toContain("• Joueur 2 : +");
    expect(sent[0]!.text).toContain("Signalé par Joueur 1.");
    expect(await checkDeaths(env, deps)).toBe(0); // already announced
    expect((await announce(1, "https://fr.wikipedia.org/wiki/Doyenne")).json.error).toBe("already_announced");
  });

  it("opens next year's bets on December 1st, and counts down from January 1st to 15th", async () => {
    now = new Date("2026-03-01T12:00:00Z");
    await call(1, "GET", "/games/2026"); // a group that plays

    now = new Date("2026-11-29T23:00:00Z"); // November 30th, midnight in Paris
    expect(await sendCountdown(env, deps)).toBe(0);
    now = new Date("2026-11-30T23:00:05Z"); // December 1st
    expect(await sendCountdown(env, deps)).toBe(1);
    expect(sent[0]!.text).toBe("Les paris sont ouverts ! 💀\nÀ votre avis, qui partira en 2027 ?");
    expect(sent[0]!.button).toEqual({ text: "Ouvrir le Nécroloto", url: `https://t.me/test_bot/app?startapp=${CHAT_ID}` });

    now = new Date("2026-12-30T23:00:00Z"); // December 31st
    expect(await sendCountdown(env, deps)).toBe(0);

    now = new Date("2026-12-31T23:00:05Z"); // January 1st
    expect(await sendCountdown(env, deps)).toBe(1);
    expect(sent[1]!.text).toContain("🎉 Bienvenue dans le Nécroloto 2027 !");
    expect(sent[1]!.text).toContain("Il vous reste 15 jours pour dépenser vos 💀 ou les redistribuer !");

    await setAnnounceThread(env.DB, CHAT_ID, 42);
    now = new Date("2027-01-01T23:00:05Z"); // January 2nd
    await sendCountdown(env, deps);
    expect(sent[2]!.text).toBe(
      "Ne soyez pas en Petretard sur votre Nécroloto ! Il vous reste 14 jours pour dépenser vos 💀 ou les redistribuer !",
    );
    expect(sent[2]!.threadId).toBe(42);

    now = new Date("2027-01-14T23:00:05Z"); // January 15th
    await sendCountdown(env, deps);
    expect(sent[3]!.text).toContain("Il vous reste 1 jour pour");

    now = new Date("2027-01-15T23:00:05Z"); // January 16th: bets are frozen
    expect(await sendCountdown(env, deps)).toBe(0);
  });

  it("wishes a happy new year at the end of December 31st, then reviews the year with each player", async () => {
    // 2026: player 1 wins on Doyenne, player 2 on Cadet; player 3 bets on nobody who dies.
    now = new Date("2026-01-05T12:00:00Z");
    const doyenne = await personWithBets(2026, "Doyenne", { 1: 3 });
    await addPerson(1, "Cadet", "1950-06-01", undefined, 2026);
    await addPerson(1, "Vivant", "1960-06-01", undefined, 2026);
    const cadet = (await call(1, "GET", "/games/2026")).json.people.find((p) => p.name === "Cadet")!.id;
    await env.DB.prepare("UPDATE people SET wikidata_id = 'Q5', wiki_url = 'https://fr.wikipedia.org/wiki/Cadet' WHERE id = ?1").bind(cadet).run();
    await call(2, "PUT", `/games/2026/bets/${cadet}`, { stake: 2 });
    const vivant = (await call(1, "GET", "/games/2026")).json.people.find((p) => p.name === "Vivant")!.id;
    await call(3, "PUT", `/games/2026/bets/${vivant}`, { stake: 4 });
    now = new Date("2026-06-10T12:00:00Z");
    wikidataDeaths.set("Q1", "2026-06-02");
    wikidataDeaths.set("Q5", "2026-03-01");
    await checkDeaths(env, deps);
    sent = [];

    // December 31st, before 23:59: no review yet.
    now = new Date("2026-12-31T22:00:00Z");
    expect((await call(1, "GET", "/games/2026")).json.me.unseenRetro).toBeNull();
    expect((await call(1, "GET", "/games/2026/retro")).json.error).toBe("year_unavailable");

    // 23:59:59 in Paris.
    now = new Date("2026-12-31T22:59:59Z");
    expect(await sendNewYear(env, deps)).toBe(1);
    expect(sent[0]!.text).toBe("Bonne année !\n<i>Profitez-en, car certains n'ont pas cette chance...</i>");
    expect(sent[0]!.button).toEqual({ text: "Voir le bilan 2026", url: `https://t.me/test_bot/app?startapp=${CHAT_ID}` });
    expect((await call(1, "GET", "/games/2026")).json.me.unseenRetro).toBe(2026);

    now = new Date("2027-01-02T10:00:00Z");
    const retro = (await call(1, "GET", "/games/2026/retro")).json as unknown as RetroView;
    expect(retro.found.map((n) => n.name)).toEqual(["Doyenne"]);
    expect(retro.found[0]).toMatchObject({ wikiIntro: "Intro de Doyenne.", winners: [{ playerId: 1 }] });
    expect(retro.missed.map((n) => n.name)).toEqual(["Cadet"]);
    expect(retro.myRank?.of).toBe(3);

    // Seen once; players of 2026 only.
    await call(1, "POST", "/games/2026/retro/seen");
    expect((await call(1, "GET", "/games/2027")).json.me.unseenRetro).toBeNull();
    expect((await call(2, "GET", "/games/2027")).json.me.unseenRetro).toBe(2026);
    members.add(4); // a member who did not play 2026
    expect((await call(4, "GET", "/games/2027")).json.me.unseenRetro).toBeNull();
    // Player 3 found nothing: both deaths were missed.
    expect((await call(3, "GET", "/games/2027")).json.me.unseenRetro).toBe(2026);
    const nothing = (await call(3, "GET", "/games/2026/retro")).json as unknown as RetroView;
    expect(nothing).toMatchObject({ found: [], myGains: 0, myRank: { rank: 3, of: 3 } });
    expect(nothing.missed.map((n) => n.name)).toEqual(["Cadet", "Doyenne"]);
    expect(nothing.late).toEqual([]);

    // Vivant dies in 2027: too late for player 3, whose 2026 review now shows him.
    now = new Date("2027-03-10T10:00:00Z");
    await env.DB.prepare("UPDATE people SET wikidata_id = 'Q6', wiki_url = 'https://fr.wikipedia.org/wiki/Vivant' WHERE id = ?1").bind(vivant).run();
    wikidataDeaths.set("Q6", "2027-03-01");
    await checkDeaths(env, deps);
    const late = (await call(3, "GET", "/games/2026/retro")).json as unknown as RetroView;
    expect(late.late).toMatchObject([{ name: "Vivant", deathDate: "2027-03-01", late: [{ playerId: 3, years: [2026] }] }]);
    expect(((await call(1, "GET", "/games/2026/retro")).json as unknown as RetroView).late).toEqual([]);

    // Not on another day.
    now = new Date("2026-12-30T22:59:59Z");
    expect(await sendNewYear(env, deps)).toBe(0);
  });

  it("rejects webhook calls without the secret token", async () => {
    const res = await app.request("/telegram/webhook", { method: "POST", body: "{}" }, env);
    expect(res.status).toBe(401);
  });
});
