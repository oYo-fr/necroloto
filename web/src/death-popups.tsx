import { useEffect, useMemo, useState } from "preact/hooks";
import type { GameResponse, PersonView } from "../../src/shared/api";
import { fmtDate, fmtPoints } from "./format";
import { haptic } from "./telegram";

/**
 * One window of the death announcement: "win" congratulates the caller when they won on
 * this death, then "death" says who died and who won. `test` steps come from the temporary
 * test button: they fake a win if needed and are not marked as seen.
 */
export interface DeathStep {
  kind: "win" | "death";
  personId: number;
  test?: boolean;
}

/** Steps for the given deaths, oldest first: the win window (if any) before each death window. */
export function deathSteps(state: GameResponse, personIds: number[], test = false): DeathStep[] {
  return personIds.flatMap((personId) => {
    const won = myGain(state, personId) > 0;
    return [
      ...(won || test ? [{ kind: "win" as const, personId, test }] : []),
      { kind: "death" as const, personId, test },
    ];
  });
}

const myGain = (state: GameResponse, personId: number) =>
  state.bets.find((b) => b.personId === personId && b.playerId === state.me.id)?.gain ?? 0;

export function DeathPopup(props: { state: GameResponse; step: DeathStep; onClose(): void }) {
  const { state, step, onClose } = props;
  const person = state.people.find((p) => p.id === step.personId);
  if (!person) return null;
  return step.kind === "win" ? (
    <WinPopup state={state} person={person} test={step.test} onClose={onClose} />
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

function WinPopup(props: { state: GameResponse; person: PersonView; test?: boolean; onClose(): void }) {
  const { state, person, test, onClose } = props;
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

  let gain = myGain(state, person.id);
  // The test button fakes a win when the caller did not bet on this person.
  if (gain === 0 && test) gain = Math.max(7.5, ...state.bets.filter((b) => b.personId === person.id).map((b) => b.gain));
  const shown = useCountUp(gain, 1400);

  const rank = rankOf(state) ?? (test ? rankWith(state, gain) : null);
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

/** Test only: the place a new player with these gains would take. */
function rankWith(state: GameResponse, gains: number) {
  return { rank: state.ranking.filter((p) => p.gains > gains).length + 1, of: state.ranking.length + 1 };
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
    <div class="popup-overlay" onClick={onClose}>
      <div class="popup notice" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="candle" aria-hidden="true">
          🕯️
        </div>
        <h2>{person.name} nous a quittés</h2>
        <p class="hint">
          Le {fmtDate(person.deathDate!)}, à {ageAt(person.birthDate, person.deathDate!)} ans.
        </p>
        {winners.length > 0 ? (
          <ul class="winners">
            {winners.map((b) => (
              <li key={b.playerId} class={b.playerId === state.me.id ? "me" : ""}>
                <span>{b.playerName}</span>
                <b>+{fmtPoints(b.gain)} 👼</b>
              </li>
            ))}
          </ul>
        ) : (
          <p class="empty">Personne n'avait parié dessus. Quel gâchis.</p>
        )}
        {state.game.open && <p class="hint">Gains provisoires : les cotes sont figées le 15 janvier.</p>}
        <button class="primary" onClick={onClose}>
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
