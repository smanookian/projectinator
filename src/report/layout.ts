// Table column widths, shared by the three formats.

/** Fit columns of `natural` width into `total`. Room to spare: every column grows by its size.
 *  Too wide: the widest columns are capped at one width (the largest that fits), so short
 *  columns — IDs, money, counts — keep their natural width and never wrap. */
export function fitColumns(natural: number[], total: number): number[] {
  const sum = natural.reduce((a, b) => a + b, 0);
  if (sum <= total) return natural.map((w) => w + (total - sum) * (w / sum));
  let lo = 0, hi = Math.max(...natural);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (natural.reduce((a, w) => a + Math.min(w, mid), 0) <= total) lo = mid;
    else hi = mid;
  }
  const widths = natural.map((w) => Math.min(w, lo));
  const capped = widths.filter((w, i) => w < natural[i]!).length || 1;
  const left = total - widths.reduce((a, b) => a + b, 0);
  return widths.map((w, i) => (w < natural[i]! ? w + left / capped : w));
}

/** Natural column widths from character counts, for formats that can't measure text:
 *  the longest cell (header included) plus padding, in `unit`s per character. */
export function charColumns(head: string[], rows: string[][], unit: number, pad: number): number[] {
  return head.map((h, c) => Math.max(h.length, ...rows.map((r) => (r[c] ?? "").length)) * unit + pad);
}
