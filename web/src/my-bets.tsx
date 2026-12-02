import type { GameResponse } from "../../src/shared/api";
import type { Actions } from "./app";
import { fmtOdds, fmtPoints } from "./format";
import { available, StakeStepper } from "./stake";
import { ClaimBanner } from "./claim";

export function MyBetsTab(props: { state: GameResponse; actions: Actions; onBrowse(): void }) {
  const { state, actions } = props;
  const mine = state.bets.filter((b) => b.playerId === state.me.id);
  const people = new Map(state.people.map((p) => [p.id, p]));
  const staked = mine.reduce((t, b) => t + b.stake, 0);
  const gains = mine.reduce((t, b) => t + b.gain, 0);
  const open = state.game.open;

  return (
    <section>
      <ClaimBanner state={state} actions={actions} />
      <div class="stats">
        <Stat label="Gains" value={`${fmtPoints(gains)} 👼`} strong />
        <Stat label="Misé" value={`${staked} / ${state.game.budget} 💀`} />
        <Stat label="Disponible" value={`${available(state)} 💀`} />
      </div>

      {mine.length === 0 ? (
        <p class="empty">
          Aucun pari.{" "}
          {open && (
            <button class="link" onClick={props.onBrowse}>
              Choisir des People
            </button>
          )}
        </p>
      ) : (
        mine
          .sort((a, b) => b.value - a.value)
          .map((bet) => {
            const person = people.get(bet.personId)!;
            return (
              <article key={bet.personId} class={person.deathDate ? "card dead" : "card"}>
                <div class="card-head">
                  <h2>{person.name}</h2>
                  {open && !person.deathDate ? (
                    <StakeStepper state={state} personId={bet.personId} actions={actions} />
                  ) : (
                    <span class="stake on">{bet.stake}</span>
                  )}
                </div>
                <p class="meta">
                  {bet.stake} × NecroScore {bet.necroScore} × cote {fmtOdds(bet.odds)} ={" "}
                  <b>{fmtPoints(bet.value)} 👼</b>
                  {open && " (provisoire)"}
                </p>
                {person.deathDate && <p class="death">✝ Gagné : +{fmtPoints(bet.gain)} 👼</p>}
              </article>
            );
          })
      )}
    </section>
  );
}

function Stat(props: { label: string; value: string; strong?: boolean }) {
  return (
    <div class={props.strong ? "stat strong" : "stat"}>
      <span class="stat-value">{props.value}</span>
      <span class="stat-label">{props.label}</span>
    </div>
  );
}
