import { useEffect, useMemo, useState } from "preact/hooks";
import type { RetroView } from "../../src/shared/api";
import { LatePopup, Notice, pick, Rain, SHAME_RAIN, useCountUp, WIN_RAIN } from "./death-popups";
import { playerPhoto } from "./api";
import { fmtPoints } from "./format";
import { haptic } from "./telegram";

type Step =
  | { kind: "found-intro" | "none" | "missed-intro" | "final" | "podium" }
  | { kind: "found" | "missed" | "late"; index: number };

/**
 * The review of a finished game, window after window: the deaths the player won on (or a
 * mocking window if none), those they missed but others had, those of theirs who died in a
 * later year (« après l'heure, c'est plus l'heure »), then the final score and the podium.
 */
export function RetroSequence(props: { retro: RetroView; meId: number; onDone(): void }) {
  const { retro, meId } = props;
  const steps = useMemo<Step[]>(
    () => [
      { kind: retro.found.length > 0 ? "found-intro" : "none" },
      ...retro.found.map((_, index) => ({ kind: "found" as const, index })),
      ...(retro.missed.length > 0 ? [{ kind: "missed-intro" as const }] : []),
      ...retro.missed.map((_, index) => ({ kind: "missed" as const, index })),
      ...retro.late.map((_, index) => ({ kind: "late" as const, index })),
      { kind: "final" },
      { kind: "podium" },
    ],
    [retro],
  );
  const [at, setAt] = useState(0);
  const next = () => (at + 1 < steps.length ? setAt(at + 1) : props.onDone());
  const step = steps[at]!;

  switch (step.kind) {
    case "found-intro":
      return <FoundIntro retro={retro} onNext={next} />;
    case "none":
      return <Nothing year={retro.year} onNext={next} />;
    case "missed-intro":
      return <MissedIntro retro={retro} onNext={next} />;
    case "late": {
      const news = retro.late[step.index]!;
      return <LatePopup key={`late-${step.index}`} news={news} me={news.late[0]!} onClose={next} />;
    }
    case "final":
      return <FinalScore retro={retro} meId={meId} onNext={next} />;
    case "podium":
      return <Podium retro={retro} meId={meId} onNext={next} />;
    case "found":
    case "missed": {
      const list = step.kind === "found" ? retro.found : retro.missed;
      return (
        <Notice
          key={`${step.kind}-${step.index}`}
          news={list[step.index]!}
          meId={meId}
          onClose={next}
          buttonLabel="Suivant ›"
          progress={`${step.index + 1} / ${list.length}`}
        />
      );
    }
  }
}

/** Opening window: the tombstones of the People who paid, rising one by one. */
function FoundIntro(props: { retro: RetroView; onNext(): void }) {
  const { retro } = props;
  const mine = useCountUp(retro.myGains, 1800);
  const count = retro.found.length;
  useEffect(() => haptic("success"), []);
  return (
    <div class="popup-overlay retro-overlay" onClick={props.onNext}>
      <div class="popup retro" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <p class="retro-tape">📼 RÉTRO {retro.year}</p>
        <h2 class="win-title">ILS T'ONT RAPPORTÉ GROS</h2>
        <div class="graveyard" aria-hidden="true">
          {retro.found.slice(0, 8).map((n, i) => (
            <span key={n.id} class="grave" style={{ animationDelay: `${0.3 + i * 0.25}s` }}>
              <span class="grave-stone">🪦</span>
              <span class="grave-name">{n.name.split(" ").at(-1)}</span>
            </span>
          ))}
        </div>
        <p>
          En {retro.year}, {count === 1 ? "un People" : `${count} People`} de ta liste {count === 1 ? "a" : "ont"} eu la
          délicatesse de partir. Une minute de silence… puis on compte les 👼.
        </p>
        <div class="win-gain">+{fmtPoints(mine)} 👼</div>
        <button class="primary" onClick={props.onNext}>
          Voir mes chers disparus ›
        </button>
      </div>
    </div>
  );
}

const NOTHING_JOKES = [
  "Tu as un vrai don pour choisir des immortels. Les labos devraient t'embaucher.",
  "Tes People se portent comme des charmes. Grâce à toi, sans doute.",
  "Même la Faucheuse a regardé ta liste et a dit « non merci ».",
  "Zéro. Nada. Que dalle. Mais quelle santé, tes People !",
];

/** Opening window when none of the player's People died: they are mocked. */
function Nothing(props: { year: number; onNext(): void }) {
  const joke = useMemo(() => pick(NOTHING_JOKES), []);
  useEffect(() => haptic("error"), []);
  return (
    <div class="popup-overlay shame-overlay" onClick={props.onNext}>
      <Rain emojis={SHAME_RAIN} seed={props.year} />
      <div class="popup shame" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="shame-face" aria-hidden="true">
          🫠
        </div>
        <p class="retro-tape">📼 RÉTRO {props.year}</p>
        <h2 class="shame-title">BREDOUILLE !</h2>
        <p>En {props.year}, aucun de tes People n'a eu la décence de mourir.</p>
        <p class="win-joke">{joke}</p>
        <button class="primary" onClick={props.onNext}>
          Je ferai mieux l'an prochain…
        </button>
      </div>
    </div>
  );
}

/** Before the deaths others won on: what the player missed. */
function MissedIntro(props: { retro: RetroView; onNext(): void }) {
  const count = props.retro.missed.length;
  return (
    <div class="popup-overlay shame-overlay" onClick={props.onNext}>
      <div class="popup shame" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="shame-face" aria-hidden="true">
          🫣
        </div>
        <h2 class="shame-title">ILS T'ONT ÉCHAPPÉ</h2>
        <p>
          {count === 1 ? "Un People est parti" : `${count} People sont partis`} en {props.retro.year} sans toi. D'autres,
          eux, avaient flairé le coup.
        </p>
        <p class="win-joke">Regarde bien. Et prends des notes pour l'an prochain.</p>
        <button class="primary" onClick={props.onNext}>
          Voir ce que j'ai raté ›
        </button>
      </div>
    </div>
  );
}

function finalJoke(rank: number, of: number): string {
  if (rank === 1) return "🏆 Champion du cimetière ! La Faucheuse t'envoie ses meilleurs vœux.";
  if (rank === of) return "Lanterne rouge… mais toujours vivant. C'est déjà ça.";
  if (rank <= 3) return "Sur le podium. Les vautours te saluent.";
  return "Honorable. Les morts ne t'en veulent pas.";
}

/** Last window: the player's score and the final ranking. */
function FinalScore(props: { retro: RetroView; meId: number; onNext(): void }) {
  const { retro, meId } = props;
  const shown = useCountUp(retro.myGains, 1600);
  const first = retro.myRank?.rank === 1;
  const medals = ["🥇", "🥈", "🥉"];
  useEffect(() => haptic("success"), []);
  return (
    <div class={first ? "popup-overlay win-overlay" : "popup-overlay retro-overlay"} onClick={props.onNext}>
      {first && <Rain emojis={WIN_RAIN} seed={retro.year} />}
      <div class="popup retro" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <p class="retro-tape">📼 RÉTRO {retro.year}</p>
        <h2 class="win-title">SCORE FINAL</h2>
        <div class="win-gain">{fmtPoints(shown)} 👼</div>
        {retro.myRank && (
          <p class="win-rank">
            {medals[retro.myRank.rank - 1] ?? ""} {retro.myRank.rank}
            {retro.myRank.rank === 1 ? "er" : "e"} sur {retro.myRank.of}
          </p>
        )}
        {retro.myRank && <p class="win-joke">{finalJoke(retro.myRank.rank, retro.myRank.of)}</p>}
        <ol class="final-ranking">
          {retro.ranking.map((p, i) => (
            <li key={p.playerId} class={p.playerId === meId ? "me" : ""}>
              <span>
                {medals[i] ?? `${i + 1}.`} {p.name}
              </span>
              <b>{fmtPoints(p.gains)} 👼</b>
            </li>
          ))}
        </ol>
        <button class="primary" onClick={props.onNext}>
          Et le podium… ›
        </button>
      </div>
    </div>
  );
}

const PARTY = ["🎉", "🎊", "🍾", "🥳", "✨", "🎉", "🎊", "👼", "🥂"];
const CONFETTI_COLORS = ["#ffd85c", "#ff6b9d", "#6ee7f9", "#a78bfa", "#7ee081", "#ff9f43"];

/** Last window: the three best players climb onto the podium, in a shower of confetti. */
function Podium(props: { retro: RetroView; meId: number; onNext(): void }) {
  const { retro, meId } = props;
  const top = retro.ranking.slice(0, 3);
  // Shown left to right as 2nd, 1st, 3rd; they rise from the 3rd to the 1st.
  const places = [1, 0, 2].filter((i) => top[i]).map((i) => ({ player: top[i]!, rank: i + 1 }));
  const rise = { 3: 0.4, 2: 1.1, 1: 1.9 } as Record<number, number>;
  const confetti = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length]!,
        left: Math.random() * 100,
        delay: 2 + Math.random() * 3,
        duration: 2.5 + Math.random() * 2.5,
        tilt: Math.random() * 360,
        wide: Math.random() > 0.5,
      })),
    [],
  );
  useEffect(() => {
    const timer = setTimeout(() => haptic("success"), 1900);
    return () => clearTimeout(timer);
  }, []);
  const initials = (name: string) =>
    name
      .split(/[\s-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("");

  return (
    <div class="popup-overlay podium-overlay" onClick={props.onNext}>
      <div class="confetti" aria-hidden="true">
        {confetti.map((c, i) => (
          <span
            key={i}
            class={c.wide ? "confetto wide" : "confetto"}
            style={{
              left: `${c.left}%`,
              background: c.color,
              animationDelay: `${c.delay}s`,
              animationDuration: `${c.duration}s`,
              rotate: `${c.tilt}deg`,
            }}
          />
        ))}
      </div>
      <Rain emojis={PARTY} seed={`podium-${retro.year}`} />
      <div class="popup podium-card" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <p class="retro-tape">📼 RÉTRO {retro.year}</p>
        <h2 class="win-title">LE PODIUM</h2>
        <div class="podium">
          {places.map(({ player, rank }) => (
            <div
              key={player.playerId}
              class={`podium-place place-${rank}${player.playerId === meId ? " me" : ""}`}
              style={{ "--rise": `${rise[rank]}s` }}
            >
              <div class="podium-player">
                {rank === 1 && (
                  <span class="crown" aria-hidden="true">
                    👑
                  </span>
                )}
                <PlayerPhoto playerId={player.playerId} initials={initials(player.name)} />
                <span class="podium-name">{player.name}</span>
                <span class="podium-gains">{fmtPoints(player.gains)} 👼</span>
              </div>
              <div class="podium-step">
                <span class="podium-medal">{["🥇", "🥈", "🥉"][rank - 1]}</span>
                <span class="podium-rank">{rank}</span>
              </div>
            </div>
          ))}
        </div>
        <p class="win-joke">Bravo aux vautours, et rendez-vous l'an prochain !</p>
        <button class="primary" onClick={props.onNext}>
          Vivement l'an prochain 💀
        </button>
      </div>
    </div>
  );
}

/** A player's Telegram photo, or their initials while it loads or if they have none. */
function PlayerPhoto(props: { playerId: number; initials: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    playerPhoto(props.playerId).then((u) => live && setUrl(u));
    return () => void (live = false);
  }, [props.playerId]);
  return (
    <span class="podium-avatar">{url ? <img src={url} alt="" /> : props.initials}</span>
  );
}
