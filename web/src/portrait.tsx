import { useEffect, useRef, useState } from "preact/hooks";

/** Size of the round portrait, in CSS pixels (keep in step with `.portrait` in styles.css). */
const AVATAR = 150;

interface Zoom {
  /** Photo box in full screen, centered. */
  width: number;
  height: number;
  /** Start (and end) of the animation: where the avatar is, relative to the screen center. */
  dx: number;
  dy: number;
  scale: number;
  /** "start": drawn as the avatar; "big": animated to full screen; "back": animating back. */
  step: "start" | "big" | "back";
}

/**
 * Round photo with a candle on it. A tap grows it to full screen from where it is, as a
 * circle opening; another tap shrinks it back into the avatar.
 */
export function Portrait(props: { src: string; alt: string; onError(): void; candle?: boolean }) {
  const img = useRef<HTMLImageElement>(null);
  const [zoom, setZoom] = useState<Zoom | null>(null);

  function open(e: Event) {
    e.stopPropagation();
    const el = img.current;
    if (!el || !el.naturalWidth) return;
    const ratio = el.naturalWidth / el.naturalHeight;
    const maxW = window.innerWidth * 0.94;
    const maxH = window.innerHeight * 0.86;
    const width = Math.min(maxW, maxH * ratio);
    const height = width / ratio;
    const rect = el.getBoundingClientRect();
    setZoom({
      width,
      height,
      dx: rect.left + rect.width / 2 - window.innerWidth / 2,
      dy: rect.top + rect.height / 2 - window.innerHeight / 2,
      scale: AVATAR / Math.min(width, height),
      step: "start",
    });
  }

  // Lets the browser draw the start position before animating to full screen.
  useEffect(() => {
    if (zoom?.step !== "start") return;
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => setZoom((z) => z && { ...z, step: "big" })),
    );
    return () => cancelAnimationFrame(frame);
  }, [zoom?.step]);

  function close(e: Event) {
    e.stopPropagation();
    setZoom((z) => z && { ...z, step: "back" });
  }

  const small = zoom && zoom.step !== "big";
  return (
    <div class="portrait">
      <button class="portrait-photo" aria-label={`Agrandir la photo de ${props.alt}`} onClick={open}>
        <img ref={img} src={props.src} alt={props.alt} onError={props.onError} />
      </button>
      {props.candle !== false && (
      <span class="portrait-candle" aria-hidden="true">
        🕯️
      </span>
      )}
      {zoom && (
        <div class={small ? "zoom" : "zoom big"} onClick={close}>
          <img
            src={props.src}
            alt={props.alt}
            style={{
              width: `${zoom.width}px`,
              height: `${zoom.height}px`,
              transform: small ? `translate(${zoom.dx}px, ${zoom.dy}px) scale(${zoom.scale})` : "none",
              clipPath: `circle(${small ? Math.min(zoom.width, zoom.height) / 2 : Math.hypot(zoom.width, zoom.height) / 2}px at 50% 50%)`,
            }}
            onTransitionEnd={(e) => {
              if (zoom.step === "back" && e.propertyName === "transform") setZoom(null);
            }}
          />
        </div>
      )}
    </div>
  );
}
