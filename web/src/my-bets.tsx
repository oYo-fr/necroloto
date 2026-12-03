import type { GameResponse } from "../../src/shared/api";
import type { Actions } from "./app";
import { fmtOdds, fmtPoints } from "./format";
import { available, StakeStepper } from "./stake";
import { ClaimBanner } from "./claim";

export function MyBetsTab(props: { state: GameResponse; actions: Actions; onBrowse(): void }) {
  const { state, actions } = props;
  const mine = state.bets.filter((b) => b.playerId === state.me.id);
  const people = new Map(state.people.map((p) => [p.id, p]));
  const open = state.game.open;
  const left = available(state);

  return (
    <section>
      <ClaimBanner state={state} actions={actions} />
      {/* While bets are open, what is left to bet; gains and stakes are in the ranking. */}
      {open && (
        <p class="available">
          <b>{left}</b> 💀 disponible{left > 1 ? "s" : ""}
        </p>
      )}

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
