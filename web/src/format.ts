const points = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
const odds = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });

export const fmtPoints = (n: number) => points.format(n);
export const fmtOdds = (n: number) => (n > 0 ? odds.format(n) : "–");

export function fmtDate(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${iso}T00:00:00Z`),
  );
}

export function plural(n: number, one: string, many: string): string {
  return `${n} ${n > 1 ? many : one}`;
}
