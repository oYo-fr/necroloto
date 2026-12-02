import { useEffect, useState } from "preact/hooks";
import type { GameResponse, Phase } from "../../src/shared/api";
import { api, errorMessage } from "./api";
import { fmtDate } from "./format";
import { MyBetsTab } from "./my-bets";
import { PeopleTab } from "./people";
import { RankingTab } from "./ranking";
import { haptic } from "./telegram";

export type Tab = "people" | "bets" | "ranking";

/** Runs an API call that returns the new game state, with busy flag and error message. */
export interface Actions {
  busy: boolean;
  run(call: () => Promise<GameResponse>): Promise<boolean>;
}

function phaseText(phase: Phase, year: number): string {
  switch (phase) {
    case "before":
      return `La partie ${year} commence le 1er janvier.`;
    case "launch":
      return `Lancement : ajoutez des People et pariez jusqu'au 15 janvier inclus.`;
    case "running":
      return `Partie en cours : paris figés depuis le 15 janvier.`;
    case "over":
      return `Partie terminée.`;
  }
}

export function App() {
  const [state, setState] = useState<GameResponse | null>(null);
  const [fatal, setFatal] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("people");

  useEffect(() => {
    api.game().then(setState, (err) => setFatal(errorMessage(err)));
  }, []);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(null), 4000);
    return () => clearTimeout(timer);
  }, [error]);

  const actions: Actions = {
    busy,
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

  if (fatal) return <div class="screen-message">{fatal}</div>;
  if (!state) return <div class="screen-message">Chargement…</div>;

  const { game } = state;
  return (
    <div class="app">
      <header class="header">
        <h1>
          Nécroloto {game.year}
          {game.chatTitle && <span class="chat"> · {game.chatTitle}</span>}
        </h1>
        <p class={`phase phase-${game.phase}`}>{phaseText(game.phase, game.year)}</p>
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

      <main>
        {tab === "people" && <PeopleTab state={state} actions={actions} />}
        {tab === "bets" && <MyBetsTab state={state} actions={actions} onBrowse={() => setTab("people")} />}
        {tab === "ranking" && <RankingTab state={state} />}
      </main>

      <footer class="footer">Âges et NecroScores au {fmtDate(game.refDate)}.</footer>
      {error && (
        <div class="toast" role="alert" onClick={() => setError(null)}>
          {error}
        </div>
      )}
    </div>
  );
}
