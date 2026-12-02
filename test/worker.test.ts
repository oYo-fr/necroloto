import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { verifyInitData } from "../src/worker/auth.js";
import { checkDeaths } from "../src/worker/cron.js";
import type { Deps } from "../src/worker/deps.js";
import type { Env } from "../src/worker/env.js";
import { createApp } from "../src/worker/index.js";
import type { GameState } from "../src/worker/state.js";
import { claimDate, parseWikipediaUrl } from "../src/worker/wikidata.js";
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

describe("wikidata parsing", () => {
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

describe("worker", () => {
  let env: Env;
  let now: Date;
  let members: Set<number>;
  let wikidataDeaths: Map<string, string>;
  let sent: { chatId: number; text: string }[];
  const deps: Deps = {
    now: () => now,
    isChatMember: async (_token, chatId, userId) => chatId === CHAT_ID && members.has(userId),
    lookupWikipedia: async (url) =>
      url.endsWith("/Doyenne")
        ? { wikidataId: "Q1", name: "Doyenne", birthDate: "1930-03-01", deathDate: null }
        : url.endsWith("/Deja_morte")
          ? { wikidataId: "Q9", name: "Déjà morte", birthDate: "1930-03-01", deathDate: "2026-12-01" }
          : null,
    fetchDeathDates: async (ids) => new Map([...wikidataDeaths].filter(([id]) => ids.includes(id))),
    sendMessage: async (_token, chatId, text) => void sent.push({ chatId, text }),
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
    return { status: res.status, json: (await res.json()) as GameState & { error?: string } };
  }

  async function addPerson(userId: number, name: string, birthDate: string, wikiUrl?: string) {
    return call(userId, "POST", "/people", { name, birthDate, wikiUrl });
  }

  it("refuses requests without valid initData or from outside the group", async () => {
    expect((await app.request("/api/game", {}, env)).status).toBe(401);
    expect((await call(3, "GET", "/game")).status).toBe(403);
  });

  it("creates the game of the year on first visit", async () => {
    const { status, json } = await call(1, "GET", "/game");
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

    const { json: state } = await call(1, "GET", "/game");
    const doyenne = state.people.find((p) => p.name === "Doyenne")!;
    const cadet = state.people.find((p) => p.name === "Cadet")!;
    expect(doyenne).toMatchObject({ age: 96, necroScore: 1 });
    expect(cadet).toMatchObject({ age: 76, necroScore: 21 });

    // Bets: one per player and person, within the budget.
    expect((await call(1, "PUT", `/bets/${cadet.id}`, { stake: 15 })).status).toBe(200);
    expect((await call(1, "PUT", `/bets/${doyenne.id}`, { stake: 6 })).json.error).toBe("over_budget");
    expect((await call(1, "PUT", `/bets/${doyenne.id}`, { stake: 5 })).status).toBe(200);
    expect((await call(2, "PUT", `/bets/${cadet.id}`, { stake: 3 })).status).toBe(200);
    expect((await call(2, "PUT", `/bets/${cadet.id}`, { stake: 4 })).status).toBe(200);
    expect((await call(2, "PUT", "/bets/999", { stake: 1 })).json.error).toBe("unknown_person");

    // Removing a bet with a stake of 0.
    expect((await call(1, "PUT", `/bets/${doyenne.id}`, { stake: 0 })).status).toBe(200);
    const { json: afterBets } = await call(2, "GET", "/game");
    expect(afterBets.bets).toHaveLength(2);
    expect(afterBets.people.find((p) => p.id === cadet.id)).toMatchObject({ betCount: 2, odds: 1 });
    expect(afterBets.ranking.map((p) => p.name).sort()).toEqual(["Joueur 1", "Joueur 2"]);

    // Bets and people are frozen after January 15th, Paris time.
    now = new Date("2027-01-15T23:30:00Z");
    expect((await call(1, "PUT", `/bets/${cadet.id}`, { stake: 1 })).json.error).toBe("not_in_launch_phase");
    expect((await call(1, "PATCH", `/people/${cadet.id}`, { name: "C", birthDate: "1950-06-01" })).json.error).toBe(
      "not_in_launch_phase",
    );

    // A death recorded by hand pays out.
    now = new Date("2027-03-10T12:00:00Z");
    expect((await call(1, "POST", `/people/${cadet.id}/death`, { deathDate: "2027-03-11" })).json.error).toBe(
      "invalid_date",
    );
    const { status, json: end } = await call(1, "POST", `/people/${cadet.id}/death`, { deathDate: "2027-03-09" });
    expect(status).toBe(200);
    const gains = Object.fromEntries(end.ranking.map((p) => [p.name, p.gains]));
    // Stake × NecroScore 21 × odds 2 players / 2 bets.
    expect(gains).toEqual({ "Joueur 1": 15 * 21, "Joueur 2": 4 * 21 });
    expect(end.ranking[0]!.name).toBe("Joueur 1");
  });

  it("records deaths found on Wikidata once, and announces them in the group", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    await addPerson(1, "Cadet", "1950-06-01");
    const { json } = await call(1, "GET", "/game");
    const doyenne = json.people.find((p) => p.name === "Doyenne")!;
    await call(1, "PUT", `/bets/${doyenne.id}`, { stake: 2 });

    now = new Date("2027-05-02T07:00:00Z");
    expect(await checkDeaths(env, deps)).toBe(0);

    wikidataDeaths.set("Q1", "2027-05-01");
    expect(await checkDeaths(env, deps)).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.chatId).toBe(CHAT_ID);
    expect(sent[0]!.text).toContain("Doyenne");
    expect(sent[0]!.text).toContain("Joueur 1 : +2 pts");

    expect(await checkDeaths(env, deps)).toBe(0);
    const { json: after } = await call(1, "GET", "/game");
    expect(after.people.find((p) => p.name === "Doyenne")!.deathDate).toBe("2027-05-01");
  });

  it("ignores Wikidata deaths outside the game year", async () => {
    await addPerson(1, "Doyenne", "1930-03-01", "https://fr.wikipedia.org/wiki/Doyenne");
    now = new Date("2028-01-03T07:00:00Z");
    wikidataDeaths.set("Q1", "2028-01-02");
    expect(await checkDeaths(env, deps)).toBe(0);
    expect(sent).toEqual([]);
  });

  it("rejects webhook calls without the secret token", async () => {
    const res = await app.request("/telegram/webhook", { method: "POST", body: "{}" }, env);
    expect(res.status).toBe(401);
  });
});
