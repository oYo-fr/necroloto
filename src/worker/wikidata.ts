import type { IsoDate } from "../engine/index.js";

/** Generic client name: Wikimedia asks for a User-Agent, without personal details here. */
const USER_AGENT = "necroloto-worker/0.1";

export type Fetch = typeof fetch;

export interface WikiPerson {
  wikidataId: string;
  name: string | null;
  birthDate: IsoDate | null;
  deathDate: IsoDate | null;
}

/** `https://fr.wikipedia.org/wiki/Jane_Doe` → `{ lang: "fr", title: "Jane Doe" }`. */
export function parseWikipediaUrl(url: string): { lang: string; title: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = /^([a-z-]+)\.(?:m\.)?wikipedia\.org$/.exec(u.hostname);
  const path = /^\/wiki\/(.+)$/.exec(u.pathname);
  if (u.protocol !== "https:" || !host || !path) return null;
  let title: string;
  try {
    title = decodeURIComponent(path[1]!).replace(/_/g, " ");
  } catch {
    return null;
  }
  return { lang: host[1]!, title };
}

interface Claim {
  mainsnak?: { datavalue?: { value?: { time?: string; precision?: number } } };
  rank?: string;
}

/** First day-precise date of a Wikidata time property (P569 birth, P570 death). */
export function claimDate(claims: Record<string, Claim[]> | undefined, property: string): IsoDate | null {
  const list = (claims?.[property] ?? []).filter((c) => c.rank !== "deprecated");
  list.sort((a, b) => (b.rank === "preferred" ? 1 : 0) - (a.rank === "preferred" ? 1 : 0));
  for (const claim of list) {
    const value = claim.mainsnak?.datavalue?.value;
    // Precision 11 means the day is known.
    if (!value?.time || (value.precision ?? 0) < 11) continue;
    const m = /^\+(\d{4})-(\d{2})-(\d{2})T/.exec(value.time);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  }
  return null;
}

async function getJson(fetchFn: Fetch, url: string): Promise<any> {
  const res = await fetchFn(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

interface Entity {
  missing?: string;
  labels?: Record<string, { value: string }>;
  claims?: Record<string, Claim[]>;
}

async function getEntities(fetchFn: Fetch, ids: string[], props: string): Promise<Record<string, Entity>> {
  const url =
    "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json" +
    `&props=${props}&languages=fr|en&ids=${ids.join("|")}`;
  const data = await getJson(fetchFn, url);
  return data.entities ?? {};
}

/** Name, birth and death dates of the person a Wikipedia article is about. */
export async function lookupWikipedia(url: string, fetchFn: Fetch = fetch): Promise<WikiPerson | null> {
  const page = parseWikipediaUrl(url);
  if (!page) return null;
  const query =
    `https://${page.lang}.wikipedia.org/w/api.php?action=query&format=json&redirects=1` +
    `&prop=pageprops&ppprop=wikibase_item&titles=${encodeURIComponent(page.title)}`;
  const data = await getJson(fetchFn, query);
  const pages = Object.values<any>(data.query?.pages ?? {});
  const qid: unknown = pages[0]?.pageprops?.wikibase_item;
  if (typeof qid !== "string") return null;

  const entity = (await getEntities(fetchFn, [qid], "labels|claims"))[qid];
  if (!entity || entity.missing !== undefined) return null;
  return {
    wikidataId: qid,
    name: entity.labels?.[page.lang]?.value ?? entity.labels?.fr?.value ?? entity.labels?.en?.value ?? null,
    birthDate: claimDate(entity.claims, "P569"),
    deathDate: claimDate(entity.claims, "P570"),
  };
}

/** Death dates found on Wikidata for the given ids; ids without a known death are left out. */
export async function fetchDeathDates(ids: string[], fetchFn: Fetch = fetch): Promise<Map<string, IsoDate>> {
  const deaths = new Map<string, IsoDate>();
  // wbgetentities accepts at most 50 ids per call.
  for (let i = 0; i < ids.length; i += 50) {
    const entities = await getEntities(fetchFn, ids.slice(i, i + 50), "claims");
    for (const [id, entity] of Object.entries(entities)) {
      const date = claimDate(entity.claims, "P570");
      if (date) deaths.set(id, date);
    }
  }
  return deaths;
}
