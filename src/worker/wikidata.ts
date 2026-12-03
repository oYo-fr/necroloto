import type { IsoDate } from "../engine/index.js";

/**
 * Wikimedia asks bots for a User-Agent with a way to contact them, and throttles anonymous
 * ones sooner. The project owner agreed to give the public repository as contact.
 */
const USER_AGENT = "Necroloto/0.1 (https://github.com/oYo-fr/necroloto; Telegram bot)";

export type Fetch = typeof fetch;

export type { WikiCandidate, WikiPerson } from "../shared/api.js";
import type { WikiCandidate, WikiPerson } from "../shared/api.js";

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
  return (await lookupWikipediaMany([url], fetchFn)).get(url) ?? null;
}

interface PagesQuery {
  query?: {
    normalized?: { from: string; to: string }[];
    redirects?: { from: string; to: string }[];
    pages?: Record<string, { title: string; pageprops?: { wikibase_item?: string } }>;
  };
}

/**
 * Same as lookupWikipedia for many links, in a few requests: Wikipedia and Wikidata
 * both take 50 titles or ids per call, and answer 429 to bursts of single requests.
 */
export async function lookupWikipediaMany(
  urls: string[],
  fetchFn: Fetch = fetch,
): Promise<Map<string, WikiPerson | null>> {
  const result = new Map<string, WikiPerson | null>(urls.map((u) => [u, null]));
  const pages = new Map(urls.map((u) => [u, parseWikipediaUrl(u)]));

  // 1. Wikipedia titles → Wikidata ids, per language.
  const qidOf = new Map<string, string>();
  const langs = new Set([...pages.values()].filter((p) => p !== null).map((p) => p!.lang));
  for (const lang of langs) {
    const titles = [...new Set([...pages.values()].filter((p) => p?.lang === lang).map((p) => p!.title))];
    for (let i = 0; i < titles.length; i += 50) {
      const chunk = titles.slice(i, i + 50);
      const data: PagesQuery = await getJson(
        fetchFn,
        `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&redirects=1` +
          `&prop=pageprops&ppprop=wikibase_item&titles=${chunk.map(encodeURIComponent).join("|")}`,
      );
      const follow = (list: { from: string; to: string }[] | undefined, title: string) =>
        list?.find((n) => n.from === title)?.to ?? title;
      const byTitle = new Map(Object.values(data.query?.pages ?? {}).map((p) => [p.title, p.pageprops?.wikibase_item]));
      for (const title of chunk) {
        const final = follow(data.query?.redirects, follow(data.query?.normalized, title));
        const qid = byTitle.get(final);
        if (qid) qidOf.set(`${lang}:${title}`, qid);
      }
    }
  }

  // 2. Wikidata ids → labels and dates.
  const ids = [...new Set(qidOf.values())];
  const entities: Record<string, Entity> = {};
  for (let i = 0; i < ids.length; i += 50) {
    Object.assign(entities, await getEntities(fetchFn, ids.slice(i, i + 50), "labels|claims"));
  }

  for (const [url, page] of pages) {
    const qid = page && qidOf.get(`${page.lang}:${page.title}`);
    const entity = qid ? entities[qid] : undefined;
    if (!qid || !entity || entity.missing !== undefined) continue;
    result.set(url, {
      wikidataId: qid,
      name: entity.labels?.[page.lang]?.value ?? entity.labels?.fr?.value ?? entity.labels?.en?.value ?? null,
      birthDate: claimDate(entity.claims, "P569"),
      deathDate: claimDate(entity.claims, "P570"),
    });
  }
  return result;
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

/** Longest intro kept: a paragraph, not the whole article. */
const INTRO_MAX = 600;

/** Width of the picture kept: big enough for full screen on a phone, small enough to load fast. */
const IMAGE_WIDTH = 800;

/** What a death announcement shows of a Wikipedia article. */
export interface WikiSummary {
  /** First paragraph, as plain text. */
  intro: string | null;
  /** The article's main picture, as a thumbnail. */
  image: string | null;
}

/**
 * First paragraph and main picture of each Wikipedia article; links whose article has
 * neither are left out. Wikipedia gives at most 20 extracts per call.
 */
export async function fetchSummaries(urls: string[], fetchFn: Fetch = fetch): Promise<Map<string, WikiSummary>> {
  const summaries = new Map<string, WikiSummary>();
  const pages = urls.map((url) => ({ url, page: parseWikipediaUrl(url) })).filter((p) => p.page !== null);
  const langs = new Set(pages.map((p) => p.page!.lang));
  for (const lang of langs) {
    const titles = [...new Set(pages.filter((p) => p.page!.lang === lang).map((p) => p.page!.title))];
    for (let i = 0; i < titles.length; i += 20) {
      const chunk = titles.slice(i, i + 20);
      const data: {
        query?: {
          normalized?: { from: string; to: string }[];
          redirects?: { from: string; to: string }[];
          pages?: Record<string, { title: string; extract?: string; thumbnail?: { source: string } }>;
        };
      } = await getJson(
        fetchFn,
        `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&redirects=1` +
          `&prop=extracts|pageimages&exintro=1&explaintext=1&exlimit=20` +
          `&piprop=thumbnail&pithumbsize=${IMAGE_WIDTH}&pilimit=20&titles=${chunk.map(encodeURIComponent).join("|")}`,
      );
      const follow = (list: { from: string; to: string }[] | undefined, title: string) =>
        list?.find((n) => n.from === title)?.to ?? title;
      const byTitle = new Map(Object.values(data.query?.pages ?? {}).map((p) => [p.title, p]));
      for (const { url, page } of pages.filter((p) => p.page!.lang === lang && chunk.includes(p.page!.title))) {
        const found = byTitle.get(follow(data.query?.redirects, follow(data.query?.normalized, page!.title)));
        const intro = firstParagraph(found?.extract ?? "");
        const image = found?.thumbnail?.source ?? null;
        if (intro || image) summaries.set(url, { intro, image });
      }
    }
  }
  return summaries;
}

/** First non-empty paragraph, cut at a sentence end if it is too long. */
export function firstParagraph(text: string): string | null {
  const paragraph = text
    .split("\n")
    .map((p) =>
      p
        // Plain-text extracts leave holes where pronunciations and notes were.
        .replace(/\(\s*[,;]?\s*\)/g, "")
        .replace(/\s+([,.;)])/g, "$1")
        .replace(/\s{2,}/g, " ")
        .trim(),
    )
    .find((p) => p.length > 0);
  if (!paragraph) return null;
  if (paragraph.length <= INTRO_MAX) return paragraph;
  const cut = paragraph.slice(0, INTRO_MAX);
  const end = cut.lastIndexOf(". ");
  return end > INTRO_MAX / 2 ? cut.slice(0, end + 1) : `${cut.trimEnd()}…`;
}


/** Most results a search returns. */
const SEARCH_LIMIT = 8;

/**
 * Searches French Wikipedia for articles about `query`, best match first, in one request.
 * Only articles with a Wikidata item are kept: a death can only be checked there.
 */
export async function searchWikipedia(query: string, fetchFn: Fetch = fetch): Promise<WikiCandidate[]> {
  const data: {
    query?: {
      pages?: {
        title: string;
        index?: number;
        description?: string;
        pageprops?: { wikibase_item?: string };
        thumbnail?: { source: string };
      }[];
    };
  } = await getJson(
    fetchFn,
    "https://fr.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1" +
      `&generator=search&gsrnamespace=0&gsrlimit=${SEARCH_LIMIT}&gsrsearch=${encodeURIComponent(query)}` +
      `&prop=pageprops|pageimages|description&ppprop=wikibase_item&piprop=thumbnail&pithumbsize=${IMAGE_WIDTH}`,
  );
  return (data.query?.pages ?? [])
    .filter((p) => p.pageprops?.wikibase_item)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => ({
      url: `https://fr.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, "_"))}`,
      title: p.title,
      description: p.description ?? null,
      image: p.thumbnail?.source ?? null,
    }));
}
