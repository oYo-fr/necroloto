import { useState } from "preact/hooks";
import type { GameResponse, PersonView, WikiCandidate } from "../../src/shared/api";
import type { Actions } from "./app";
import { api, errorMessage, type PersonForm } from "./api";
import { WikiCandidates } from "./wiki-candidates";
import { fmtDate, fmtDateTime, fmtOdds, fmtPoints } from "./format";
import { available, StakeStepper } from "./stake";
import { Avatar } from "./avatar";
import { Codicon } from "./codicon";
import { Dropdown } from "./dropdown";
import { PersonDialog } from "./person-dialog";

type Sort = "death" | "name" | "score" | "bets";

const SORTS: [Sort, string][] = [
  ["death", "Décès récents"],
  ["name", "Nom"],
  ["score", "NecroScore"],
  ["bets", "Paris"],
];
/** Only the People alive, or only the dead; null for all. */
export type Filter = "alive" | "dead" | null;

const FILTERS: [Exclude<Filter, null>, string, string][] = [
  ["alive", "💓", "Seulement les vivants"],
  ["dead", "🪦", "Seulement les morts"],
];

/** The filter is the app's: the ranking's figures open this list already filtered. */
export function PeopleTab(props: {
  state: GameResponse;
  actions: Actions;
  filter: Filter;
  onFilter(filter: Filter): void;
}) {
  const { state, actions, filter } = props;
  const setFilter = props.onFilter;
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<Sort>("death");
  const open = state.game.open;

  // Pressing the active filter shows everybody again; the other one replaces it.
  const toggle = (f: Exclude<Filter, null>) => setFilter(filter === f ? null : f);
  // Dead: died during this game's year, as counted in the ranking (in a past game, someone
  // who died later was still alive then).
  const shown = state.people.filter((p) => filter === null || (filter === "dead") === p.deadInGame);
  const byName = (a: PersonView, b: PersonView) => a.name.localeCompare(b.name, "fr");
  const people = shown.sort((a, b) =>
    sort === "death"
      ? // Most recent deaths first, then the living by name.
        (b.deathDate ?? "").localeCompare(a.deathDate ?? "") || byName(a, b)
      : sort === "score"
        ? b.necroScore - a.necroScore
        : sort === "bets"
          ? b.betCount - a.betCount
          : byName(a, b),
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
          <Codicon name="sort" label="Trier" />
          <Dropdown<Sort>
            label="Trier"
            align="left"
            value={sort}
            options={SORTS.map(([value, label]) => ({ value, label }))}
            onChange={setSort}
          />
          <span class="filters">
            <Codicon name="filter" label="Filtrer" />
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
      {state.lastDeathCheck && <p class="footer">Décès vérifiés sur Wikidata le {fmtDateTime(state.lastDeathCheck)}.</p>}
    </section>
  );
}

function PersonCard({ person, state, actions }: { person: PersonView; state: GameResponse; actions: Actions }) {
  const [mode, setMode] = useState<"view" | "edit">("view");
  const [showing, setShowing] = useState(false);
  const { open } = state.game;
  const dead = !!person.deathDate;
  const bets = state.bets.filter((b) => b.personId === person.id).sort((a, b) => b.stake - a.stake);

  return (
    <article class={dead ? "card person dead" : "card person"}>
      <Avatar name={person.name} image={person.wikiImage} dead={dead} />
      <div class="person-body">
      <div class="card-head">
        <h2>
          {/* The People's card, like a death announcement; Wikipedia is linked from there. */}
          <button class="name-link" onClick={() => setShowing(true)}>
            {person.name}
          </button>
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
      {showing && <PersonDialog person={person} state={state} onClose={() => setShowing(false)} />}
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
  const [query, setQuery] = useState(initial?.name ?? "");
  const [results, setResults] = useState<WikiCandidate[] | null>(null);
  const [lookup, setLookup] = useState<{ busy: boolean; message?: string }>({ busy: false });
  const update = (patch: Partial<PersonForm>) => setForm({ ...form, ...patch });

  /** A name gives the matching articles to choose from; a link (or a single match), its People. */
  async function search() {
    setLookup({ busy: true });
    setResults(null);
    try {
      const found = (await api.search(query.trim())).results;
      if (found.length === 0) return setLookup({ busy: false, message: "Aucun article Wikipédia trouvé." });
      if (found.length === 1) return await choose(found[0]!);
      setResults(found);
      setLookup({ busy: false });
    } catch (err) {
      setLookup({ busy: false, message: errorMessage(err) });
    }
  }

  /** Fills the form from the chosen article: Wikidata's name and birth date. */
  async function choose(article: WikiCandidate) {
    setLookup({ busy: true });
    setResults(null);
    try {
      const found = await api.lookup(article.url);
      setQuery(found.name || article.title || article.url);
      setForm({
        wikiUrl: article.url,
        name: found.name || article.title || form.name,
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
        Nom ou lien Wikipédia
        <div class="row">
          <input
            type="search"
            enterKeyHint="search"
            placeholder="Jean Dupont, ou https://fr.wikipedia.org/wiki/…"
            value={query}
            onInput={(e) => {
              const value = e.currentTarget.value;
              setQuery(value);
              // A link typed or pasted by hand is the article, even without a search; a name
              // keeps the article linked until another one is chosen.
              if (/^https?:\/\//.test(value.trim())) update({ wikiUrl: value.trim() });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (query.trim()) void search();
              }
            }}
          />
          <button type="button" disabled={!query.trim() || lookup.busy} onClick={search}>
            {lookup.busy ? "…" : "Chercher"}
          </button>
        </div>
      </label>
      {form.wikiUrl && !results && (
        <p class="hint wiki-linked">📖 {readableUrl(form.wikiUrl)}</p>
      )}
      {results && (
        <>
          <p class="hint">Plusieurs articles correspondent : lequel ?</p>
          <WikiCandidates results={results} busy={lookup.busy} onChoose={choose} />
        </>
      )}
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

/** A link without its scheme and with its accents, as people read it. */
function readableUrl(url: string): string {
  const bare = url.replace(/^https?:\/\//, "");
  try {
    return decodeURI(bare);
  } catch {
    return bare;
  }
}
