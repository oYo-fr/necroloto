import { useState } from "preact/hooks";

/** Drop-down list of the years that have a game, newest first, with the current one marked. */
export function YearPicker(props: { years: number[]; year: number; currentYear: number; onChange(year: number): void }) {
  const [open, setOpen] = useState(false);
  const note = (y: number) => (y === props.currentYear ? "en cours" : y > props.currentYear ? "à venir" : null);

  function choose(y: number) {
    setOpen(false);
    if (y !== props.year) props.onChange(y);
  }

  return (
    <div class="year-picker">
      <button
        class={open ? "year-button open" : "year-button"}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {props.year}
        <span class="chevron" aria-hidden="true" />
      </button>
      {open && (
        <>
          <div class="year-backdrop" onClick={() => setOpen(false)} />
          <ul class="year-menu" role="listbox" aria-label="Année">
            {props.years.map((y) => (
              <li key={y}>
                <button
                  role="option"
                  aria-selected={y === props.year}
                  class={y === props.year ? "year-option active" : "year-option"}
                  onClick={() => choose(y)}
                >
                  <span>{y}</span>
                  {note(y) && <span class="year-note">{note(y)}</span>}
                  {y === props.year && <span class="check" aria-hidden="true">✓</span>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
