import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { GameResponse, GamesResponse } from "../../src/shared/api";
import { api, errorMessage, gameApi, type GameApi } from "./api";
import { AnnounceDeathButton } from "./announce-death";
import { YearPicker } from "./year-picker";
import { DeathPopup, deathSteps, type DeathStep } from "./death-popups";
import { fmtDate } from "./format";
import { MyBetsTab } from "./my-bets";
import { PeopleTab } from "./people";
import { RankingTab } from "./ranking";
import { haptic, tg } from "./telegram";

export type Tab = "people" | "bets" | "ranking";

/** API calls for the year shown, plus a runner that applies the new state or shows the error. */
export interface Actions {
  busy: boolean;
  game: GameApi;
  run(call: () => Promise<GameResponse>): Promise<boolean>;
}

const YEAR_KEY = "necroloto.year";

/** Under the title, for a year other than the current one: what that game is. */
function otherYearText(year: number, currentYear: number): string {
  return year < currentYear
    ? `Partie ${year} terminée.`
    : `Partie ${year} en préparation : ajoutez des People et pariez jusqu'au 15 janvier ${year} inclus.`;
}

const TABS: [Tab, string][] = [
  ["people", "People"],
  ["bets", "Mes paris"],
  ["ranking", "Classement"],
];

export function App() {
  const [games, setGames] = useState<GamesResponse | null>(null);
  const [year, setYear] = useState<number | null>(null);
  const [state, setState] = useState<GameResponse | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Short information at the bottom of the screen (not an error). */
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("people");
  /** Side the shown tab slides in from, after a tab change. */
  const [slide, setSlide] = useState<"left" | "right" | null>(null);
  const swipe = useRef<{ x: number; y: number; at: number } | null>(null);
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

  function closePopup() {
    const [step, ...rest] = popups;
    setPopups(rest);
    // The common window ends an announcement: remember it was seen.
    if (step?.kind === "common") game?.markDeathsSeen([step.news.id]).catch(() => {});
  }

  // The « Paramètres » entry of Telegram's ⋮ menu runs the death check now, then reloads.
  const checkNow = useRef<() => void>(() => {});
  checkNow.current = async () => {
    if (!game) return;
    setNotice("Vérification en cours…");
    try {
      const { ran, deaths } = await api.check();
      setState(await game.load());
      setNotice(
        !ran
          ? "Vérification déjà faite il y a moins d'une minute."
          : deaths === 0
            ? "Vérification faite : aucun nouveau décès."
            : `Vérification faite : ${deaths} décès annoncé${deaths > 1 ? "s" : ""}.`,
      );
    } catch (err) {
      setNotice(null);
      setError(errorMessage(err));
    }
  };
  useEffect(() => {
    const handler = () => checkNow.current();
    tg?.SettingsButton?.show();
    tg?.onEvent?.("settingsButtonClicked", handler);
    return () => tg?.offEvent?.("settingsButtonClicked", handler);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(timer);
  }, [error]);

  /** Shows a tab, sliding in from the side it is on. */
  function showTab(next: Tab) {
    const from = TABS.findIndex(([id]) => id === tab);
    const to = TABS.findIndex(([id]) => id === next);
    if (to === from) return;
    setSlide(to > from ? "left" : "right");
    setTab(next);
  }

  // A horizontal swipe anywhere moves to the next or previous tab.
  function swipeStart(e: TouchEvent) {
    const t = e.touches[0]!;
    swipe.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null;
  }
  function swipeEnd(e: TouchEvent) {
    const start = swipe.current;
    swipe.current = null;
    // Not over a window, a form field, or a horizontally scrolling element.
    const target = e.target as HTMLElement;
    if (!start || popups.length > 0 || target.closest(".popup-overlay, .zoom, input, textarea, .year-picker")) return;
    const t = e.changedTouches[0]!;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 1.5 * Math.abs(dy) || Date.now() - start.at > 800) return;
    const index = TABS.findIndex(([id]) => id === tab) + (dx < 0 ? 1 : -1);
    if (index >= 0 && index < TABS.length) showTab(TABS[index]![0]);
  }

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
    <div class="app" onTouchStart={swipeStart} onTouchEnd={swipeEnd}>
      <header class="header">
        <div class="title-row">
          <h1>Nécroloto</h1>
          <YearPicker years={games.years} year={year!} currentYear={games.currentYear} onChange={setYear} />
        </div>
        {state && state.game.year !== games.currentYear && (
          <p class={`phase phase-${state.game.phase}`}>{otherYearText(state.game.year, games.currentYear)}</p>
        )}
      </header>

      <nav class="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} class={tab === id ? "tab active" : "tab"} onClick={() => showTab(id)}>
            {label}
          </button>
        ))}
      </nav>

      {!state ? (
        <div class="screen-message">Chargement…</div>
      ) : (
        <>
          <main key={tab} class={slide ? `slide-${slide}` : undefined}>
            {tab === "people" && <PeopleTab state={state} actions={actions} />}
            {tab === "bets" && <MyBetsTab state={state} actions={actions} onBrowse={() => showTab("people")} />}
            {tab === "ranking" && <RankingTab state={state} actions={actions} />}
          </main>
          <footer class="footer">Âges et NecroScores au {fmtDate(state.game.refDate)}.</footer>
        </>
      )}
      {state && <AnnounceDeathButton actions={actions} />}
      {state && popups[0] && (
        <DeathPopup
          key={`${popups[0].kind}-${popups[0].news.id}`}
          step={popups[0]}
          meId={state.me.id}
          onClose={closePopup}
        />
      )}
      {notice && !error && (
        <div class="toast info" role="status" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
      {error && (
        <div class="toast" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
    </div>
  );
}
