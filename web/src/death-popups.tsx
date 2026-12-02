import { useEffect, useMemo, useState } from "preact/hooks";
import { Portrait } from "./portrait";
import type { ComponentChildren } from "preact";
import type { GameResponse, PersonView } from "../../src/shared/api";
import { fmtDate, fmtPoints } from "./format";
import { haptic, openLink } from "./telegram";

/**
 * One window of a death announcement: "win" congratulates the caller when they won on
 * this death, then "death" says who died and who won. "external" announces the death of
 * someone who was not in the list.
 */
export type DeathStep = { kind: "win" | "death"; personId: number } | { kind: "external"; deathId: number };

/** Steps for the given deaths, oldest first: the win window (if any) before each death window. */
export function deathSteps(state: GameResponse, personIds: number[]): DeathStep[] {
  return personIds.flatMap((personId) => {
    const won = myGain(state, personId) > 0;
    return [
      ...(won ? [{ kind: "win" as const, personId }] : []),
      { kind: "death" as const, personId },
    ];
  });
}

const myGain = (state: GameResponse, personId: number) =>
  state.bets.find((b) => b.personId === personId && b.playerId === state.me.id)?.gain ?? 0;

export function DeathPopup(props: { state: GameResponse; step: DeathStep; onClose(): void }) {
  const { state, step, onClose } = props;
  if (step.kind === "external") {
    const death = state.externalDeaths.find((d) => d.id === step.deathId);
    if (!death) return null;
    return (
      <Notice
        name={death.name}
        birthDate={death.birthDate}
        deathDate={death.deathDate}
        intro={death.wikiIntro}
        image={death.wikiImage}
        wikiUrl={death.wikiUrl}
        lead={NOBODY}
        onClose={onClose}
      >
        <p class="hint">Signalé par {death.announcedBy}.</p>
      </Notice>
    );
  }
  const person = state.people.find((p) => p.id === step.personId);
  if (!person) return null;
  return step.kind === "win" ? (
    <WinPopup state={state} person={person} onClose={onClose} />
  ) : (
    <DeathNotice state={state} person={person} onClose={onClose} />
  );
}

// --- Congratulations ------------------------------------------------------

const TITLES = ["JACKPOT FUNÈBRE !", "BINGO MACABRE !", "C'EST GAGNÉ (POUR TOI) !", "LA FAUCHEUSE T'AIME !"];

const JOKES = [
  "La Faucheuse a fait des heures sup' rien que pour toi.",
  "Ton flair macabre est un don. Un peu inquiétant, mais un don.",
  "Pendant que d'autres pleurent, toi tu encaisses. La classe.",
  "On ne dit pas « vautour », on dit « investisseur visionnaire ».",
  "Ton pari était mort de rire. Enfin… surtout mort.",
  "Les croque-morts du monde entier saluent ton talent.",
];

const RAIN = ["👼", "💀", "⚰️", "🪦", "💸", "✨", "🕯️", "👼", "💀"];
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

function WinPopup(props: { state: GameResponse; person: PersonView; onClose(): void }) {
  const { state, person, onClose } = props;
  const [title, joke] = useMemo(() => [pick(TITLES), pick(JOKES)], [person.id]);
  const drops = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => ({
        emoji: RAIN[i % RAIN.length]!,
        left: Math.random() * 100,
        delay: Math.random() * 2.5,
        duration: 2.8 + Math.random() * 2.5,
        size: 18 + Math.random() * 22,
      })),
    [person.id],
  );

  const gain = myGain(state, person.id);
  const shown = useCountUp(gain, 1400);

  const rank = rankOf(state);
  useEffect(() => haptic("success"), []);

  return (
    <div class="popup-overlay win-overlay" onClick={onClose}>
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
      <div class="popup win" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="angel" aria-hidden="true">
          <span class="halo" />
          👼
        </div>
        <h2 class="win-title">{title}</h2>
        <p class="win-dead">
          <b>{person.name}</b> nous a quittés le {fmtDate(person.deathDate!)}… et toi, tu touches le pactole.
        </p>
        <div class="win-gain">+{fmtPoints(shown)} 👼</div>
        {rank && <p class="win-rank">{rankText(rank.rank, rank.of)}</p>}
        <p class="win-joke">{joke}</p>
        <button class="primary" onClick={onClose}>
          Merci la Faucheuse 🙏
        </button>
      </div>
    </div>
  );
}

/** The caller's place in the ranking (ties share a place), if they play. */
function rankOf(state: GameResponse): { rank: number; of: number } | null {
  const me = state.ranking.find((p) => p.playerId === state.me.id);
  if (!me) return null;
  return { rank: state.ranking.filter((p) => p.gains > me.gains).length + 1, of: state.ranking.length };
}

function rankText(rank: number, of: number): string {
  if (rank === 1) return "🥇 Tu prends la tête du classement ! Les autres n'ont plus qu'à prier.";
  if (rank === 2) return `🥈 Te voilà 2e sur ${of} au classement. Le trône sent déjà le sapin.`;
  if (rank === 3) return `🥉 Te voilà 3e sur ${of} au classement : bienvenue sur le podium.`;
  return `Te voilà ${rank}e sur ${of} au classement. Patience, d'autres vont tomber.`;
}

/** Animates a number from 0 to `target`. */
function useCountUp(target: number, durationMs: number): number {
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

// --- Death notice ---------------------------------------------------------

function DeathNotice(props: { state: GameResponse; person: PersonView; onClose(): void }) {
  const { state, person, onClose } = props;
  const winners = state.bets.filter((b) => b.personId === person.id && b.gain > 0).sort((a, b) => b.gain - a.gain);
  return (
    <Notice
      name={person.name}
      birthDate={person.birthDate}
      deathDate={person.deathDate!}
      intro={person.wikiIntro}
      image={person.wikiImage}
      wikiUrl={person.wikiUrl}
      lead={winners.length === 0 ? NOBODY : undefined}
      onClose={onClose}
    >
      {winners.length > 0 && (
        <ul class="winners">
          {winners.map((b) => (
            <li key={b.playerId} class={b.playerId === state.me.id ? "me" : ""}>
              <span>{b.playerName}</span>
              <b>+{fmtPoints(b.gain)} 👼</b>
            </li>
          ))}
        </ul>
      )}
      {winners.length > 0 && state.game.open && (
        <p class="hint">Gains provisoires : les cotes sont figées le 15 janvier.</p>
      )}
    </Notice>
  );
}

const NOBODY = "Personne ne l'avait celui-ci.";

/** Who died and when, Wikipedia's first paragraph and a link to the article, then `children`. */
function Notice(props: {
  name: string;
  birthDate: string | null;
  deathDate: string;
  intro: string | null;
  image: string | null;
  wikiUrl: string | null;
  lead?: string;
  onClose(): void;
  children: ComponentChildren;
}) {
  const { birthDate, deathDate, wikiUrl } = props;
  const [photo, setPhoto] = useState(props.image);
  return (
    <div class="popup-overlay" onClick={props.onClose}>
      <div class={photo ? "popup notice with-photo" : "popup notice"} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {photo ? (
          <Portrait src={photo} alt={props.name} onError={() => setPhoto(null)} />
        ) : (
          <div class="candle" aria-hidden="true">
            🕯️
          </div>
        )}
        <h2>{props.name} nous a quittés</h2>
        {props.lead && <p class="lead">{props.lead}</p>}
        <p class="hint">
          Le {fmtDate(deathDate)}
          {birthDate && `, à ${ageAt(birthDate, deathDate)} ans`}.
        </p>
        {props.intro && <p class="intro">{props.intro}</p>}
        {wikiUrl && (
          <p class="wiki-link">
            <a
              href={wikiUrl}
              onClick={(e) => {
                e.preventDefault();
                openLink(wikiUrl);
              }}
            >
              Wikipédia ↗
            </a>
          </p>
        )}
        {props.children}
        <button class="primary" onClick={props.onClose}>
          Paix à son âme 🕊️
        </button>
      </div>
    </div>
  );
}

function ageAt(birth: string, on: string): number {
  const age = Number(on.slice(0, 4)) - Number(birth.slice(0, 4));
  return on.slice(5) < birth.slice(5) ? age - 1 : age;
}
