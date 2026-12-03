import type { IsoDate } from "../engine/index.js";
import { fetchProfilePhoto, isChatMember } from "./telegram.js";
import { fetchDeathDates, fetchSummaries, lookupWikipedia, lookupWikipediaMany, searchWikipedia, type WikiCandidate, type WikiPerson, type WikiSummary } from "./wikidata.js";

/** Button under a message that opens a link (the Mini App, in groups). */
export interface LinkButton {
  text: string;
  url: string;
}

/** Outside world the Worker talks to, replaced by fakes in tests. */
export interface Deps {
  now(): Date;
  isChatMember(botToken: string, chatId: number, userId: number): Promise<boolean>;
  /** A Telegram user's profile photo (JPEG), or null if the bot cannot see one. */
  fetchProfilePhoto(botToken: string, userId: number): Promise<ArrayBuffer | null>;
  lookupWikipedia(url: string): Promise<WikiPerson | null>;
  lookupWikipediaMany(urls: string[]): Promise<Map<string, WikiPerson | null>>;
  fetchDeathDates(wikidataIds: string[]): Promise<Map<string, IsoDate>>;
  /** French Wikipedia articles matching a name, best first. */
  searchWikipedia(query: string): Promise<WikiCandidate[]>;
  /** First paragraph and picture of Wikipedia articles, by link. */
  fetchSummaries(urls: string[]): Promise<Map<string, WikiSummary>>;
  /**
   * Sends to a forum topic when threadId is given, else to the General topic. With an image
   * link, Telegram shows that picture as a small preview beside the text.
   */
  sendMessage(botToken: string, chatId: number, text: string, threadId?: number, button?: LinkButton, image?: string): Promise<void>;
}

export const liveDeps: Deps = {
  now: () => new Date(),
  isChatMember,
  fetchProfilePhoto,
  lookupWikipedia: (url) => lookupWikipedia(url),
  lookupWikipediaMany: (urls) => lookupWikipediaMany(urls),
  fetchDeathDates: (ids) => fetchDeathDates(ids),
  fetchSummaries: (urls) => fetchSummaries(urls),
  searchWikipedia: (query) => searchWikipedia(query),
  async sendMessage(botToken, chatId, text, threadId, button, image) {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        message_thread_id: threadId,
        text,
        parse_mode: "HTML",
        // The message already quotes Wikipedia: no preview card, except the picture if given.
        link_preview_options: image
          ? { url: image, prefer_small_media: true, show_above_text: false }
          : { is_disabled: true },
        reply_markup: button && { inline_keyboard: [[button]] },
      }),
    });
    if (!res.ok) throw new Error(`sendMessage answered ${res.status}`);
  },
};
