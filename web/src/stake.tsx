import type { GameResponse } from "../../src/shared/api";
import type { Actions } from "./app";
import { api } from "./api";

/** The caller's stake still available, out of the game budget. */
export function available(state: GameResponse): number {
  const spent = state.bets.filter((b) => b.playerId === state.me.id).reduce((t, b) => t + b.stake, 0);
  return state.game.budget - spent;
}

export function StakeStepper(props: { state: GameResponse; personId: number; actions: Actions }) {
  const { state, personId, actions } = props;
  const stake = state.bets.find((b) => b.playerId === state.me.id && b.personId === personId)?.stake ?? 0;
  const set = (value: number) => actions.run(() => api.setBet(personId, value));
  return (
    <div class="stepper" aria-label="Ma mise">
      <button disabled={actions.busy || stake === 0} onClick={() => set(stake - 1)} aria-label="Retirer un point">
        −
      </button>
      <span class={stake > 0 ? "stake on" : "stake"}>{stake}</span>
      <button
        disabled={actions.busy || available(state) <= 0}
        onClick={() => set(stake + 1)}
        aria-label="Ajouter un point"
      >
        +
      </button>
    </div>
  );
}
