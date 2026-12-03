import { ageAt, type IsoDate, type Phase } from "../engine/index.js";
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

/** Said when nobody had bet on the person who died. */
const NOBODY = "Personne ne l'avait celui-ci.";

/** Wikipedia's first paragraph in italics, then a link to the article. */
function wikiLines(intro: string | null, url: string | null): string[] {
  return [
    ...(intro ? [`<i>${html(intro)}</i>`] : []),
    ...(url ? [`<a href="${html(url).replace(/"/g, "&quot;")}">Wikipédia ↗</a>`] : []),
  ];
}

/** Announces a death to the group, with what each bet on that person pays. */
export function deathText(state: GameState, personId: number): string {
  const person = state.people.find((p) => p.id === personId)!;
  const head = `💀 ${state.game.year} · Décès de <b>${html(person.name)}</b> le ${formatDate(person.deathDate!)}, à ${person.age} ans au 15 janvier.`;
  const winners = state.bets
    .filter((b) => b.personId === personId && b.gain > 0)
    .sort((a, b) => b.gain - a.gain)
    .map((b) => `• ${html(b.playerName)} : +${formatPoints(b.gain)} 👼`);
  const about = [head, ...wikiLines(person.wikiIntro, person.wikiUrl)].join("\n");
  if (winners.length === 0) return `${about}\n\n${NOBODY}`;
  const note = state.game.open ? "\n(Gains provisoires : les cotes sont figées le 15 janvier.)" : "";
  return `${about}\n\n${winners.join("\n")}${note}`;
}

/** Death of someone outside the list, announced by a member from the Mini App. */
export function externalDeathText(death: {
  name: string;
  birth_date: IsoDate | null;
  death_date: IsoDate;
  wiki_url: string;
  wiki_intro: string | null;
  announced_by_name: string;
}): string {
  const age = death.birth_date ? `, à ${ageAt(death.birth_date, death.death_date)} ans` : "";
  return [
    `🕯️ <b>${html(death.name)} nous a quittés</b>`,
    NOBODY,
    "",
    `Le ${formatDate(death.death_date)}${age}.`,
    ...wikiLines(death.wiki_intro, death.wiki_url),
    "",
    `Signalé par ${html(death.announced_by_name)}.`,
  ].join("\n");
}

/** A person died before their game started: they leave it and the stakes come back. */
export function voidedDeathText(name: string, deathDate: IsoDate, year: number): string {
  return (
    `💀 Décès de <b>${html(name)}</b> le ${formatDate(deathDate)}, avant le début de la partie ${year} : ` +
    `retiré·e de la liste, les mises sont rendues.`
  );
}

/** Daily reminder from January 1st to 15th; the first one welcomes everybody. */
export function countdownText(year: number, daysLeft: number, firstDay = daysLeft === 15): string {
  const days = daysLeft === 1 ? "1 jour" : `${daysLeft} jours`;
  const reminder = `Ne soyez pas en Petretard sur votre Nécroloto ! Il vous reste ${days} pour dépenser vos 💀 ou les redistribuer !`;
  return firstDay ? `🎉 Bonne année et bienvenue dans le Nécroloto ${year} !\n\n${reminder}` : reminder;
}
