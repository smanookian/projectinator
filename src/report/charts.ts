// Charts for the PDF and Word report, drawn as SVG (then rendered to PNG). PowerPoint gets
// native, editable charts from the same data instead (pptx.ts).

import type { Chart, Tone } from "./content.js";
import { chartFamily } from "./assets.js";
import { money } from "./format.js";

/** The report's colours: print-friendly, the same in every format. */
export const PALETTE: Record<Tone | "text" | "grid" | "line", string> = {
  accent: "#2563eb",
  good: "#16a34a",
  warn: "#d97706",
  bad: "#dc2626",
  muted: "#6b7280",
  text: "#111827",
  grid: "#e5e7eb",
  line: "#d1d5db",
};

/** Charts are laid out at this width and scaled to the page (~480 pt), so 16 px text prints at
 *  about 10.5 pt. */
export const CHART_WIDTH = 720;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Round axis maximum and step: 1, 2 or 5 × 10^k, about five gridlines. */
function niceAxis(max: number): { top: number; step: number } {
  if (max <= 0) return { top: 1, step: 1 };
  const raw = max / 5;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  return { top: Math.ceil(max / step) * step, step };
}

function svg(width: number, height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${esc(chartFamily())}">` +
    `<rect width="${width}" height="${height}" fill="#ffffff"/>${body}</svg>`;
}

function burnupSvg(c: Extract<Chart, { kind: "burnup" }>): { svg: string; height: number } {
  const W = CHART_WIDTH, H = 340;
  const L = 48, R = 16, T = 44, B = 58;
  const pw = W - L - R, ph = H - T - B;
  const n = c.done.length;
  const { top, step } = niceAxis(Math.max(1, ...c.scope, ...c.done));
  const x = (i: number) => L + (n <= 1 ? 0 : (i / (n - 1)) * pw);
  const y = (v: number) => T + ph - (v / top) * ph;
  let body = `<text x="0" y="24" font-size="19" font-weight="bold" fill="${PALETTE.text}">${esc(c.title)}</text>`;
  for (let v = 0; v <= top + 1e-9; v += step) {
    body += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="${PALETTE.grid}"/>`;
    body += `<text x="${L - 10}" y="${y(v) + 5}" font-size="15" text-anchor="end" fill="${PALETTE.muted}">${Math.round(v)}</text>`;
  }
  const doneLine = c.done.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  body += `<polygon points="${x(0)},${y(0)} ${doneLine} ${x(n - 1)},${y(0)}" fill="${PALETTE.good}" fill-opacity="0.18"/>`;
  body += `<polyline points="${doneLine}" fill="none" stroke="${PALETTE.good}" stroke-width="3" stroke-linejoin="round"/>`;
  // Scope is a step line: it only moves when tasks are added.
  const scopePts = c.scope.flatMap((v, i) => (i === 0 ? [`${x(0)},${y(v)}`] : [`${x(i)},${y(c.scope[i - 1]!)}`, `${x(i)},${y(v)}`])).join(" ");
  body += `<polyline points="${scopePts}" fill="none" stroke="${PALETTE.warn}" stroke-width="3" stroke-dasharray="8 5"/>`;
  body += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="${PALETTE.line}"/>`;
  body += `<text x="${L}" y="${H - B + 22}" font-size="15" fill="${PALETTE.muted}">start</text>`;
  body += `<text x="${W - R}" y="${H - B + 22}" font-size="15" text-anchor="end" fill="${PALETTE.muted}">now</text>`;
  const ly = H - 8;
  body += `<rect x="${L}" y="${ly - 12}" width="18" height="12" fill="${PALETTE.good}"/><text x="${L + 25}" y="${ly}" font-size="16" fill="${PALETTE.text}">Done</text>`;
  body += `<line x1="${L + 100}" x2="${L + 124}" y1="${ly - 6}" y2="${ly - 6}" stroke="${PALETTE.warn}" stroke-width="3" stroke-dasharray="6 3"/><text x="${L + 132}" y="${ly}" font-size="16" fill="${PALETTE.text}">Scope (all tasks in the backlog)</text>`;
  return { svg: svg(W, H, body), height: H };
}

function barsSvg(c: Extract<Chart, { kind: "bars" }>): { svg: string; height: number } {
  const W = CHART_WIDTH;
  const row = 36, T = 44, labelW = 250, valueW = 80;
  const H = T + c.items.length * row + 12;
  const max = Math.max(...c.items.map((i) => i.value), 0.0001);
  const barMax = W - labelW - valueW - 24;
  let body = `<text x="0" y="24" font-size="19" font-weight="bold" fill="${PALETTE.text}">${esc(c.title)}</text>`;
  c.items.forEach((it, i) => {
    const yy = T + i * row;
    const w = Math.max(it.value > 0 ? 2 : 0, (it.value / max) * barMax);
    body += `<text x="${labelW - 12}" y="${yy + 23}" font-size="16" text-anchor="end" fill="${PALETTE.text}">${esc(clip(it.label, 28))}</text>`;
    body += `<rect x="${labelW}" y="${yy + 6}" width="${w}" height="${row - 12}" rx="3" fill="${PALETTE.accent}"/>`;
    body += `<text x="${labelW + w + 8}" y="${yy + 23}" font-size="16" fill="${PALETTE.text}">${money(it.value)}</text>`;
  });
  return { svg: svg(W, H, body), height: H };
}

/** The chart as SVG, CHART_WIDTH px wide; `height` is its natural height at that width. */
export function chartSvg(c: Chart): { svg: string; height: number } {
  return c.kind === "burnup" ? burnupSvg(c) : barsSvg(c);
}
