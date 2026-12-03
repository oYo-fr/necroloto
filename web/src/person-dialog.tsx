import { createPortal } from "preact/compat";
import { useEffect, useState } from "preact/hooks";
import type { GameResponse, PersonView } from "../../src/shared/api";
import { api } from "./api";
import { Avatar } from "./avatar";
import { fmtDate, fmtPoints } from "./format";
import { Portrait } from "./portrait";
import { openLink } from "./telegram";

/** Wikipedia intros already fetched, by link: opening a card again is instant. */
const intros = new Map<string, string | null>();

/**
 * A People's card, opened from their name in the list: shown like a death announcement
 * when they died, otherwise with their age and who has them in their list.
 */
export function PersonDialog(props: { person: PersonView; state: GameResponse; onClose(): void }) {
  const { person, state } = props;
  const url = person.wikiUrl;
  const [intro, setIntro] = useState<string | null | undefined>(url ? intros.get(url) : null);
  const [photo, setPhoto] = useState(person.wikiImage);
  const dead = person.deathDate !== null;
  const bets = state.bets.filter((b) => b.personId === person.id);
  const winners = bets.filter((b) => b.gain > 0).sort((a, b) => b.gain - a.gain);
  const holders = [...bets].sort((a, b) => b.stake - a.stake);

  useEffect(() => {
    if (!url || intros.has(url)) return;
    api.preview(url).then(
      (p) => (intros.set(url, p.intro), setIntro(p.intro)),
      () => setIntro(null),
    );
  }, [url]);

  // In the body: inside the sliding tabs, a fixed window would move with them.
  return createPortal(
    <div class="popup-overlay" onClick={props.onClose}>
      <div
        class={photo ? "popup notice with-photo" : "popup notice"}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        {photo ? (
          <Portrait src={photo} alt={person.name} candle={dead} onError={() => setPhoto(null)} />
        ) : dead ? (
          <div class="candle" aria-hidden="true">
            🕯️
          </div>
        ) : (
          <div class="person-avatar">
            <Avatar name={person.name} image={null} />
          </div>
        )}
        <h2>{dead ? `${person.name} nous a quittés` : person.name}</h2>
        {dead && winners.length === 0 && <p class="lead">Personne ne l'avait celui-ci.</p>}
        <p class="hint">
          {dead
            ? `Le ${fmtDate(person.deathDate!)}, à ${ageAt(person.birthDate, person.deathDate!)} ans.`
            : `Né le ${fmtDate(person.birthDate)} · ${person.age} ans au 15 janvier ${state.game.year}.`}
        </p>

        <div class="notice-body">
          {intro === undefined ? <p class="hint">…</p> : intro && <p class="intro">{intro}</p>}
          {url && (
            <p class="wiki-link">
              <a
                href={url}
                onClick={(e) => {
                  e.preventDefault();
                  openLink(url);
                }}
              >
                Wikipédia ↗
              </a>
            </p>
          )}

          {dead && winners.length > 0 && (
            <section class="news-section">
              <h4>Félicitations ! Un petit nouveau dans votre cimetière...</h4>
              <ul class="winners">
                {winners.map((b) => (
                  <li key={b.playerId} class={b.playerId === state.me.id ? "me" : ""}>
                    <span>{b.playerName}</span>
                    <b>+{fmtPoints(b.gain)} 👼</b>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!dead && (
            <section class="news-section">
              <h4>{holders.length > 0 ? "Dans les listes de…" : "Personne ne l'a dans sa liste."}</h4>
              {holders.length > 0 && (
                <ul class="winners">
                  {holders.map((b) => (
                    <li key={b.playerId} class={b.playerId === state.me.id ? "me" : ""}>
                      <span>{b.playerName}</span>
                      <b>{fmtPoints(b.stake)} 💀</b>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>

        <button class="primary" onClick={props.onClose}>
          Fermer
        </button>
      </div>
    </div>,
    document.body,
  );
}

function ageAt(birth: string, on: string): number {
  const age = Number(on.slice(0, 4)) - Number(birth.slice(0, 4));
  return on.slice(5) < birth.slice(5) ? age - 1 : age;
}
