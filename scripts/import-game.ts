/**
 * Turns a game exported from a spreadsheet into SQL for D1. Players get negative ids
 * until group members claim them in the Mini App ("C'est moi").
 *
 *   npx tsx scripts/import-game.ts data/private/import-2026.json <chat id> > data/private/import-2026.sql
 *   npx wrangler d1 execute necroloto --remote --file data/private/import-2026.sql
 *
 * Input (keep it in data/private/: it holds real names):
 *   { year, budget, players: [name], people: [{ name, birthDate, deathDate, wikiUrl }],
 *     bets: [{ player, person, stake }] }
 *
 * Each person's Wikidata id is looked up from their Wikipedia link and differences with
 * Wikidata are reported on stderr. If Wikidata cannot be reached, the import goes on
 * without ids: the daily check finds them from the Wikipedia links.
 */
import { readFileSync } from "node:fs";
import { lookupWikipediaMany } from "../src/worker/wikidata.js";

interface Input {
  year: number;
  budget: number;
  players: string[];
  people: { name: string; birthDate: string; deathDate: string | null; wikiUrl: string | null }[];
  bets: { player: string; person: string; stake: number }[];
}

const [file, chatArg] = process.argv.slice(2);
if (!file || !chatArg || !/^-\d+$/.test(chatArg)) {
  console.error("Usage: npx tsx scripts/import-game.ts <data.json> <chat id (negative)>");
  process.exit(1);
}
const chatId = Number(chatArg);
const data: Input = JSON.parse(readFileSync(file, "utf8"));

const q = (v: string | number | null) =>
  v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v.replace(/'/g, "''")}'`;
const game = `(SELECT id FROM games WHERE chat_id = ${chatId} AND year = ${data.year})`;
const playerId = (name: string) => -(data.players.indexOf(name) + 1);

for (const b of data.bets) {
  if (!data.players.includes(b.player)) throw new Error(`Unknown player ${b.player}`);
  if (!data.people.some((p) => p.name === b.person)) throw new Error(`Unknown person ${b.person}`);
  if (!Number.isInteger(b.stake) || b.stake <= 0) throw new Error(`Bad stake ${b.stake} (${b.player}, ${b.person})`);
}

const sql: string[] = [
  `-- Import of the ${data.year} game: ${data.players.length} players, ${data.people.length} people, ${data.bets.length} bets.`,
  `INSERT INTO games (chat_id, year, budget) VALUES (${chatId}, ${data.year}, ${data.budget})`,
  `  ON CONFLICT (chat_id, year) DO UPDATE SET budget = ${data.budget};`,
];

const wikis = await lookupWikipediaMany(data.people.flatMap((p) => (p.wikiUrl ? [p.wikiUrl] : []))).catch(
  (err) => {
    console.error(`⚠ Wikidata unreachable, importing without ids (${String(err).slice(0, 80)}…)`);
    return null;
  },
);
for (const p of data.people) {
  const wiki = p.wikiUrl && wikis ? wikis.get(p.wikiUrl) : null;
  if (!wikis) {
    // Reported once above.
  } else if (!wiki) console.error(`⚠ ${p.name}: no Wikidata item found (${p.wikiUrl ?? "no link"})`);
  else {
    if (wiki.birthDate && wiki.birthDate !== p.birthDate) {
      console.error(`⚠ ${p.name}: born ${p.birthDate} in the spreadsheet, ${wiki.birthDate} on Wikidata`);
    }
    if (wiki.deathDate !== p.deathDate) {
      console.error(`⚠ ${p.name}: died ${p.deathDate ?? "—"} in the spreadsheet, ${wiki.deathDate ?? "—"} on Wikidata`);
    }
  }
  sql.push(
    `INSERT INTO people (game_id, name, birth_date, death_date, wiki_url, wikidata_id, added_by) VALUES ` +
      `(${game}, ${q(p.name)}, ${q(p.birthDate)}, ${q(p.deathDate)}, ${q(p.wikiUrl)}, ${q(wiki?.wikidataId ?? null)}, 0);`,
  );
}
for (const name of data.players) {
  sql.push(`INSERT INTO players (game_id, user_id, name) VALUES (${game}, ${playerId(name)}, ${q(name)});`);
}
for (const b of data.bets) {
  sql.push(
    `INSERT INTO bets (game_id, user_id, person_id, stake) VALUES (${game}, ${playerId(b.player)}, ` +
      `(SELECT id FROM people WHERE game_id = ${game} AND name = ${q(b.person)}), ${b.stake});`,
  );
}
console.log(sql.join("\n"));
