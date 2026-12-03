import { useState } from "preact/hooks";
import { isImportedPlayer, type GameResponse } from "../../src/shared/api";
import type { Actions } from "./app";
import { PlayerAvatar } from "./avatar";
import { ClaimBanner } from "./claim";
import { fmtOdds, fmtPoints, plural } from "./format";

const medals = ["🥇", "🥈", "🥉"];

export function RankingTab({ state, actions }: { state: GameResponse; actions: Actions }) {
  const [open, setOpen] = useState<number | null>(null);
  const people = new Map(state.people.map((p) => [p.id, p]));
  const deaths = state.people.filter((p) => p.deadInGame).length;

  return (
    <section>
      <ClaimBanner state={state} actions={actions} />
      <div class="stats">
        <Stat label="Joueurs" value={state.ranking.length} />
        <Stat label="People" value={state.people.length} />
        <Stat label="Décès" value={deaths} />
      </div>

      {state.ranking.length === 0 && <p class="empty">Personne n'a encore parié.</p>}
      {state.ranking.map((player, i) => {
        const bets = state.bets.filter((b) => b.playerId === player.playerId).sort((a, b) => b.value - a.value);
        const expanded = open === player.playerId;
        return (
          <article
            key={player.playerId}
            class={player.playerId === state.me.id ? "card person player me" : "card person player"}
            onClick={() => setOpen(expanded ? null : player.playerId)}
          >
            <PlayerAvatar playerId={player.playerId} name={player.name} />
            <div class="person-body">
            <div class="card-head">
              <h2>
                <span class="rank">{medals[i] ?? `${i + 1}.`}</span> {player.name}
                {isImportedPlayer(player.playerId) && <span class="imported"> · importé</span>}
              </h2>
              <span class="gains">{fmtPoints(player.gains)} 👼</span>
            </div>
            <p class="meta">
              {plural(player.betCount, "pari", "paris")} · misé {player.stake} 💀 · mise moy.{" "}
              {fmtPoints(player.avgStake)} · NecroScore moy. {fmtPoints(player.avgNecroScore)}
            </p>
            </div>
            {expanded && (
              <ul class="player-bets">
                {bets.map((b) => {
                  const person = people.get(b.personId)!;
                  return (
                    <li key={b.personId} class={person.deathDate ? "dead" : undefined}>
                      <span>
                        {person.deathDate && "✝ "}
                        {person.name}
                      </span>
                      <span class="hint">
                        {b.stake} × {b.necroScore} × {fmtOdds(b.odds)} = {fmtPoints(b.value)} 👼
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </article>
        );
      })}
    </section>
  );
}

function Stat(props: { label: string; value: number }) {
  return (
    <div class="stat">
      <span class="stat-value">{props.value}</span>
      <span class="stat-label">{props.label}</span>
    </div>
  );
}
