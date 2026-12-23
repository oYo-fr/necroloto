/**
 * Development only: serves /api from the real Worker code, on an in-memory database
 * seeded with fictional players and people, so the Mini App runs outside Telegram.
 *
 * Seeded with a 2026 game in progress, imported from a spreadsheet (players to claim),
 * and a 2027 game in preparation. The page's query string picks the viewpoint:
 * `?as=2` plays as another player, `?date=2027-01-08` moves the clock.
 */
import { createHmac } from "node:crypto";
import type { Plugin } from "vite";
import type { Deps } from "../../src/worker/deps.js";
import type { Env } from "../../src/worker/env.js";
import { createApp } from "../../src/worker/index.js";
import { fetchSummaries, lookupWikipedia, searchWikipedia } from "../../src/worker/wikidata.js";
import { createTestD1 } from "../../test/helpers/d1.js";

const TOKEN = "0:dev";
const CHAT_ID = -1;
const PLAYERS = ["Moi", "Camille", "Dominique", "Alex"];
const DEFAULT_DATE = "2026-12-10";

function initData(userId: number, nowMs: number): string {
  const fields: Record<string, string> = {
    auth_date: String(Math.floor(nowMs / 1000)),
    start_param: String(CHAT_ID),
    user: JSON.stringify({ id: userId, first_name: PLAYERS[userId - 1] ?? `Joueur ${userId}` }),
  };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(TOKEN).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

export function mockApi(): Plugin {
  let now = new Date(`${DEFAULT_DATE}T12:00:00Z`);
  const env: Env = {
    DB: createTestD1(),
    TELEGRAM_BOT_TOKEN: TOKEN,
    TELEGRAM_WEBHOOK_SECRET: "dev",
    BOT_USERNAME: "dev_bot",
    MINI_APP_NAME: "app",
    TIME_ZONE: "Europe/Paris",
  };
  const deps: Deps = {
    now: () => now,
    isChatMember: async () => true,
    lookupWikipedia: (url) => lookupWikipedia(url),
    lookupWikipediaMany: async (urls) => new Map(urls.map((u) => [u, null])),
    fetchDeathDates: async () => new Map(),
    fetchSummaries: (urls) => fetchSummaries(urls),
    searchWikipedia: (query) => searchWikipedia(query),
    sendMessage: async () => {},
    fetchProfilePhoto: async () => null,
  };
  const app = createApp(deps);

  const call = (userId: number, method: string, path: string, body?: unknown) =>
    app.fetch(
      new Request(`http://dev/api${path}`, {
        method,
        headers: { Authorization: `tma ${initData(userId, now.getTime())}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env,
    );

  async function seed() {
    const people: [string, string][] = [
      ["Augustine Centenaire", "1925-04-02"],
      ["Bernard Vieilleroche", "1931-11-20"],
      ["Colette Increvable", "1938-07-14"],
      ["Désiré Fragile", "1947-02-09"],
      ["Edmond Casse-Cou", "1960-09-30"],
      ["Fanny Imprudente", "1982-05-17"],
    ];
    // 2026: filled during launch by players 2 to 4, then handed over as an import
    // (negative ids) that "Moi" can claim.
    now = new Date("2026-01-08T12:00:00Z");
    for (const [name, birthDate] of people) await call(2, "POST", "/games/2026/people", { name, birthDate });
    const bets: [number, number, number][] = [
      [2, 1, 5], [2, 4, 10], [2, 6, 2],
      [3, 1, 8], [3, 2, 8], [3, 3, 4],
      [4, 4, 6], [4, 5, 6], [4, 1, 3],
    ];
    for (const [user, person, stake] of bets) await call(user, "PUT", `/games/2026/bets/${person}`, { stake });
    now = new Date("2026-06-01T12:00:00Z");
    const deaths: [number, string][] = [[4, "2026-03-12"], [2, "2026-05-05"], [1, "2026-09-20"]];
    for (const [id, date] of deaths) {
      await env.DB.prepare("UPDATE people SET death_date = ?1 WHERE id = ?2").bind(date, id).run();
    }
    for (const user of [2, 3, 4]) {
      await env.DB.batch([
        env.DB.prepare("UPDATE bets SET user_id = ?1 WHERE user_id = ?2").bind(-user, user),
        env.DB.prepare("UPDATE players SET user_id = ?1 WHERE user_id = ?2").bind(-user, user),
      ]);
    }

    // 2027: in preparation.
    now = new Date(`${DEFAULT_DATE}T12:00:00Z`);
    await call(3, "POST", "/games/2027/people", { name: "Augustine Centenaire", birthDate: "1925-04-02" });
    await call(3, "POST", "/games/2027/people", { name: "Gédéon Téméraire", birthDate: "1970-01-01" });
    await call(3, "PUT", "/games/2027/bets/8", { stake: 5 });
  }
  const seeded = seed();

  return {
    name: "necroloto-mock-api",
    configureServer(server) {
      server.middlewares.use("/api", async (req, res) => {
        await seeded;
        const page = new URL(req.headers.referer ?? "http://dev/");
        now = new Date(`${page.searchParams.get("date") ?? DEFAULT_DATE}T12:00:00Z`);
        const userId = Number(page.searchParams.get("as") ?? 1);

        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const response = await app.fetch(
          new Request(`http://dev/api${req.url}`, {
            method: req.method,
            headers: { Authorization: `tma ${initData(userId, now.getTime())}`, "Content-Type": "application/json" },
            body: chunks.length ? Buffer.concat(chunks) : undefined,
          }),
          env,
        );
        res.statusCode = response.status;
        res.setHeader("Content-Type", response.headers.get("Content-Type") ?? "application/json");
        res.end(Buffer.from(await response.arrayBuffer()));
      });
    },
  };
}
