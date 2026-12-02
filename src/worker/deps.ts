import type { IsoDate } from "../engine/index.js";
import { isChatMember } from "./telegram.js";
import { fetchDeathDates, lookupWikipedia, lookupWikipediaMany, type WikiPerson } from "./wikidata.js";

/** Outside world the Worker talks to, replaced by fakes in tests. */
export interface Deps {
  now(): Date;
  isChatMember(botToken: string, chatId: number, userId: number): Promise<boolean>;
  lookupWikipedia(url: string): Promise<WikiPerson | null>;
  lookupWikipediaMany(urls: string[]): Promise<Map<string, WikiPerson | null>>;
  fetchDeathDates(wikidataIds: string[]): Promise<Map<string, IsoDate>>;
  /** Sends to a forum topic when threadId is given, else to the General topic. */
  sendMessage(botToken: string, chatId: number, text: string, threadId?: number): Promise<void>;
}

export const liveDeps: Deps = {
  now: () => new Date(),
  isChatMember,
  lookupWikipedia: (url) => lookupWikipedia(url),
  lookupWikipediaMany: (urls) => lookupWikipediaMany(urls),
  fetchDeathDates: (ids) => fetchDeathDates(ids),
  async sendMessage(botToken, chatId, text, threadId) {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, message_thread_id: threadId, text, parse_mode: "HTML" }),
    });
    if (!res.ok) throw new Error(`sendMessage answered ${res.status}`);
  },
};
