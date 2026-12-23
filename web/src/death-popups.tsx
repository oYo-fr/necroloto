import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import type { DeathNews, NewsPlayer } from "../../src/shared/api";
import { fmtDate, fmtPoints } from "./format";
import { Avatar } from "./avatar";
import { Portrait } from "./portrait";
import { haptic, openLink } from "./telegram";

/**
 * One window of a death announcement. First a personal one, when the caller won ("win"),
 * had the person a year too late ("late") or a year too early ("early"); then "common",
 * the same for everybody: who died, and who had them.
 */
export interface DeathStep {
  kind: "win" | "late" | "early" | "common";
  news: DeathNews;
  /** Opened again on demand (from the ranking chart): not an announcement to mark as seen. */
  replay?: boolean;
}

/** Windows for the given announcements, in order. */
export function deathSteps(news: DeathNews[], meId: number): DeathStep[] {
  return news.flatMap((n) => {
    const has = (list: NewsPlayer[]) => list.some((p) => p.playerId === meId);
    const personal: DeathStep["kind"][] = has(n.winners) ? ["win"] : [];
    if (has(n.late)) personal.push("late");
    if (has(n.early)) personal.push("early");
    return [...personal, "common" as const].map((kind) => ({ kind, news: n }));
  });
}

export function DeathPopup(props: { step: DeathStep; meId: number; onClose(): void }) {
  const { step, meId, onClose } = props;
  const me = (list: NewsPlayer[]) => list.find((p) => p.playerId === meId);
  switch (step.kind) {
    case "win":
      return <WinPopup news={step.news} me={me(step.news.winners)!} onClose={onClose} />;
    case "late":
      return <LatePopup news={step.news} me={me(step.news.late)!} onClose={onClose} />;
    case "early":
      return <EarlyPopup news={step.news} me={me(step.news.early)!} onClose={onClose} />;
    case "common":
      return <Notice news={step.news} meId={meId} onClose={onClose} />;
  }
}

export const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

/** « 2025 », « 2024 et 2025 », « 2023, 2024, et 2025 ». */
function yearsText(years: number[]): string {
  if (years.length <= 2) return years.join(" et ");
  return `${years.slice(0, -1).join(", ")}, et ${years.at(-1)}`;
}

/** Emojis falling over the whole screen behind a window. */
export function Rain(props: { emojis: readonly string[]; seed: unknown }) {
  const drops = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        emoji: props.emojis[i % props.emojis.length]!,
        left: Math.random() * 100,
        delay: Math.random() * 2.5,
        duration: 2.8 + Math.random() * 2.5,
        size: 18 + Math.random() * 22,
      })),
    [props.seed],
  );
  return (
    <div class="rain" aria-hidden="true">
      {drops.map((d, i) => (
        <span
          key={i}
          class="drop"
          style={{
            left: `${d.left}%`,
            fontSize: `${d.size}px`,
            animationDelay: `${d.delay}s`,
            animationDuration: `${d.duration}s`,
          }}
        >
          {d.emoji}
        </span>
      ))}
    </div>
  );
}

// --- Congratulations ------------------------------------------------------

const WIN_TITLES = ["JACKPOT FUNÈBRE !", "BINGO MACABRE !", "C'EST GAGNÉ (POUR TOI) !", "LA FAUCHEUSE T'AIME !"];

const WIN_JOKES = [
  "La Faucheuse a fait des heures sup' rien que pour toi.",
  "Ton flair macabre est un don. Un peu inquiétant, mais un don.",
  "Pendant que d'autres pleurent, toi tu encaisses. La classe.",
  "On ne dit pas « vautour », on dit « investisseur visionnaire ».",
  "Ton pari était mort de rire. Enfin… surtout mort.",
  "Les croque-morts du monde entier saluent ton talent.",
];

export const WIN_RAIN = ["👼", "💀", "⚰️", "🪦", "💸", "✨", "🕯️", "👼", "💀"];

function WinPopup(props: { news: DeathNews; me: NewsPlayer; onClose(): void }) {
  const { news, me, onClose } = props;
  const [title, joke] = useMemo(() => [pick(WIN_TITLES), pick(WIN_JOKES)], [news.id]);
  const shown = useCountUp(me.gain, 1400);
  useEffect(() => haptic("success"), []);

  return (
    <div class="popup-overlay win-overlay" onClick={onClose}>
      <Rain emojis={WIN_RAIN} seed={news.id} />
      <div class="popup win" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="angel" aria-hidden="true">
          <span class="halo" />
          👼
        </div>
        <h2 class="win-title">{title}</h2>
        <p class="win-dead">
          <b>{news.name}</b> nous a quittés le {fmtDate(news.deathDate)}… et toi, tu touches le pactole.
        </p>
        <div class="win-gain">+{fmtPoints(shown)} 👼</div>
        {news.myRank && <p class="win-rank">{rankText(news.myRank.rank, news.myRank.of)}</p>}
        {news.provisional && (
          <p class="win-note">
            🔒 Ton pari est verrouillé : les {me.stake} 💀 misés sur {news.name} ne peuvent plus être redistribués. Le
            gain sera définitif le 15 janvier, quand les cotes seront figées.
          </p>
        )}
        <p class="win-joke">{joke}</p>
        <button class="primary" onClick={onClose}>
          Merci la Faucheuse 🙏
        </button>
      </div>
    </div>
  );
}

function rankText(rank: number, of: number): string {
  if (rank === 1) return "🥇 Tu prends la tête du classement ! Les autres n'ont plus qu'à prier.";
  if (rank === 2) return `🥈 Te voilà 2e sur ${of} au classement. Le trône sent déjà le sapin.`;
  if (rank === 3) return `🥉 Te voilà 3e sur ${of} au classement : bienvenue sur le podium.`;
  return `Te voilà ${rank}e sur ${of} au classement. Patience, d'autres vont tomber.`;
}

/** Animates a number from 0 to `target`. */
export function useCountUp(target: number, durationMs: number): number {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const start = performance.now();
    let frame = requestAnimationFrame(function tick(t) {
      const k = Math.min(1, (t - start) / durationMs);
      const eased = 1 - Math.pow(1 - k, 3);
      setValue(Math.round(target * eased * 10) / 10);
      if (k < 1) frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);
  return value;
}

// --- Mockery: a year too late, or a year too early --------------------------

export const SHAME_RAIN = ["💩", "😢", "🚽", "🤡", "😭", "🧻", "🐌", "🥲", "💩"];

const LATE_TITLES = ["TROP TARD !", "RATÉ, DE PEU…", "VISIONNAIRE (EN RETARD)", "LOSER POSTHUME"];

const LATE_JOKES = [
  "Ton flair est infaillible. Avec quelques années de décalage.",
  "Tu avais raison. Juste pas au bon moment. Comme d'habitude.",
  "Il a attendu que tu le lâches pour partir. Ça doit être personnel.",
  "La Faucheuse te remercie pour le tuyau. Elle l'a gardé… pour plus tard.",
  "Tu as eu le nez creux. Bouché, mais creux.",
  "Il fallait y croire encore un peu. Mais non, toi tu as lâché l'affaire.",
];

export function LatePopup(props: { news: DeathNews; me: NewsPlayer; onClose(): void }) {
  const { news, me, onClose } = props;
  const [title, joke] = useMemo(() => [pick(LATE_TITLES), pick(LATE_JOKES)], [news.id]);
  useEffect(() => haptic("error"), []);
  return (
    <div class="popup-overlay shame-overlay" onClick={onClose}>
      <Rain emojis={SHAME_RAIN} seed={news.id} />
      <div class="popup shame with-face" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <Face news={news} />
        <h2 class="shame-title">{title}</h2>
        <p class="shame-name">{news.name}</p>
        <p>nous a quittés le {fmtDate(news.deathDate)}.</p>
        <p>
          Et toi, tu l'avais dans ta liste en <b>{yearsText(me.years)}</b>. Il a pris son temps, hein ? Résultat : zéro
          👼 pour toi.
        </p>
        <p class="win-joke">{joke}</p>
        <button class="primary" onClick={onClose}>
          Je vais m'en remettre 🚽
        </button>
      </div>
    </div>
  );
}

const EARLY_TITLES = ["TROP TÔT !", "MERDE ALORS…", "PAS DE BOL !", "IL N'A PAS ATTENDU"];

const EARLY_JOKES = [
  "Il n'a même pas eu la politesse d'attendre le 1er janvier.",
  "Tu l'avais repéré, il t'a filé entre les doigts. Quelle ingratitude.",
  "Partir avant le coup d'envoi : carton rouge.",
  "Ton intuition était bonne. Ton calendrier, beaucoup moins.",
];

function EarlyPopup(props: { news: DeathNews; me: NewsPlayer; onClose(): void }) {
  const { news, me, onClose } = props;
  const [title, joke] = useMemo(() => [pick(EARLY_TITLES), pick(EARLY_JOKES)], [news.id]);
  useEffect(() => haptic("error"), []);
  return (
    <div class="popup-overlay shame-overlay" onClick={onClose}>
      <Rain emojis={SHAME_RAIN} seed={news.id} />
      <div class="popup shame with-face" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <Face news={news} />
        <h2 class="shame-title">{title}</h2>
        <p class="shame-name">{news.name}</p>
        <p>est parti trop tôt, le {fmtDate(news.deathDate)}.</p>
        <p>
          Tu l'avais mis dans ta liste {yearsText(me.years)}… et il n'a même pas attendu le début de la partie. Merde
          alors, c'est pas de bol !
        </p>
        {me.stake > 0 && <p class="win-note">Tes {me.stake} 💀 te sont rendus : tu peux les miser sur un autre People.</p>}
        <p class="win-joke">{joke}</p>
        <button class="primary" onClick={onClose}>
          Snif… 😢
        </button>
      </div>
    </div>
  );
}

/** The dead person's round photo (a tap shows it full screen), or their initials. */
function Face(props: { news: DeathNews }) {
  const [photo, setPhoto] = useState(props.news.wikiImage);
  if (photo) return <Portrait src={photo} alt={props.news.name} onError={() => setPhoto(null)} />;
  return (
    <div class="portrait" aria-hidden="true">
      <div class="portrait-photo">
        <Avatar name={props.news.name} image={null} />
      </div>
      <span class="portrait-candle">🕯️</span>
    </div>
  );
}

// --- The announcement, for everybody ----------------------------------------

/** Said when nobody had the person who died. */
const NOBODY = "Personne ne l'avait celui-ci.";

/**
 * Who died and when (fixed at the top), then Wikipedia's first paragraph and who had the
 * person, which scroll when they do not fit.
 */
export function Notice(props: {
  news: DeathNews;
  meId: number;
  onClose(): void;
  /** In the year's review: the button goes on, and where we are in the series. */
  buttonLabel?: string;
  progress?: string;
}) {
  const { news, meId } = props;
  const [photo, setPhoto] = useState(news.wikiImage);
  const nobody = news.winners.length + news.early.length + news.late.length === 0;
  const mine = (p: NewsPlayer) => (p.playerId === meId ? "me" : "");
  const age = news.birthDate ? ageAt(news.birthDate, news.deathDate) : null;

  return (
    <div class="popup-overlay" onClick={props.onClose}>
      <div
        class={photo ? "popup notice with-photo" : "popup notice"}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {photo ? (
          <Portrait src={photo} alt={news.name} onError={() => setPhoto(null)} />
        ) : (
          <div class="candle" aria-hidden="true">
            🕯️
          </div>
        )}
        <h2>{news.name} nous a quittés</h2>
        {nobody && <p class="lead">{NOBODY}</p>}
        <p class="hint">
          Le {fmtDate(news.deathDate)}
          {age !== null && `, à ${age} ans`}.
        </p>

        <div class="notice-body">
          {news.wikiIntro && <p class="intro">{news.wikiIntro}</p>}
          {news.wikiUrl && (
            <p class="wiki-link">
              <a
                href={news.wikiUrl}
                onClick={(e) => {
                  e.preventDefault();
                  openLink(news.wikiUrl!);
                }}
              >
                Wikipédia ↗
              </a>
            </p>
          )}

          {news.winners.length > 0 && (
            <Section title="Félicitations ! Un petit nouveau dans votre cimetière...">
              <ul class="winners">
                {news.winners.map((p) => (
                  <li key={p.playerId} class={mine(p)}>
                    <span>{p.name}</span>
                    <b>+{fmtPoints(p.gain)} 👼</b>
                  </li>
                ))}
              </ul>
              {news.provisional && <p class="hint">Gains provisoires : les cotes sont figées le 15 janvier.</p>}
            </Section>
          )}

          {(news.early.length > 0 || news.late.length > 0) && <h3 class="clock">L'heure, c'est l'heure...</h3>}
          {news.early.length > 0 && (
            <Section
              title="...avant l'heure, c'est pas l'heure"
              subtitle="C'est quand même pas de bol... Vous l'avez mis dans votre liste pour l'an prochain..."
            >
              <ul class="winners">
                {news.early.map((p) => (
                  <li key={p.playerId} class={mine(p)}>
                    <span>{p.name}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {news.late.length > 0 && (
            <Section title="...après l'heure, c'est plus l'heure" subtitle="Petit ange parti trop tard">
              <ul class="winners">
                {news.late.map((p) => (
                  <li key={p.playerId} class={mine(p)}>
                    <span>{p.name}</span>
                    <i>L'avait en {yearsText(p.years)}</i>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {news.announcedBy && <p class="hint signed">Signalé par {news.announcedBy}.</p>}
        </div>

        {props.progress && <p class="hint progress">{props.progress}</p>}
        <button class="primary" onClick={props.onClose}>
          {props.buttonLabel ?? "Paix à son âme 🕊️"}
        </button>
      </div>
    </div>
  );
}

function Section(props: { title: string; subtitle?: string; children: ComponentChildren }) {
  return (
    <section class="news-section">
      <h4>{props.title}</h4>
      {props.subtitle && <p class="subtitle">{props.subtitle}</p>}
      {props.children}
    </section>
  );
}

function ageAt(birth: string, on: string): number {
  const age = Number(on.slice(0, 4)) - Number(birth.slice(0, 4));
  return on.slice(5) < birth.slice(5) ? age - 1 : age;
}
