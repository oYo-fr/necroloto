import { useState } from "preact/hooks";
import type { Actions } from "./app";

/**
 * Round button with a candle, bottom right: announces a death from a Wikipedia page, once
 * Wikidata knows it, whether the person is in the group's lists or not.
 */
export function AnnounceDeathButton(props: { actions: Actions }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button class="fab" aria-label="Annoncer un décès" title="Annoncer un décès" onClick={() => setOpen(true)}>
        🕯️
      </button>
      {open && <AnnounceDeathDialog actions={props.actions} onClose={() => setOpen(false)} />}
    </>
  );
}

function AnnounceDeathDialog(props: { actions: Actions; onClose(): void }) {
  const { actions } = props;
  const [wikiUrl, setWikiUrl] = useState("");

  async function submit(e: Event) {
    e.preventDefault();
    // The announcement comes back with the new state, and its windows open like any other.
    if (await actions.run(() => actions.game.announceDeath(wikiUrl.trim()))) props.onClose();
  }

  return (
    <div class="popup-overlay" onClick={props.onClose}>
      <div class="popup notice" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div class="candle" aria-hidden="true">
          🕯️
        </div>
        <h2>Annoncer un décès</h2>
        <p class="hint">Le décès doit être confirmé par Wikidata. Le groupe sera prévenu.</p>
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
