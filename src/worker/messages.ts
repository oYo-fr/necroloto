import type { IsoDate, Phase } from "../engine/index.js";
import type { DeathNews } from "../shared/api.js";
import type { GameState } from "./state.js";

/** Escapes text for Telegram's HTML parse mode. */
export function html(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const points = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
export const formatPoints = (n: number) => points.format(n);

/** « 5 mai 2026 », and « 1er mai 2026 » for the first day of a month. */
export function formatDate(date: IsoDate): string {
  const text = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
  return text.replace(/^1 /, "1er ");
}

export function phaseText(phase: Phase, year: number): string {
  switch (phase) {
    case "before":
      return `Préparation de la partie ${year} : ajoutez des People et pariez jusqu'au 15 janvier ${year} inclus.`;
    case "launch":
      return `Phase de lancement : ajoutez des People et pariez jusqu'au 15 janvier ${year} inclus.`;
    case "running":
      return `Partie ${year} en cours : les paris sont figés depuis le 15 janvier.`;
    case "over":
      return `La partie ${year} est terminée.`;
  }
}

export function rankingText(state: GameState): string {
  const title = `🏆 <b>Classement ${state.game.year}</b>`;
  if (state.ranking.length === 0) return `${title}\nAucun pari pour l'instant.`;
  const lines = state.ranking.map(
    (p, i) => `${i + 1}. ${html(p.name)} — ${formatPoints(p.gains)} 👼 (${p.betCount} paris, ${p.stake} 💀 misés)`,
  );
  return [title, ...lines].join("\n");
}

/** Said when nobody had the person who died, in any game. */
const NOBODY = "Personne ne l'avait celui-ci.";

/** « 2025 », « 2024 et 2025 », « 2023, 2024, et 2025 ». */
export function yearsText(years: number[]): string {
  if (years.length <= 2) return years.join(" et ");
  return `${years.slice(0, -1).join(", ")}, et ${years.at(-1)}`;
}

/**
 * Announces a death to the group: who won, who had the person a year too early or too
 * late, or that nobody had them. The first line is what Android shows in the notification.
 * Its button opens the death's window in the Mini App, which links to Wikipedia.
 */
export function deathNewsText(news: DeathNews): string {
  const age = news.age === null ? "" : `, à ${news.age} ans au 15 janvier`;
  const lines = [`💀 Décès de <b>${html(news.name)}</b> le ${formatDate(news.deathDate)}${age}.`];
  if (news.wikiIntro) lines.push(`<i>${html(news.wikiIntro)}</i>`);

  if (news.winners.length > 0) {
    lines.push("", "Félicitations ! Un petit nouveau dans votre cimetière...");
    for (const w of news.winners) lines.push(`• ${html(w.name)} : +${formatPoints(w.gain)} 👼`);
    if (news.provisional) lines.push("(Gains provisoires : les cotes sont figées le 15 janvier.)");
  }
  if (news.early.length > 0 || news.late.length > 0) {
    lines.push("", "<b>L'heure, c'est l'heure...</b>");
    if (news.early.length > 0) {
      lines.push(
        "",
        "<b>...avant l'heure, c'est pas l'heure</b>",
        "<i>C'est quand même pas de bol... Vous l'avez mis dans votre liste pour l'an prochain...</i>",
      );
      for (const p of news.early) lines.push(`• ${html(p.name)}`);
    }
    if (news.late.length > 0) {
      lines.push("", "<b>...après l'heure, c'est plus l'heure</b>", "<i>Petit ange parti trop tard</i>");
      for (const p of news.late) lines.push(`• ${html(p.name)} - <i>L'avait en ${yearsText(p.years)}</i>`);
    }
  }
  if (news.winners.length + news.early.length + news.late.length === 0) lines.push("", NOBODY);
  if (news.announcedBy) lines.push("", `Signalé par ${html(news.announcedBy)}.`);
  return lines.join("\n");
}

/** Sent on December 1st, when next year's game opens. */
export function bettingOpenText(year: number): string {
  return `Les paris sont ouverts ! 💀\nÀ votre avis, qui partira en ${year} ?`;
}

/** Daily reminder from January 1st to 15th; the first one welcomes everybody. */
export function countdownText(year: number, daysLeft: number, firstDay = daysLeft === 15): string {
  const days = daysLeft === 1 ? "1 jour" : `${daysLeft} jours`;
  const reminder = `Ne soyez pas en Petretard sur votre Nécroloto ! Il vous reste ${days} pour dépenser vos 💀 ou les redistribuer !`;
  return firstDay ? `🎉 Bienvenue dans le Nécroloto ${year} !\n\n${reminder}` : reminder;
}

/** Sent on January 1st to the groups that played the year that just ended. */
export function newYearText(): string {
  return "Bonne année !\n<i>Profitez-en, car certains n'ont pas cette chance...</i>";
}

/** A bet as told in the group: the People and the stake before and after the changes. */
export interface BetChange {
  person: string;
  oldStake: number;
  stake: number;
}

const stakeText = (n: number) => `${formatPoints(n)} 💀`;

function changeText(c: BetChange): string {
  const person = `<b>${html(c.person)}</b>`;
  if (c.stake === 0) return `a retiré sa mise sur ${person} (${stakeText(c.oldStake)})`;
  const before = c.oldStake > 0 ? ` (au lieu de ${stakeText(c.oldStake)})` : "";
  return `a misé ${stakeText(c.stake)} sur ${person}${before}`;
}

/** Five minutes after a player's last bet change: what they bet, in one message. */
export function betNewsText(player: string, changes: BetChange[]): string {
  const name = `<b>${html(player)}</b>`;
  if (changes.length === 1) return `🎯 ${name} ${changeText(changes[0]!)}.`;
  const item = (c: BetChange) => {
    const person = `<b>${html(c.person)}</b>`;
    if (c.stake === 0) return `• mise retirée sur ${person} (${stakeText(c.oldStake)})`;
    return `• ${stakeText(c.stake)} sur ${person}${c.oldStake > 0 ? ` (au lieu de ${stakeText(c.oldStake)})` : ""}`;
  };
  return [`🎯 ${name} a fait ses paris :`, ...changes.map(item)].join("\n");
}
