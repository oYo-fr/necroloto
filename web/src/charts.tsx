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
  return (
    <section class="charts">
      <BarChart title="Gains" unit="👼" players={players} me={me} value={(p) => p.gains} tone="gold" />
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
