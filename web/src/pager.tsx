import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

/** Touches over these never move the pages. */
const NOT_A_SWIPE = ".popup-overlay, .zoom, input, textarea, select, .dropdown, .race-scroll";

interface Drag {
  x: number;
  y: number;
  at: number;
  width: number;
  /** Decided after a few pixels: a horizontal drag moves the pages, a vertical one scrolls. */
  axis: "x" | "y" | null;
}

/**
 * Pages side by side that follow the finger: half-way through a swipe, half of each page
 * shows. Released far or fast enough, the next page comes in; otherwise they slide back.
 * The touch handlers go on the element where a swipe may start (the whole app).
 */
export function usePager(count: number, index: number, setIndex: (i: number) => void, enabled: boolean) {
  const drag = useRef<Drag | null>(null);
  const [offset, setOffset] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);

  const handlers = {
    onTouchStart(e: TouchEvent) {
      const t = e.touches[0]!;
      const excluded = (e.target as HTMLElement).closest(NOT_A_SWIPE);
      drag.current =
        enabled && !excluded && e.touches.length === 1 && viewport.current
          ? { x: t.clientX, y: t.clientY, at: Date.now(), width: viewport.current.clientWidth, axis: null }
          : null;
    },
    onTouchMove(e: TouchEvent) {
      const d = drag.current;
      if (!d) return;
      const t = e.touches[0]!;
      const dx = t.clientX - d.x;
      const dy = t.clientY - d.y;
      if (d.axis === null) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
        d.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        if (d.axis === "y") return void (drag.current = null);
      }
      // Past the first or last page, the pages resist.
      const outside = (index === 0 && dx > 0) || (index === count - 1 && dx < 0);
      setOffset(outside ? dx / 3 : dx);
    },
    onTouchEnd(e: TouchEvent) {
      const d = drag.current;
      drag.current = null;
      if (!d || d.axis !== "x") return setOffset(null);
      const dx = e.changedTouches[0]!.clientX - d.x;
      const fast = Math.abs(dx) / Math.max(1, Date.now() - d.at) > 0.5 && Math.abs(dx) > 30;
      const next = index + (dx < 0 ? 1 : -1);
      if ((Math.abs(dx) > d.width / 4 || fast) && next >= 0 && next < count) setIndex(next);
      setOffset(null);
    },
    onTouchCancel() {
      drag.current = null;
      setOffset(null);
    },
  };

  return { handlers, offset, viewport };
}

/**
 * The pages in a strip, moved to show page `index` shifted by `offset` pixels while the
 * finger drags. The strip takes the height of the page shown.
 */
export function Pages(props: {
  index: number;
  offset: number | null;
  viewport: { current: HTMLDivElement | null };
  children: ComponentChildren[];
}) {
  const pages = useRef<(HTMLElement | null)[]>([]);
  const [height, setHeight] = useState<number | undefined>(undefined);

  // Follows the height of the page shown, as its content changes.
  useLayoutEffect(() => {
    const page = pages.current[props.index];
    if (!page) return;
    setHeight(page.offsetHeight);
    const observer = new ResizeObserver(() => setHeight(page.offsetHeight));
    observer.observe(page);
    return () => observer.disconnect();
  }, [props.index]);

  // Back on the new page's top when it is shorter than where we were.
  useEffect(() => {
    const page = pages.current[props.index];
    if (page && page.getBoundingClientRect().bottom < 0) page.scrollIntoView({ block: "start" });
  }, [props.index]);

  const dragging = props.offset !== null;
  return (
    <div class="pager" ref={props.viewport} style={{ height }}>
      <div
        class={dragging ? "strip dragging" : "strip"}
        style={{ transform: `translateX(calc(${-props.index * 100}% + ${props.offset ?? 0}px))` }}
      >
        {props.children.map((child, i) => (
          <section
            key={i}
            class="page"
            ref={(el) => {
              pages.current[i] = el;
            }}
            aria-hidden={i !== props.index}
            inert={i !== props.index && !dragging}
          >
            {child}
          </section>
        ))}
      </div>
    </div>
  );
}
