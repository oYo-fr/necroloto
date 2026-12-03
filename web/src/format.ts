const points = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const odds = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

export const fmtPoints = (n: number) => points.format(n);
export const fmtOdds = (n: number) => (n > 0 ? odds.format(n) : "–");

/** « 5 mai 2026 », and « 1er mai 2026 » for the first day of a month. */
export function fmtDate(iso: string): string {
  const text = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );
  return text.replace(/^1 /, "1er ");
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}
