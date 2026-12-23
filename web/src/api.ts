import type {
  ApiErrorCode,
  DeathNews,
  DeathPreview,
  GameResponse,
  GamesResponse,
  RetroView,
  WikiCandidate,
  WikiPerson,
} from "../../src/shared/api";
import { tg } from "./telegram";

export class ApiError extends Error {
  constructor(readonly code: ApiErrorCode | "network") {
    super(code);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { Authorization: `tma ${tg?.initData ?? ""}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("network");
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error ?? "network");
  return json as T;
}

export interface PersonForm {
  name: string;
  birthDate: string;
  wikiUrl: string;
}

export const api = {
  games: () => request<GamesResponse>("GET", "/games"),
  /** Runs the death check now (at most once a minute for everybody). */
  check: () => request<{ ran: boolean; deaths: number }>("POST", "/check"),
  lookup: (url: string) => request<WikiPerson>("GET", `/lookup?url=${encodeURIComponent(url)}`),
  /** Wikipedia articles for a name, or the article of a link. */
  search: (q: string) => request<{ results: WikiCandidate[] }>("GET", `/search?q=${encodeURIComponent(q)}`),
  preview: (url: string) => request<DeathPreview>("GET", `/preview?url=${encodeURIComponent(url)}`),
  deathNews: (id: number) => request<DeathNews>("GET", `/deaths/${id}`),
};

/** The announcement whose button opened the Mini App (`startapp=<chat_id>_<id>`), if any. */
export function linkedNewsId(): number | null {
  const start = new URLSearchParams(tg?.initData ?? "").get("start_param") ?? "";
  const match = /_(\d+)$/.exec(start);
  return match ? Number(match[1]) : null;
}

/** Calls about one game, the year shown in the Mini App. */
export function gameApi(year: number) {
  const base = `/games/${year}`;
  return {
    load: () => request<GameResponse>("GET", base),
    addPerson: (form: PersonForm) => request<GameResponse>("POST", `${base}/people`, form),
    editPerson: (id: number, form: PersonForm) => request<GameResponse>("PATCH", `${base}/people/${id}`, form),
    setBet: (personId: number, stake: number) => request<GameResponse>("PUT", `${base}/bets/${personId}`, { stake }),
    claim: (playerId: number) => request<GameResponse>("POST", `${base}/players/${playerId}/claim`),
    retro: () => request<RetroView>("GET", `${base}/retro`),
    markRetroSeen: () => request<{ ok: true }>("POST", `${base}/retro/seen`),
    /** The window of a People who died during the game (from the ranking chart). */
    personDeath: (personId: number) => request<DeathNews>("GET", `${base}/people/${personId}/death`),
    markDeathsSeen: (newsIds: number[]) => request<{ ok: true }>("POST", `${base}/deaths/seen`, { newsIds }),
    announceDeath: (wikiUrl: string, imageUrl?: string) =>
      request<GameResponse>("POST", `${base}/deaths`, { wikiUrl, imageUrl }),
  };
}

export type GameApi = ReturnType<typeof gameApi>;

const messages: Record<ApiErrorCode | "network", string> = {
  network: "Impossible de joindre le serveur. Réessayez.",
  unauthorized: "Session Telegram invalide ou expirée : fermez puis rouvrez la Mini App.",
  no_game: "Ouvrez le Nécroloto avec le bouton du bot dans votre groupe (commande /necroloto).",
  not_a_member: "Vous n'êtes pas membre de ce groupe.",
  bad_request: "Informations incomplètes ou invalides.",
  not_found: "Introuvable.",
  duplicate_person: "Ce People est déjà dans la liste.",
  not_in_launch_phase: "Les People et les paris ne se modifient que jusqu'au 15 janvier.",
  person_died: "Ce People est décédé : lui et ses paris ne sont plus modifiables, et il ne peut pas être ajouté.",
  person_died_before_game: "Ce People est décédé avant le début de la partie.",
  invalid_stake: "Mise invalide.",
  over_budget: "Budget dépassé.",
  unknown_person: "People inconnu.",
  invalid_date: "Date de décès invalide, ou décès trop ancien pour être annoncé.",
  year_unavailable: "Cette année n'est pas disponible.",
  already_player: "Vous avez déjà vos propres paris dans cette partie.",
  not_claimable: "Ce joueur est déjà associé à un membre du groupe.",
  wiki_not_found: "Page Wikipédia introuvable (ou sans fiche Wikidata).",
  already_announced: "Ce décès a déjà été annoncé.",
  death_not_confirmed: "Wikidata ne confirme pas encore ce décès : réessayez un peu plus tard.",
};

export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? messages[err.code] : messages.network;
}

/** Players' Telegram photos already fetched (object URLs), or null when they have none. */
const photos = new Map<number, Promise<string | null>>();

/** A player's Telegram profile photo, as a URL for <img>; null if the bot cannot see one. */
export function playerPhoto(playerId: number): Promise<string | null> {
  if (playerId < 0) return Promise.resolve(null);
  let photo = photos.get(playerId);
  if (!photo) {
    photo = fetch(`/api/players/${playerId}/photo`, { headers: { Authorization: `tma ${tg?.initData ?? ""}` } })
      .then(async (res) => (res.ok ? URL.createObjectURL(await res.blob()) : null))
      .catch(() => null);
    photos.set(playerId, photo);
  }
  return photo;
}
