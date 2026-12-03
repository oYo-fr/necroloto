import { useEffect, useRef, useState } from "preact/hooks";

export interface DropdownOption<T> {
  value: T;
  label: string;
  /** Small grey text after the label (« en cours »). */
  note?: string | null;
}

/**
 * A rounded button showing the chosen option, which opens a menu of the others, the chosen
 * one ticked. `align` is the side the menu lines up with.
 */
export function Dropdown<T extends string | number>(props: {
  options: DropdownOption<T>[];
  value: T;
  label: string;
  align?: "left" | "right";
  onChange(value: T): void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = props.options.find((o) => o.value === props.value);

  // A touch anywhere else closes the menu, and only that: what was under the finger is not
  // clicked. (A full-screen backdrop would not do: inside the sliding tabs, a fixed element
  // only covers the strip.)
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (root.current?.contains(e.target as Node)) return;
      setOpen(false);
      const swallow = (click: Event) => {
        click.stopPropagation();
        click.preventDefault();
      };
      document.addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => document.removeEventListener("click", swallow, { capture: true }), 600);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function choose(value: T) {
    setOpen(false);
    if (value !== props.value) props.onChange(value);
  }

  return (
    <div class="dropdown" ref={root}>
      <button
        class={open ? "dropdown-button open" : "dropdown-button"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`${props.label} : ${current?.label ?? ""}`}
        onClick={() => setOpen(!open)}
      >
        {current?.label}
        <span class="chevron" aria-hidden="true" />
      </button>
      {open && (
        <>
          <ul class={props.align === "left" ? "dropdown-menu left" : "dropdown-menu"} role="listbox" aria-label={props.label}>
            {props.options.map((o) => (
              <li key={o.value}>
                <button
                  role="option"
                  aria-selected={o.value === props.value}
                  class={o.value === props.value ? "dropdown-option active" : "dropdown-option"}
                  onClick={() => choose(o.value)}
                >
                  <span>{o.label}</span>
                  {o.note && <span class="dropdown-note">{o.note}</span>}
                  {o.value === props.value && (
                    <span class="check" aria-hidden="true">
                      ✓
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** The years that have a game, newest first, the current one marked. */
export function YearPicker(props: { years: number[]; year: number; currentYear: number; onChange(year: number): void }) {
  const note = (y: number) => (y === props.currentYear ? "en cours" : y > props.currentYear ? "à venir" : null);
  return (
    <Dropdown
      label="Année"
      value={props.year}
      options={props.years.map((y) => ({ value: y, label: String(y), note: note(y) }))}
      onChange={props.onChange}
    />
  );
}
