import { useState } from "preact/hooks";
import type { GameResponse } from "../../src/shared/api";
import { ApiError } from "./api";
import type { Actions } from "./app";

/**
 * Round button with a candle, bottom right: announces a death from a Wikipedia page, of
 * someone outside the list or in it (then like "Signaler le décès").
 */
export function AnnounceDeathButton(props: { actions: Actions; onAnnounced(state: GameResponse, wikiUrl: string): void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button class="fab" aria-label="Annoncer un décès" title="Annoncer un décès" onClick={() => setOpen(true)}>
        🕯️
      </button>
      {open && (
        <AnnounceDeathDialog
          actions={props.actions}
          onClose={() => setOpen(false)}
          onAnnounced={(state, wikiUrl) => {
            setOpen(false);
            props.onAnnounced(state, wikiUrl);
          }}
        />
      )}
    </>
  );
}

function AnnounceDeathDialog(props: { actions: Actions; onClose(): void; onAnnounced(state: GameResponse, wikiUrl: string): void }) {
  const { actions } = props;
  const [wikiUrl, setWikiUrl] = useState("");
  const [deathDate, setDeathDate] = useState("");
  // Asked only when Wikidata does not know the death yet.
  const [needDate, setNeedDate] = useState(false);

  async function submit(e: Event) {
    e.preventDefault();
    let state: GameResponse | null = null;
    await actions.run(async () => {
      try {
        state = await actions.game.announceDeath(wikiUrl.trim(), needDate ? deathDate : undefined);
        return state;
      } catch (err) {
        if (err instanceof ApiError && err.code === "death_date_needed") setNeedDate(true);
        throw err;
      }
    });
    if (state) props.onAnnounced(state, wikiUrl.trim());
  }

  return (
    <div class="popup-overlay" onClick={props.onClose}>
      <div class="popup notice" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="candle" aria-hidden="true">
          🕯️
        </div>
        <h2>Annoncer un décès</h2>
        <p class="hint">Le groupe sera prévenu. Pour une People de la liste, c'est comme « Signaler le décès ».</p>
        <form class="editor" onSubmit={submit}>
          <label>
            Page Wikipédia
            <input
              type="url"
              inputMode="url"
              required
              placeholder="https://fr.wikipedia.org/wiki/…"
              value={wikiUrl}
              onInput={(e) => setWikiUrl(e.currentTarget.value)}
            />
          </label>
          {needDate && (
            <label>
              Date du décès
              <input type="date" required value={deathDate} onInput={(e) => setDeathDate(e.currentTarget.value)} />
            </label>
          )}
          <div class="row end">
            <button type="button" class="link" onClick={props.onClose}>
              Annuler
            </button>
            <button type="submit" class="primary" disabled={actions.busy || !wikiUrl.trim()}>
              {actions.busy ? "Envoi…" : "Envoyer"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
