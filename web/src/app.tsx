import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { GameResponse, GamesResponse, RetroView } from "../../src/shared/api";
import { api, errorMessage, gameApi, linkedNewsId, type GameApi } from "./api";
import { AnnounceDeathButton } from "./announce-death";
import { ChartsTab } from "./charts";
import { Pages, usePager } from "./pager";
import { RetroSequence } from "./retro";
import { SettingsDialog } from "./settings";
import { YearPicker } from "./dropdown";
import { DeathPopup, deathSteps, type DeathStep } from "./death-popups";
import { MyBetsTab } from "./my-bets";
import { PeopleTab, type Filter } from "./people";
import { RankingTab } from "./ranking";
import { haptic, tg } from "./telegram";

export type Tab = "people" | "bets" | "ranking" | "charts";

/** API calls for the year shown, plus a runner that applies the new state or shows the error. */
export interface Actions {
  busy: boolean;
  game: GameApi;
  run(call: () => Promise<GameResponse>): Promise<boolean>;
}

const YEAR_KEY = "necroloto.year";

/** Under the title, for a year other than the current one: what that game is. */
function OtherYearText(props: { year: number; currentYear: number }) {
  const { year } = props;
  if (year < props.currentYear) {
    return (
      <>
        Partie {year} terminée. <i>Le passé, c'est le passé...</i>
      </>
    );
  }
  return <>Partie {year} en préparation : ajoutez des People et pariez jusqu'au 15 janvier {year} inclus.</>;
}

/** The tabs, left to right: id, the tab's emoji, and the title of its page. */
const TABS: [Tab, string, string][] = [
  ["ranking", "🏆", "Classement"],
  ["charts", "📊", "Graphiques"],
  ["bets", "🎯", "Mes paris"],
  ["people", "🌟", "Les peoples"],
];
const title = (id: Tab) => TABS.find(([t]) => t === id)![2];

export function App() {
  const [games, setGames] = useState<GamesResponse | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [state, setState] = useState<GameResponse | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("ranking");
  const game = useMemo(() => (year === null ? null : gameApi(year)), [year]);
  const [popups, setPopups] = useState<DeathStep[]>([]);
  /** Announcements already queued, so a state refresh does not queue them again. */
  const queued = useRef(new Set<number>());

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

  // Announces the deaths this member has not seen yet, once each, whatever the year shown.
  useEffect(() => {
    if (!state) return;
    const fresh = state.me.unseenDeaths.filter((n) => !queued.current.has(n.id));
    if (fresh.length === 0) return;
    fresh.forEach((n) => queued.current.add(n.id));
    setPopups((queue) => [...queue, ...deathSteps(fresh, state.me.id)]);
  }, [state]);

  // Opened from the button of a death announcement: show that death first, even if seen.
  const linkAsked = useRef(false);
  useEffect(() => {
    const id = linkedNewsId();
    if (!state || linkAsked.current || id === null) return;
    linkAsked.current = true;
    if (queued.current.has(id)) return;
    queued.current.add(id);
    api.deathNews(id).then((news) => setPopups((queue) => [...deathSteps([news], state.me.id), ...queue]), () => {});
  }, [state]);

  function closePopup() {
    const [step, ...rest] = popups;
    setPopups(rest);
    // The common window ends an announcement: remember it was seen.
    if (step?.kind === "common" && !step.replay) game?.markDeathsSeen([step.news.id]).catch(() => {});
  }

  /** From the ranking chart: the window of a People who died during the game. */
  function showDeath(personId: number) {
    game
      ?.personDeath(personId)
      .then((news) => setPopups((queue) => [{ kind: "common", news, replay: true }, ...queue]), (err) => setError(errorMessage(err)));
  }

  // In January, the review of the year just over, once, after any death announcement.
  const [retro, setRetro] = useState<RetroView | null>(null);
  const retroAsked = useRef(false);
  useEffect(() => {
    const year = state?.me.unseenRetro;
    if (!year || retroAsked.current) return;
    retroAsked.current = true;
    gameApi(year).retro().then(setRetro, () => {});
  }, [state]);

  function showRetro(year: number) {
    setSettings(false);
    gameApi(year).retro().then(setRetro, (err) => setError(errorMessage(err)));
  }

  function retroDone() {
    if (retro) gameApi(retro.year).markRetroSeen().catch(() => {});
    setRetro(null);
  }

  // The « Paramètres » entry of Telegram's ⋮ menu opens the settings window.
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    const open = () => setSettings(true);
    tg?.SettingsButton?.show();
    tg?.onEvent?.("settingsButtonClicked", open);
    return () => tg?.offEvent?.("settingsButtonClicked", open);
  }, []);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(timer);
  }, [error]);

  // The tabs are pages side by side, which a horizontal swipe anywhere drags.
  const tabIndex = TABS.findIndex(([id]) => id === tab);
  const showTab = (next: Tab) => setTab(next);
  const [peopleFilter, setPeopleFilter] = useState<Filter>(null);
  /** From the ranking's figures: the People list, filtered or not. */
  function showPeople(filter: Filter) {
    setPeopleFilter(filter);
    setTab("people");
  }
  const pager = usePager(TABS.length, tabIndex, (i) => setTab(TABS[i]![0]), popups.length === 0 && !retro);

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
    <div class="app" {...pager.handlers}>
      {/* No title: Telegram shows the app's name just above. */}
      <nav class="tabs">
        {TABS.map(([id, label, name]) => (
          <button
            key={id}
            class={`tab tab-${id}${tab === id ? " active" : ""}`}
            aria-label={name}
            title={name}
            onClick={() => showTab(id)}
          >
            {label}
          </button>
        ))}
        <YearPicker years={games.years} year={year!} currentYear={games.currentYear} onChange={setYear} />
      </nav>
      {state && state.game.year !== games.currentYear && (
        <p class={`phase phase-${state.game.phase}`}>
          <OtherYearText year={state.game.year} currentYear={games.currentYear} />
        </p>
      )}

      {!state ? (
        <div class="screen-message">Chargement…</div>
      ) : (
        <>
          <main>
            <Pages index={tabIndex} offset={pager.offset} viewport={pager.viewport}>
              <>
                <div class="page-title-row">
                  <h2 class="page-title">{title("ranking")}</h2>
                  {/* A finished year: its review can be watched again. */}
                  {state.game.year < games.currentYear && (
                    <button
                      class="chip review-button"
                      aria-label={`Revoir le bilan ${state.game.year}`}
                      title={`Revoir le bilan ${state.game.year}`}
                      onClick={() => showRetro(state.game.year)}
                    >
                      📼
                    </button>
                  )}
                </div>
                <RankingTab state={state} actions={actions} onShowPeople={showPeople} onShowDeath={showDeath} />
              </>
              <>
                <h2 class="page-title">{title("charts")}</h2>
                <ChartsTab state={state} />
              </>
              <>
                <h2 class="page-title">{title("bets")}</h2>
                <MyBetsTab state={state} actions={actions} onBrowse={() => showTab("people")} />
              </>
              <>
                <h2 class="page-title">{title("people")}</h2>
                <PeopleTab state={state} actions={actions} filter={peopleFilter} onFilter={setPeopleFilter} />
              </>
            </Pages>
          </main>
        </>
      )}
      {state && <AnnounceDeathButton actions={actions} />}
      {state && !popups[0] && retro && <RetroSequence retro={retro} meId={state.me.id} onDone={retroDone} />}
      {state && popups[0] && (
        <DeathPopup
          key={`${popups[0].kind}-${popups[0].news.id}`}
          step={popups[0]}
          meId={state.me.id}
          onClose={closePopup}
        />
      )}
      {settings && game && (
        <SettingsDialog
          onChecked={async () => setState(await game.load())}
          reviewYears={games.years.filter((y) => y < games.currentYear)}
          onReview={showRetro}
          onClose={() => setSettings(false)}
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
