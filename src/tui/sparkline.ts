const BARS = "▁▂▃▄▅▆▇█";

/** One block per value, scaled to the largest: the last `width` values, oldest first.
 *  Zero (and below) is the lowest bar, so a free run still shows as a step. */
export function sparkline(values: readonly number[], width: number): string {
  const shown = width > 0 ? values.slice(-width) : [];
  const max = Math.max(0, ...shown);
  if (max <= 0) return BARS[0]!.repeat(shown.length);
  let out = "";
  for (const v of shown) out += BARS[Math.max(0, Math.min(7, Math.round((v / max) * 7)))]!;
  return out;
}
