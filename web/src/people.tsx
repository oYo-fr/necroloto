import { useState } from "preact/hooks";
import type { GameResponse, PersonView } from "../../src/shared/api";
import type { Actions } from "./app";
import { api, errorMessage, type PersonForm } from "./api";
import { fmtDate, fmtOdds, fmtPoints } from "./format";
import { available, StakeStepper } from "./stake";
import { Avatar } from "./avatar";
import { openLink } from "./telegram";

type Sort = "name" | "score" | "bets";
/** Only the People alive, or only the dead; null for all. */
type Filter = "alive" | "dead" | null;

const FILTERS: [Exclude<Filter, null>, string, string][] = [
  ["alive", "💓", "Seulement les vivants"],
  ["dead", "🪦", "Seulement les morts"],
];

export function PeopleTab({ state, actions }: { state: GameResponse; actions: Actions }) {
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<Sort>("name");
  const [filter, setFilter] = useState<Filter>(null);
  const open = state.game.open;

  // Pressing the active filter shows everybody again; the other one replaces it.
  const toggle = (f: Exclude<Filter, null>) => setFilter(filter === f ? null : f);
  const shown = state.people.filter((p) => filter === null || (filter === "dead") === (p.deathDate !== null));
  const people = shown.sort((a, b) =>
    sort === "score"
      ? b.necroScore - a.necroScore
      : sort === "bets"
        ? b.betCount - a.betCount
        : a.name.localeCompare(b.name, "fr"),
  );

  return (
    <section>
      {open && (
        <div class="budget-line">
          Disponible : <b>{available(state)}</b> / {state.game.budget} 💀
        </div>
      )}
      {open &&
        (adding ? (
          <PersonEditor
            actions={actions}
            onDone={() => setAdding(false)}
            save={(form) => actions.game.addPerson(form)}
            submitLabel="Ajouter"
          />
        ) : (
          <button class="primary wide" onClick={() => setAdding(true)}>
            ＋ Ajouter un People
          </button>
        ))}

      {state.people.length > 0 && (
        <div class="sort">
          <span class="legend" role="img" aria-label="Trier" title="Trier">
            ↕️
          </span>
          {(
            [
              ["name", "Nom"],
              ["score", "NecroScore"],
              ["bets", "Paris"],
            ] as const
          ).map(([id, label]) => (
            <button key={id} class={sort === id ? "chip active" : "chip"} onClick={() => setSort(id)}>
              {label}
            </button>
          ))}
          <span class="filters">
            {/* There is no funnel emoji: a small drawn one. */}
            <svg class="legend funnel" role="img" aria-label="Filtrer" viewBox="0 0 24 24" width="18" height="18">
              <title>Filtrer</title>
              <path d="M3 4h18l-7 8.5V19l-4 2v-8.5z" fill="currentColor" />
            </svg>
            {FILTERS.map(([id, emoji, label]) => (
              <button
                key={id}
                class={filter === id ? "chip filter active" : "chip filter"}
                aria-pressed={filter === id}
                aria-label={label}
                title={label}
                onClick={() => toggle(id)}
              >
                {emoji}
              </button>
            ))}
          </span>
        </div>
      )}

      {state.people.length > 0 && people.length === 0 && (
        <p class="empty">{filter === "dead" ? "Aucun mort pour l'instant." : "Plus aucun vivant !"}</p>
      )}
      {state.people.length === 0 && (
        <p class="empty">
          {open ? "Aucun People pour l'instant : ajoutez le premier !" : "Aucun People dans cette partie."}
        </p>
      )}
      {people.map((p) => (
        <PersonCard key={p.id} person={p} state={state} actions={actions} />
      ))}
    </section>
  );
}

function PersonCard({ person, state, actions }: { person: PersonView; state: GameResponse; actions: Actions }) {
  const [mode, setMode] = useState<"view" | "edit">("view");
  const { open } = state.game;
  const dead = !!person.deathDate;
  const bets = state.bets.filter((b) => b.personId === person.id).sort((a, b) => b.stake - a.stake);

  return (
    <article class={dead ? "card person dead" : "card person"}>
      <Avatar name={person.name} image={person.wikiImage} dead={dead} />
      <div class="person-body">
      <div class="card-head">
        <h2>
          {person.wikiUrl ? (
            <a href={person.wikiUrl} onClick={(e) => (e.preventDefault(), openLink(person.wikiUrl!))}>
              {person.name}
            </a>
          ) : (
            person.name
          )}
        </h2>
        {open && !dead && <StakeStepper state={state} personId={person.id} actions={actions} />}
      </div>
      <p class="meta">
        {person.age} ans · NecroScore <b>{person.necroScore}</b> · cote <b>{fmtOdds(person.odds)}</b>
      </p>
      {dead && <p class="death">✝ Décédé le {fmtDate(person.deathDate!)}</p>}
      {bets.length > 0 ? (
        <p class="bettors">
          {bets.map((b) => (
            <span key={b.playerId} class={b.playerId === state.me.id ? "bettor me" : "bettor"}>
              {b.playerName} <b>{b.stake}</b>
              {b.gain > 0 && <> → +{fmtPoints(b.gain)} 👼</>}
            </span>
          ))}
        </p>
      ) : (
        <p class="hint">Aucun pari</p>
      )}

      {!dead && open && mode === "view" && (
        <div class="card-actions">
          <button class="link" onClick={() => setMode("edit")}>
            Modifier
          </button>
        </div>
      )}
      </div>
      {mode === "edit" && (
        <PersonEditor
          initial={person}
          actions={actions}
          onDone={() => setMode("view")}
          save={(form) => actions.game.editPerson(person.id, form)}
          submitLabel="Enregistrer"
        />
      )}
    </article>
  );
}

function PersonEditor(props: {
  initial?: PersonView;
  actions: Actions;
  save(form: PersonForm): Promise<GameResponse>;
  onDone(): void;
  submitLabel: string;
}) {
  const { initial, actions } = props;
  const [form, setForm] = useState<PersonForm>({
    name: initial?.name ?? "",
    birthDate: initial?.birthDate ?? "",
    wikiUrl: initial?.wikiUrl ?? "",
  });
  const [lookup, setLookup] = useState<{ busy: boolean; message?: string }>({ busy: false });
  const update = (patch: Partial<PersonForm>) => setForm({ ...form, ...patch });

  async function fillFromWikipedia() {
    setLookup({ busy: true });
    try {
      const found = await api.lookup(form.wikiUrl.trim());
      setForm({
        ...form,
        name: form.name || found.name || "",
        birthDate: found.birthDate ?? form.birthDate,
      });
      setLookup({
        busy: false,
        message: found.deathDate
          ? `Ce People est décédé le ${fmtDate(found.deathDate)} : il ne peut pas être ajouté.`
          : found.birthDate
            ? undefined
            : "Date de naissance introuvable sur Wikidata.",
      });
    } catch (err) {
      setLookup({ busy: false, message: errorMessage(err) });
    }
  }

  async function submit(e: Event) {
    e.preventDefault();
    if (await actions.run(() => props.save(form))) props.onDone();
  }

  return (
    <form class="editor" onSubmit={submit}>
      <label>
        Lien Wikipédia
        <div class="row">
          <input
            type="url"
            inputMode="url"
            placeholder="https://fr.wikipedia.org/wiki/…"
            value={form.wikiUrl}
            onInput={(e) => update({ wikiUrl: e.currentTarget.value })}
          />
          <button type="button" disabled={!form.wikiUrl.trim() || lookup.busy} onClick={fillFromWikipedia}>
            {lookup.busy ? "…" : "Remplir"}
          </button>
        </div>
      </label>
      {lookup.message && <p class="hint">{lookup.message}</p>}
      <label>
        Nom
        <input required maxLength={100} value={form.name} onInput={(e) => update({ name: e.currentTarget.value })} />
      </label>
      <label>
        Date de naissance
        <input
          type="date"
          required
          value={form.birthDate}
          onInput={(e) => update({ birthDate: e.currentTarget.value })}
        />
      </label>
      <div class="row end">
        <button type="button" class="link" onClick={props.onDone}>
          Annuler
        </button>
        <button type="submit" class="primary" disabled={actions.busy}>
          {props.submitLabel}
        </button>
      </div>
    </form>
  );
}
