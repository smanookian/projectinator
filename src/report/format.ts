// Number formats shared by the Reports page and the exported report.

export const money = (n: number) => `$${n.toFixed(2)}`;
export const pct = (n: number) => `${Math.round(n * 100)}%`;

/** "25 min", "1 h 40 min", "40 s". */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

/** "Dec 28, 2026". */
export const longDate = (at: number) => new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
