import { useLayoutEffect, useRef } from "preact/hooks";
import type { GameResponse, PersonView } from "../../src/shared/api";
import { Avatar, PlayerAvatar } from "./avatar";
import { fmtPoints } from "./format";
import { tg } from "./telegram";

/** Categorical colours, in a fixed order (validated palette), for a dark and a light theme. */
const COLORS = {
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
};

const DAY_WIDTH = 1.6;
const PLOT_HEIGHT = 170;
/** Band above the plot where the dead's avatars stand, one row per lane. */
const MARKER = 24;
const LANE = 26;
const AXIS = 18;
const END_AVATAR = 20;
const RIGHT = END_AVATAR + 10;
const LEFT = 6;
const MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

const dayOfYear = (iso: string, year: number) =>
  Math.round((Date.UTC(year, Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) - Date.UTC(year, 0, 1)) / 86_400_000);

/** Ticks at round values from 0 to at least `max`. */
function ticks(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const out: number[] = [];
  for (let v = 0; v < max + step; v += step) out.push(v);
  return out;
}

/** Width of a rise before a death: about two weeks. */
const RISE = 24;

/**
 * Flat between deaths, then an S-shaped Bézier rise just before each one; horizontal
 * tangents at both ends, so the curve never overshoots the next value.
 */
function smoothPath(points: [number, number][]): string {
  let d = `M${points[0]![0]},${points[0]![1]}`;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]!;
    const [x1, y1] = points[i]!;
    if (y0 === y1) {
      d += ` L${x1},${y1}`;
      continue;
    }
    const start = Math.max(x0, x1 - RISE);
    const mid = (start + x1) / 2;
    d += ` L${start},${y0} C${mid},${y0} ${mid},${y1} ${x1},${y1}`;
  }
  return d;
}

/**
 * The race of the year: each player's gains over time, one smooth curve per player ending on
 * their avatar. Each death that paid someone stands above the plot (the dead's avatar and a
 * dotted line), and a dot on the curves of those it paid; both open the dead's window.
 */
export function RaceChart(props: { state: GameResponse; onShowDeath(personId: number): void }) {
  const { state, onShowDeath } = props;
  const scroller = useRef<HTMLDivElement>(null);
  const year = state.game.year;
  const days = dayOfYear(`${year}-12-31`, year) + 1;
  const lastDay = state.game.today < `${year}-01-01` ? 0 : Math.min(days - 1, dayOfYear(state.game.today, year));

  // Opens on today (or the year's end), at the right edge.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = LEFT + lastDay * DAY_WIDTH + RIGHT - el.clientWidth;
  }, [year, lastDay]);

  const players = state.ranking;
  if (players.length === 0 || state.game.today < `${year}-01-01`) return null;

  const palette = tg?.colorScheme === "light" ? COLORS.light : COLORS.dark;
  // The colour follows the player, not their place: same colour whatever the ranking.
  const colorOf = new Map(
    [...players].sort((a, b) => a.playerId - b.playerId).map((p, i) => [p.playerId, palette[i % palette.length]!]),
  );

  // Deaths that paid at least one player, in order.
  const deaths = state.people
    .filter(
      (p): p is PersonView & { deathDate: string } =>
        p.deadInGame && p.deathDate !== null && p.deathDate <= state.game.today,
    )
    .filter((p) => state.bets.some((b) => b.personId === p.id && b.gain > 0))
    .sort((a, b) => a.deathDate.localeCompare(b.deathDate) || a.name.localeCompare(b.name));

  const width = LEFT + days * DAY_WIDTH + RIGHT;
  const xOf = (day: number) => LEFT + day * DAY_WIDTH;

  // Avatars that would overlap go on another lane, higher up.
  const laneEnds: number[] = [];
  const markers = deaths.map((p) => {
    const x = xOf(dayOfYear(p.deathDate, year));
    let lane = laneEnds.findIndex((end) => x - end >= MARKER + 2);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = x;
    return { person: p, x, lane };
  });
  const lanes = Math.max(1, laneEnds.length);
  const top = lanes * LANE + 6;
  const height = top + PLOT_HEIGHT + AXIS;

  const totals = new Map(players.map((p) => [p.playerId, 0]));
  const series = new Map(players.map((p) => [p.playerId, [[xOf(0), 0]] as [number, number][]]));
  const dots: { playerId: number; personId: number; x: number; value: number }[] = [];
  for (const m of markers) {
    for (const b of state.bets.filter((b) => b.personId === m.person.id && b.gain > 0)) {
      const total = totals.get(b.playerId)! + b.gain;
      totals.set(b.playerId, total);
      series.get(b.playerId)!.push([m.x, total]);
      dots.push({ playerId: b.playerId, personId: m.person.id, x: m.x, value: total });
    }
  }
  const yTicks = ticks(Math.max(...totals.values()));
  const max = yTicks[yTicks.length - 1]! || 1;
  const yOf = (v: number) => top + PLOT_HEIGHT - (v / max) * PLOT_HEIGHT;
  const endX = xOf(lastDay);

  // Avatars at the end of the curves, pushed apart when values are close.
  const ends = players
    .map((p) => ({ player: p, y: yOf(totals.get(p.playerId)!) }))
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) ends[i]!.y = Math.max(ends[i]!.y, ends[i - 1]!.y + END_AVATAR + 2);
  const overflow = ends.length ? ends[ends.length - 1]!.y - (top + PLOT_HEIGHT) : 0;
  if (overflow > 0) for (const e of ends) e.y -= overflow;

  return (
    <figure class="chart race">
      <figcaption>La course de l'année</figcaption>
      <div class="race-body">
        <svg class="race-axis" width="34" height={height} aria-hidden="true">
          {yTicks.map((v) => (
            <text key={v} x="30" y={yOf(v) + 4} text-anchor="end">
              {fmtPoints(v)}
            </text>
          ))}
        </svg>
        <div class="race-scroll" ref={scroller}>
          <div class="race-canvas" style={{ width: `${width}px`, height: `${height}px` }}>
            <svg width={width} height={height} role="img" aria-label="Gains de chaque joueur au fil de l'année">
              {yTicks.map((v) => (
                <line key={v} class="race-grid" x1={xOf(0)} x2={xOf(days)} y1={yOf(v)} y2={yOf(v)} />
              ))}
              {MONTHS.map((name, m) => {
                const x = xOf(dayOfYear(`${year}-${String(m + 1).padStart(2, "0")}-01`, year));
                return (
                  <g key={name}>
                    <line class="race-grid" x1={x} x2={x} y1={top} y2={top + PLOT_HEIGHT} />
                    <text class="race-month" x={x + 3} y={height - 4}>
                      {name}
                    </text>
                  </g>
                );
              })}
              {markers.map((m) => (
                <line
                  key={m.person.id}
                  class="race-death-line"
                  x1={m.x}
                  x2={m.x}
                  y1={m.lane * LANE + MARKER + 2}
                  y2={top + PLOT_HEIGHT}
                />
              ))}
              {players.map((p) => {
                const points = [...series.get(p.playerId)!, [endX, totals.get(p.playerId)!] as [number, number]];
                return (
                  <path
                    key={p.playerId}
                    class={p.playerId === state.me.id ? "race-line me" : "race-line"}
                    d={smoothPath(points.map(([x, v]) => [x, yOf(v)]))}
                    stroke={colorOf.get(p.playerId)}
                  />
                );
              })}
              {dots.map((d) => (
                <g
                  key={`${d.playerId}-${d.personId}`}
                  class="race-dot"
                  onClick={() => onShowDeath(d.personId)}
                >
                  <circle class="race-hit" cx={d.x} cy={yOf(d.value)} r="12" />
                  <circle cx={d.x} cy={yOf(d.value)} r="4.5" fill={colorOf.get(d.playerId)} />
                </g>
              ))}
            </svg>
            {markers.map((m) => (
              <button
                key={m.person.id}
                class="race-marker"
                style={{ left: `${m.x - MARKER / 2}px`, top: `${m.lane * LANE}px` }}
                aria-label={m.person.name}
                title={m.person.name}
                onClick={() => onShowDeath(m.person.id)}
              >
                <Avatar name={m.person.name} image={m.person.wikiImage} dead />
              </button>
            ))}
            {ends.map((e) => (
              <div
                key={e.player.playerId}
                class="race-end"
                style={{
                  left: `${endX + 4}px`,
                  top: `${e.y - END_AVATAR / 2}px`,
                  borderColor: colorOf.get(e.player.playerId),
                }}
                title={e.player.name}
              >
                <PlayerAvatar playerId={e.player.playerId} name={e.player.name} />
              </div>
            ))}
          </div>
        </div>
      </div>
      <ul class="race-legend">
        {players.map((p) => (
          <li key={p.playerId}>
            <span class="race-swatch" style={{ background: colorOf.get(p.playerId) }} />
            {p.name}
          </li>
        ))}
      </ul>
    </figure>
  );
}
