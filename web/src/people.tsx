import { useState } from "preact/hooks";
import type { GameResponse, PersonView } from "../../src/shared/api";
import type { Actions } from "./app";
import { api, errorMessage, type PersonForm } from "./api";
import { fmtDate, fmtOdds, fmtPoints } from "./format";
import { available, StakeStepper } from "./stake";
import { openLink } from "./telegram";

type Sort = "name" | "score" | "bets";

export function PeopleTab({ state, actions }: { state: GameResponse; actions: Actions }) {
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<Sort>("name");
  const open = state.game.open;

  const people = [...state.people].sort((a, b) =>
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
          Disponible : <b>{available(state)}</b> / {state.game.budget} points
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
            ＋ Ajouter une People
          </button>
        ))}

      {people.length > 0 && (
        <div class="sort">
          Trier :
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
        </div>
      )}

      {people.length === 0 && (
        <p class="empty">
          {open ? "Aucune People pour l'instant : ajoutez la première !" : "Aucune People dans cette partie."}
        </p>
      )}
      {people.map((p) => (
        <PersonCard key={p.id} person={p} state={state} actions={actions} />
      ))}
    </section>
  );
}

function PersonCard({ person, state, actions }: { person: PersonView; state: GameResponse; actions: Actions }) {
  const [mode, setMode] = useState<"view" | "edit" | "death">("view");
  const { phase, open } = state.game;
  const dead = !!person.deathDate;
  const bets = state.bets.filter((b) => b.personId === person.id).sort((a, b) => b.stake - a.stake);

  return (
    <article class={dead ? "card dead" : "card"}>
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
      {dead && <p class="death">✝ Décédé·e le {fmtDate(person.deathDate!)}</p>}
      {bets.length > 0 ? (
        <p class="bettors">
          {bets.map((b) => (
            <span key={b.playerId} class={b.playerId === state.me.id ? "bettor me" : "bettor"}>
              {b.playerName} <b>{b.stake}</b>
              {b.gain > 0 && <> → +{fmtPoints(b.gain)}</>}
            </span>
          ))}
        </p>
      ) : (
        <p class="hint">Aucun pari</p>
      )}

      {!dead && mode === "view" && (
        <div class="card-actions">
          {open && (
            <button class="link" onClick={() => setMode("edit")}>
              Modifier
            </button>
          )}
          {phase !== "over" && (
            <button class="link danger" onClick={() => setMode("death")}>
              Signaler le décès
            </button>
          )}
        </div>
      )}
      {mode === "edit" && (
        <PersonEditor
          initial={person}
          actions={actions}
          onDone={() => setMode("view")}
          save={(form) => actions.game.editPerson(person.id, form)}
          submitLabel="Enregistrer"
        />
      )}
      {mode === "death" && (
        <DeathEditor person={person} state={state} actions={actions} onDone={() => setMode("view")} />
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
          ? `Attention : décès indiqué le ${fmtDate(found.deathDate)}.`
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

function DeathEditor(props: { person: PersonView; state: GameResponse; actions: Actions; onDone(): void }) {
  const [date, setDate] = useState(props.state.game.today);
  async function submit(e: Event) {
    e.preventDefault();
    if (await props.actions.run(() => props.actions.game.recordDeath(props.person.id, date))) props.onDone();
  }
  return (
    <form class="editor" onSubmit={submit}>
      <label>
        Date du décès de {props.person.name}
        <input
          type="date"
          required
          min={props.person.birthDate}
          max={props.state.game.today}
          value={date}
          onInput={(e) => setDate(e.currentTarget.value)}
        />
      </label>
      <p class="hint">
        {props.state.game.phase === "before"
          ? `Un décès avant le 1er janvier retire cette People de la partie ${props.state.game.year} et rend les mises.`
          : "Le bot vérifie aussi chaque jour les décès sur Wikidata."}
      </p>
      <div class="row end">
        <button type="button" class="link" onClick={props.onDone}>
          Annuler
        </button>
        <button type="submit" class="primary danger" disabled={props.actions.busy}>
          Confirmer le décès
        </button>
      </div>
    </form>
  );
}
