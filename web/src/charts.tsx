import type { GameResponse, PlayerView } from "../../src/shared/api";
import { fmtPoints } from "./format";

/**
 * The spreadsheet's charts, one measure per chart: players in ranking order, as horizontal
 * bars (names stay readable on a phone), with each value written on the right.
 */
export function ChartsTab(props: { state: GameResponse }) {
  const { state } = props;
  const players = state.ranking;
  if (players.length === 0) return <p class="empty">Pas encore de paris : rien à tracer.</p>;
  const me = state.me.id;
  const budget = state.game.budget;
  return (
    <section class="charts">
      <BarChart title="Gains" unit="👼" players={players} me={me} value={(p) => p.gains} tone="gold" />
      <StakeChart players={players} me={me} budget={budget} />
      <BarChart title="Nombre de paris" players={players} me={me} value={(p) => p.betCount} />
      <BarChart title="NecroScores" players={players} me={me} value={(p) => p.necroScores} />
      <BarChart title="Mise moyenne" unit="💀" players={players} me={me} value={(p) => p.avgStake} />
      <BarChart title="NecroScore moyen" players={players} me={me} value={(p) => p.avgNecroScore} />
    </section>
  );
}

function BarChart(props: {
  title: string;
  unit?: string;
  players: PlayerView[];
  me: number;
  value(p: PlayerView): number;
  tone?: "gold";
}) {
  const max = Math.max(...props.players.map(props.value), 0) || 1;
  const label = (p: PlayerView) => `${fmtPoints(props.value(p))}${props.unit ? ` ${props.unit}` : ""}`;
  return (
    <figure class="chart">
      <figcaption>{props.title}</figcaption>
      {props.players.map((p) => (
        <div key={p.playerId} class={p.playerId === props.me ? "bar-row me" : "bar-row"}>
          <span class="bar-name">{p.name}</span>
          <span class="bar-track" role="img" aria-label={`${p.name} : ${label(p)}`}>
            <span class="bar-area">
              <span
                class={props.tone === "gold" ? "bar gold" : "bar"}
                style={{ width: `${(props.value(p) / max) * 100}%` }}
              />
            </span>
            <span class="bar-value">{label(p)}</span>
          </span>
        </div>
      ))}
    </figure>
  );
}

/** Stakes and what is left of the budget, stacked: the bar is the whole budget. */
function StakeChart(props: { players: PlayerView[]; me: number; budget: number }) {
  // Old games allowed staking won tokens again: a player may have staked more than the budget.
  const max = Math.max(props.budget, ...props.players.map((p) => p.stake));
  return (
    <figure class="chart">
      <figcaption>
        Mises
        <span class="legend-items">
          <span class="legend-item">
            <span class="swatch staked" /> misé
          </span>
          <span class="legend-item">
            <span class="swatch left" /> disponible
          </span>
        </span>
      </figcaption>
      {props.players.map((p) => {
        const left = Math.max(0, props.budget - p.stake);
        return (
          <div key={p.playerId} class={p.playerId === props.me ? "bar-row me" : "bar-row"}>
            <span class="bar-name">{p.name}</span>
            <span
              class="bar-track"
              role="img"
              aria-label={`${p.name} : ${fmtPoints(p.stake)} 💀 misés, ${fmtPoints(left)} disponibles`}
            >
              <span class="bar-area">
                <span class="bar stack staked" style={{ width: `${(p.stake / max) * 100}%` }} />
                {left > 0 && <span class="bar stack left" style={{ width: `${(left / max) * 100}%` }} />}
              </span>
              <span class="bar-value">
                {fmtPoints(p.stake)} / {props.budget} 💀
              </span>
            </span>
          </div>
        );
      })}
    </figure>
  );
}
