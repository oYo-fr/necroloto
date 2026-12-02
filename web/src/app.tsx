import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { GameResponse, GamesResponse, Phase } from "../../src/shared/api";
import { api, errorMessage, gameApi, type GameApi } from "./api";
import { AnnounceDeathButton } from "./announce-death";
import { DeathPopup, deathSteps, type DeathStep } from "./death-popups";
import { fmtDate } from "./format";
import { MyBetsTab } from "./my-bets";
import { PeopleTab } from "./people";
import { RankingTab } from "./ranking";
import { haptic } from "./telegram";

export type Tab = "people" | "bets" | "ranking";

/** API calls for the year shown, plus a runner that applies the new state or shows the error. */
export interface Actions {
  busy: boolean;
  game: GameApi;
  run(call: () => Promise<GameResponse>): Promise<boolean>;
}

const YEAR_KEY = "necroloto.year";

function phaseText(phase: Phase, year: number): string {
  switch (phase) {
    case "before":
      return `Préparation : ajoutez des People et pariez jusqu'au 15 janvier ${year} inclus.`;
    case "launch":
      return `Lancement : ajoutez des People et pariez jusqu'au 15 janvier inclus.`;
    case "running":
      return `Partie en cours : paris figés depuis le 15 janvier.`;
    case "over":
      return `Partie terminée.`;
  }
}

export function App() {
  const [games, setGames] = useState<GamesResponse | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [state, setState] = useState<GameResponse | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("people");
  const game = useMemo(() => (year === null ? null : gameApi(year)), [year]);
  const [popups, setPopups] = useState<DeathStep[]>([]);
  /** Deaths already queued for announcement, so a state refresh does not queue them again. */
  const queued = useRef(new Set<string>());

  useEffect(() => {
    api.games().then((g) => {
      setGames(g);
      const saved = Number(localStorage.getItem(YEAR_KEY));
      setYear(g.years.includes(saved) ? saved : g.currentYear);
    }, (err) => setFatal(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (!game || year === null) return;
    setState(null);
    localStorage.setItem(YEAR_KEY, String(year));
    game.load().then(setState, (err) => setFatal(errorMessage(err)));
  }, [game]);

  // Announces the deaths this member has not seen yet, once per death.
  useEffect(() => {
    if (!state) return;
    const isNew = (key: string) => !queued.current.has(`${state.game.year}:${key}`);
    const fresh = state.me.unseenDeaths.filter((id) => isNew(`p${id}`));
    const freshExternal = state.me.unseenExternalDeaths.filter((id) => isNew(`x${id}`));
    if (fresh.length === 0 && freshExternal.length === 0) return;
    fresh.forEach((id) => queued.current.add(`${state.game.year}:p${id}`));
    freshExternal.forEach((id) => queued.current.add(`${state.game.year}:x${id}`));
    setPopups((queue) => [
      ...queue,
      ...deathSteps(state, fresh),
      ...freshExternal.map((deathId) => ({ kind: "external" as const, deathId })),
    ]);
  }, [state]);

  function closePopup() {
    const [step, ...rest] = popups;
    setPopups(rest);
    // The last window of a death's announcement: remember it was seen.
    if (step?.kind === "death") game?.markDeathsSeen({ personIds: [step.personId] }).catch(() => {});
    if (step?.kind === "external") game?.markDeathsSeen({ externalIds: [step.deathId] }).catch(() => {});
  }

  /**
   * After the candle button, shows a death outside the list as the group sees it. A death in
   * the list comes back in `unseenDeaths`, and is shown like any other.
   */
  function announced(next: GameResponse, wikiUrl: string) {
    const death = next.externalDeaths.find((d) => d.wikiUrl === wikiUrl);
    if (death) setPopups((queue) => [...queue, { kind: "external", deathId: death.id }]);
  }

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(timer);
  }, [error]);

  if (fatal) return <div class="screen-message">{fatal}</div>;
  if (!games || !game) return <div class="screen-message">Chargement…</div>;

  const actions: Actions = {
    busy,
    game,
    async run(call) {
      setBusy(true);
      try {
        setState(await call());
        setError(null);
        haptic("success");
        return true;
      } catch (err) {
        setError(errorMessage(err));
        haptic("error");
        return false;
      } finally {
        setBusy(false);
      }
    },
  };

  return (
    <div class="app">
      <header class="header">
        <div class="title-row">
          <h1>Nécroloto</h1>
          <div class="years">
            {[...games.years].reverse().map((y) => (
              <button key={y} class={y === year ? "chip active" : "chip"} onClick={() => setYear(y)}>
                {y}
              </button>
            ))}
          </div>
        </div>
        {state && (
          <p class={`phase phase-${state.game.phase}`}>
            {state.game.chatTitle && <span class="chat">{state.game.chatTitle} · </span>}
            {phaseText(state.game.phase, state.game.year)}
          </p>
        )}
      </header>

      <nav class="tabs">
        {(
          [
            ["people", "People"],
            ["bets", "Mes paris"],
            ["ranking", "Classement"],
          ] as const
        ).map(([id, label]) => (
          <button key={id} class={tab === id ? "tab active" : "tab"} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      {!state ? (
        <div class="screen-message">Chargement…</div>
      ) : (
        <>
          <main>
            {tab === "people" && <PeopleTab state={state} actions={actions} />}
            {tab === "bets" && <MyBetsTab state={state} actions={actions} onBrowse={() => setTab("people")} />}
            {tab === "ranking" && <RankingTab state={state} actions={actions} />}
          </main>
          <footer class="footer">Âges et NecroScores au {fmtDate(state.game.refDate)}.</footer>
        </>
      )}
      {state && <AnnounceDeathButton actions={actions} onAnnounced={announced} />}
      {state && popups[0] && (
        <DeathPopup
          key={`${popups[0].kind}-${popups[0].kind === "external" ? popups[0].deathId : popups[0].personId}-${popups.length}`}
          state={state}
          step={popups[0]}
          onClose={closePopup}
        />
      )}
      {error && (
        <div class="toast" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
    </div>
  );
}
