import { todayIn } from "../engine/index.js";
import * as db from "./db.js";
import { recordDeath } from "./deaths.js";
import type { Deps } from "./deps.js";
import type { Env } from "./env.js";

/**
 * Periodic check (every 15 minutes): finds on Wikidata the deaths of people still alive in
 * any game of any group, past, current or next year's, then records and announces each
 * death once per group (see recordDeath); without any bet on them, the death is recorded
 * silently. Returns the deaths announced.
 */
export async function checkDeaths(env: Env, deps: Deps): Promise<number> {
  const announced = await findDeaths(env, deps);
  // Shown in the Mini App, under the list of People.
  await db.setRun(env.DB, "deaths-checked", deps.now().getTime());
  return announced;
}

async function findDeaths(env: Env, deps: Deps): Promise<number> {
  const today = todayIn(env.TIME_ZONE, deps.now());
  await resolveWikidataIds(env, deps);
  await fillImages(env, deps);
  const alive = await db.listAliveWatched(env.DB);
  if (alive.length === 0) return 0;
  const deaths = await deps.fetchDeathDates([...new Set(alive.map((p) => p.wikidata_id!))]);

  // One death per group and person, whatever the games the person is in.
  const found = new Map<string, { chatId: number; date: string; rows: db.PersonRow[] }>();
  for (const row of alive) {
    const date = deaths.get(row.wikidata_id!);
    if (!date || date > today || date < row.birth_date) continue;
    const key = `${row.chat_id}:${row.wikidata_id}`;
    const death = found.get(key) ?? { chatId: row.chat_id, date, rows: [] };
    death.rows.push(row);
    found.set(key, death);
  }
  if (found.size === 0) return 0;

  // Wikipedia intros and pictures for all the deaths at once.
  const urls = [...new Set([...found.values()].flatMap((d) => d.rows.map((r) => r.wiki_url).filter((u) => u !== null)))];
  const summaries = await deps.fetchSummaries(urls).catch((err) => {
    console.error("Could not fetch Wikipedia summaries", err);
    return new Map();
  });

  let announced = 0;
  for (const { chatId, date, rows } of found.values()) {
    const qid = rows[0]!.wikidata_id!;
    if (await db.findDeathNews(env.DB, chatId, qid)) continue;
    // The most recent game has the most up-to-date name and link.
    const latest = rows.reduce((a, b) => (b.game_id > a.game_id ? b : a));
    const url = rows.find((r) => r.wiki_url)?.wiki_url ?? null;
    const facts = {
      wikidataId: qid,
      name: latest.name,
      birthDate: latest.birth_date,
      deathDate: date,
      wikiUrl: url,
      summary: url ? (summaries.get(url) ?? null) : null,
    };
    if (await recordDeath(env, deps, chatId, facts, rows, today, null)) announced++;
  }
  return announced;
}

/** Finds the Wikidata id of people who only have a Wikipedia link, so they are watched too. */
async function resolveWikidataIds(env: Env, deps: Deps) {
  const missing = await db.listMissingWikidata(env.DB);
  if (missing.length === 0) return;
  try {
    const found = await deps.lookupWikipediaMany([...new Set(missing.map((p) => p.wiki_url!))]);
    for (const person of missing) {
      const qid = found.get(person.wiki_url!)?.wikidataId;
      if (qid) await db.setWikidataId(env.DB, person.id, qid);
    }
  } catch (err) {
    console.error("Could not resolve Wikidata ids", err);
  }
}

/** Most pictures looked up per run: 5 Wikipedia requests. */
const IMAGES_PER_RUN = 100;

/** Looks up the Wikipedia picture of people added without it (imported, or Wikipedia was down). */
async function fillImages(env: Env, deps: Deps) {
  const missing = await db.listMissingImages(env.DB, IMAGES_PER_RUN);
  if (missing.length === 0) return;
  try {
    const found = await deps.fetchSummaries([...new Set(missing.map((p) => p.wiki_url!))]);
    for (const person of missing) {
      await db.setWikiImage(env.DB, person.id, found.get(person.wiki_url!)?.image ?? "");
    }
  } catch (err) {
    console.error("Could not look up Wikipedia pictures", err);
  }
}
