import { useState } from "preact/hooks";
import { isImportedPlayer, type GameResponse } from "../../src/shared/api";
import type { Actions } from "./app";

/**
 * Shown to a member without a player in this game while imported players are still
 * unclaimed: picking one's name takes over that player's bets.
 */
export function ClaimBanner({ state, actions }: { state: GameResponse; actions: Actions }) {
  const [picked, setPicked] = useState<number | null>(null);
  const imported = state.ranking.filter((p) => isImportedPlayer(p.playerId));
  if (state.me.isPlayer || imported.length === 0) return null;
  const name = imported.find((p) => p.playerId === picked)?.name;

  return (
    <div class="claim">
      <p>
        Les paris {state.game.year} ont été importés de l'Excel. <b>Lequel de ces joueurs êtes-vous ?</b>
      </p>
      <div class="claim-names">
        {imported.map((p) => (
          <button
            key={p.playerId}
            class={p.playerId === picked ? "chip active" : "chip"}
            onClick={() => setPicked(p.playerId)}
          >
            {p.name}
          </button>
        ))}
      </div>
      {picked !== null && (
        <button
          class="primary wide"
          disabled={actions.busy}
          onClick={() => actions.run(() => actions.game.claim(picked))}
        >
          C'est moi, {name} !
        </button>
      )}
    </div>
  );
}
