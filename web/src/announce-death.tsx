import { useState } from "preact/hooks";
import type { DeathPreview, WikiCandidate } from "../../src/shared/api";
import { api, errorMessage } from "./api";
import type { Actions } from "./app";
import { Avatar, thumbnail } from "./avatar";
import { fmtDate } from "./format";
import { Portrait } from "./portrait";
import { openLink } from "./telegram";

/**
 * Round button with a candle, bottom right: announces a death, once Wikidata knows it,
 * whether the person is in the group's lists or not.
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

type Step =
  | { kind: "search" }
  | { kind: "choose"; results: WikiCandidate[] }
  | { kind: "preview"; person: DeathPreview; results: WikiCandidate[] | null };

/**
 * A name or a Wikipedia link; for a name, the matching articles to choose from; then the
 * person as the announcement will show them, and the button to announce.
 */
function AnnounceDeathDialog(props: { actions: Actions; onClose(): void }) {
  const { actions } = props;
  const [query, setQuery] = useState("");
  const [step, setStep] = useState<Step>({ kind: "search" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load<T>(call: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    setMessage(null);
    try {
      return await call();
    } catch (err) {
      setMessage(errorMessage(err));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function search(e: Event) {
    e.preventDefault();
    const found = await load(() => api.search(query.trim()));
    if (!found) return;
    if (found.results.length === 0) return setMessage("Aucun article Wikipédia trouvé.");
    if (found.results.length === 1) return show(found.results[0]!.url, null);
    setStep({ kind: "choose", results: found.results });
  }

  async function show(url: string, results: WikiCandidate[] | null) {
    const person = await load(() => api.preview(url));
    if (person) setStep({ kind: "preview", person, results });
  }

  async function announce(imageUrl: string | null) {
    if (step.kind !== "preview") return;
    const url = step.person.url;
    if (await actions.run(() => actions.game.announceDeath(url, imageUrl ?? undefined))) props.onClose();
  }

  return (
    <div class="popup-overlay" onClick={props.onClose}>
      <div
        class={step.kind === "preview" ? "popup notice announce with-photo" : "popup notice announce"}
        role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {step.kind === "preview" ? (
          <Preview
            person={step.person}
            busy={actions.busy}
            onBack={() => setStep(step.results ? { kind: "choose", results: step.results } : { kind: "search" })}
            onAnnounce={announce}
          />
        ) : (
          <>
            <div class="candle" aria-hidden="true">
              🕯️
            </div>
            <h2>Annoncer un décès</h2>
            <form class="editor" onSubmit={search}>
              <label>
                Nom ou lien Wikipédia
                <div class="row">
                  <input
                    required
                    placeholder="Jean Dupont, ou https://fr.wikipedia.org/wiki/…"
                    value={query}
                    onInput={(e) => setQuery(e.currentTarget.value)}
                  />
                  <button type="submit" disabled={busy || !query.trim()}>
                    {busy ? "…" : "Chercher"}
                  </button>
                </div>
              </label>
            </form>
            {message && <p class="hint">{message}</p>}
            {step.kind === "choose" && (
              <div class="notice-body">
                <p class="hint">Plusieurs articles correspondent : lequel ?</p>
                <ul class="candidates">
                  {step.results.map((r) => (
                    <li key={r.url}>
                      <button disabled={busy} onClick={() => show(r.url, step.results)}>
                        {r.image ? (
                          <div class="avatar small">
                            <img src={thumbnail(r.image, 120)} alt="" loading="lazy" />
                          </div>
                        ) : (
                          <div class="small-avatar">
                            <Avatar name={r.title} image={null} />
                          </div>
                        )}
                        <span>
                          <b>{r.title}</b>
                          {r.description && <small>{r.description}</small>}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <button class="link close" onClick={props.onClose}>
              Annuler
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** The person as the announcement will show them; a picture can be given if the article has none. */
function Preview(props: {
  person: DeathPreview;
  busy: boolean;
  onBack(): void;
  onAnnounce(imageUrl: string | null): void;
}) {
  const { person } = props;
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [broken, setBroken] = useState(false);
  const age = person.birthDate && person.deathDate ? ageAt(person.birthDate, person.deathDate) : null;
  // A picture given by hand replaces the article's.
  const image = imageUrl ?? (broken ? null : person.image);

  function useDraft(e: Event) {
    e.preventDefault();
    setBroken(false);
    setImageUrl(draft.trim() || null);
    setEditing(false);
  }

  return (
    <>
      {image ? (
        <Portrait src={image} alt={person.name} onError={() => (imageUrl ? setImageUrl(null) : setBroken(true))} />
      ) : (
        <div class="portrait">
          <button class="portrait-photo" aria-label="Donner une photo" onClick={() => setEditing(true)}>
            <Avatar name={person.name} image={null} />
          </button>
          <span class="portrait-candle" aria-hidden="true">
            🕯️
          </span>
        </div>
      )}
      {!editing && (
        <p class="hint">
          <button class="link" onClick={() => setEditing(true)}>
            {image ? "Changer la photo" : "Pas de photo sur Wikipédia : en donner une"}
          </button>
        </p>
      )}
      {editing && (
        <form class="editor" onSubmit={useDraft}>
          <label>
            Lien de l'image (https://…)
            <div class="row">
              <input type="url" inputMode="url" value={draft} onInput={(e) => setDraft(e.currentTarget.value)} />
              <button type="submit">OK</button>
            </div>
          </label>
        </form>
      )}
      <h2>{person.name}</h2>
      <p class="hint">
        {person.deathDate
          ? `Décès le ${fmtDate(person.deathDate)}${age !== null ? `, à ${age} ans` : ""}.`
          : "Wikidata ne connaît pas (encore) de décès."}
      </p>
      <div class="notice-body">
        {person.intro && <p class="intro">{person.intro}</p>}
        <p class="wiki-link">
          <a
            href={person.url}
            onClick={(e) => {
              e.preventDefault();
              openLink(person.url);
            }}
          >
            Wikipédia ↗
          </a>
        </p>
      </div>
      <button class="primary" disabled={props.busy || !person.deathDate} onClick={() => props.onAnnounce(imageUrl)}>
        {props.busy ? "Envoi…" : "Annoncer le décès"}
      </button>
      <button class="link close" onClick={props.onBack}>
        ‹ Retour
      </button>
    </>
  );
}

function ageAt(birth: string, on: string): number {
  const age = Number(on.slice(0, 4)) - Number(birth.slice(0, 4));
  return on.slice(5) < birth.slice(5) ? age - 1 : age;
}
