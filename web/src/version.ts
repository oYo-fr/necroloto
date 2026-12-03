/** The version this page was built with (see vite.config.ts). */
declare const __APP_VERSION__: string;

/** How often an open Mini App checks for a new version. */
const CHECK_EVERY_MS = 60 * 60 * 1000;
/** The version a reload was already tried for: no loop if the new one is not served everywhere yet. */
const TRIED_KEY = "necroloto.reloadedFor";

/**
 * Reloads the whole page when a newer version of the Mini App is deployed: checked at
 * start, when the app comes back to the foreground, and every hour. Not while something
 * is being typed, and only once per new version.
 */
export function watchVersion() {
  if (__APP_VERSION__ === "dev") return;

  async function check() {
    if (document.visibilityState !== "visible") return;
    let latest: string;
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
      latest = ((await res.json()) as { version: string }).version;
    } catch {
      return;
    }
    if (latest === __APP_VERSION__ || sessionStorage.getItem(TRIED_KEY) === latest) return;
    const typing = document.activeElement?.matches("input, textarea");
    if (typing) return;
    sessionStorage.setItem(TRIED_KEY, latest);
    location.reload();
  }

  check();
  document.addEventListener("visibilitychange", check);
  setInterval(check, CHECK_EVERY_MS);
}
