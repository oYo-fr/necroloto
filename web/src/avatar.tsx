import { useState } from "preact/hooks";

/**
 * Wikimedia serves thumbnails at the width written in their URL (…/800px-File.jpg); the list
 * asks for a small standard one. Pictures that are not thumbnails are used as they are.
 */
export function thumbnail(url: string, width: number): string {
  return url.replace(/\/\d+px-([^/]+)$/, `/${width}px-$1`);
}

/** Round picture of a People, or their initials when the article has none. */
export function Avatar(props: { name: string; image: string | null; dead?: boolean }) {
  const [failed, setFailed] = useState(false);
  const initials = props.name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  const cls = props.dead ? "avatar dead" : "avatar";
  if (!props.image || failed) {
    return (
      <div class={`${cls} initials`} aria-hidden="true">
        {initials}
      </div>
    );
  }
  return (
    <div class={cls}>
      <img src={thumbnail(props.image, 120)} alt="" loading="lazy" onError={() => setFailed(true)} />
    </div>
  );
}
