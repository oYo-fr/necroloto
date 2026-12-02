import type { ApiErrorCode, GameResponse, GamesResponse, WikiPerson } from "../../src/shared/api";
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
  lookup: (url: string) => request<WikiPerson>("GET", `/lookup?url=${encodeURIComponent(url)}`),
};

/** Calls about one game, the year shown in the Mini App. */
export function gameApi(year: number) {
  const base = `/games/${year}`;
  return {
    load: () => request<GameResponse>("GET", base),
    addPerson: (form: PersonForm) => request<GameResponse>("POST", `${base}/people`, form),
    editPerson: (id: number, form: PersonForm) => request<GameResponse>("PATCH", `${base}/people/${id}`, form),
    recordDeath: (id: number, deathDate: string) =>
      request<GameResponse>("POST", `${base}/people/${id}/death`, { deathDate }),
    setBet: (personId: number, stake: number) => request<GameResponse>("PUT", `${base}/bets/${personId}`, { stake }),
    claim: (playerId: number) => request<GameResponse>("POST", `${base}/players/${playerId}/claim`),
    markDeathsSeen: (seen: { personIds?: number[]; externalIds?: number[] }) =>
      request<{ ok: true }>("POST", `${base}/deaths/seen`, seen),
    announceDeath: (wikiUrl: string, deathDate?: string) =>
      request<GameResponse>("POST", `${base}/external-deaths`, { wikiUrl, deathDate }),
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
  duplicate_person: "Cette People est déjà dans la liste.",
  not_in_launch_phase: "Les People et les paris ne se modifient que jusqu'au 15 janvier.",
  person_died: "Cette People est décédée : elle et ses paris ne sont plus modifiables.",
  person_died_before_game: "Cette People est décédée avant le début de la partie.",
  invalid_stake: "Mise invalide.",
  over_budget: "Budget dépassé.",
  unknown_person: "People inconnue.",
  invalid_date: "Date invalide.",
  death_outside_game: "Seuls les décès survenus pendant l'année de la partie comptent.",
  year_unavailable: "Cette année n'est pas disponible.",
  already_player: "Vous avez déjà vos propres paris dans cette partie.",
  not_claimable: "Ce joueur est déjà associé à un membre du groupe.",
  wiki_not_found: "Page Wikipédia introuvable (ou sans fiche Wikidata).",
  person_in_list: "Cette People est dans la liste : son décès sera annoncé automatiquement, ou via « Signaler le décès » sur sa fiche.",
  already_announced: "Ce décès a déjà été annoncé.",
  death_date_needed: "Wikipédia ne connaît pas encore la date du décès : indiquez-la.",
};

export function errorMessage(err: unknown): string {
  return err instanceof ApiError ? messages[err.code] : messages.network;
}
