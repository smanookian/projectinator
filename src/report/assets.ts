// Fonts and the logo for the exported report.

import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { extname } from "node:path";
import { Resvg } from "@resvg/resvg-js";

export interface Fonts {
  regular: string;
  bold: string;
  family: string;
}

function fcMatch(pattern: string, format: string): string | undefined {
  try {
    return execFileSync("fc-match", ["-f", format, pattern], { encoding: "utf-8", stdio: ["ignore", "pipe", "ignore"] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

const usable = (p: string | undefined): p is string => !!p && /\.(ttf|otf)$/i.test(p) && existsSync(p);

let cached: Fonts | null | undefined;

/** A sans-serif TTF/OTF pair from the system, so the PDF can show any character the font has.
 *  null: none found — the PDF falls back to its built-in Helvetica. */
export function systemFonts(): Fonts | null {
  if (cached !== undefined) return cached;
  const candidates: [string | undefined, string | undefined, string][] = [];
  if (process.platform === "darwin") {
    candidates.push(["/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf", "Arial"]);
  } else if (process.platform === "win32") {
    const dir = `${process.env.WINDIR ?? "C:\\Windows"}\\Fonts`;
    candidates.push([`${dir}\\arial.ttf`, `${dir}\\arialbd.ttf`, "Arial"]);
  } else {
    candidates.push([fcMatch("sans-serif:style=Regular", "%{file}"), fcMatch("sans-serif:style=Bold", "%{file}"), fcMatch("sans-serif", "%{family[0]}") ?? "sans-serif"]);
    candidates.push(["/usr/share/fonts/TTF/DejaVuSans.ttf", "/usr/share/fonts/TTF/DejaVuSans-Bold.ttf", "DejaVu Sans"]);
    candidates.push(["/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "DejaVu Sans"]);
  }
  const hit = candidates.find(([r, b]) => usable(r) && usable(b));
  cached = hit ? { regular: hit[0]!, bold: hit[1]!, family: hit[2] } : null;
  return cached;
}

/** The family charts ask for: the system font when known, else Arial (which resvg maps to
 *  whatever sans-serif the system has). */
export const chartFamily = () => systemFonts()?.family ?? "Arial";

/** SVG → PNG at `scale`, with the system's fonts. */
export function svgToPng(svg: string, scale = 2): Buffer {
  const family = chartFamily();
  const r = new Resvg(svg, {
    fitTo: { mode: "zoom", value: scale },
    font: { loadSystemFonts: true, defaultFontFamily: family, sansSerifFamily: family },
  });
  return r.render().asPng();
}

export interface Logo {
  data: Buffer;
  type: "png" | "jpg";
  width: number;
  height: number;
}

function pngSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function jpgSize(b: Buffer): { width: number; height: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    const len = b.readUInt16BE(i + 2);
    // SOF0..SOF15, minus DHT (C4), JPG (C8) and DAC (CC), carry the frame size.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

/** Read a logo file: PNG and JPG as they are, SVG rendered to PNG. Throws a message for the
 *  user when the file is missing or not one of those. */
export function loadLogo(path: string): Logo {
  const file = path.trim().replace(/^~(?=\/|$)/, process.env.HOME ?? "~");
  if (!existsSync(file)) throw new Error(`Logo not found: ${path}`);
  const data = readFileSync(file);
  const ext = extname(file).toLowerCase();
  if (ext === ".svg") {
    try {
      const png = svgToPng(data.toString("utf-8"), 4);
      const size = pngSize(png)!;
      return { data: png, type: "png", ...size };
    } catch {
      throw new Error(`Couldn't read the SVG logo: ${path}`);
    }
  }
  const png = pngSize(data);
  if (png) return { data, type: "png", ...png };
  const jpg = jpgSize(data);
  if (jpg) return { data, type: "jpg", ...jpg };
  throw new Error(`The logo must be a PNG, JPG or SVG file: ${path}`);
}

/** Fit (w, h) inside (maxW, maxH), keeping the aspect ratio. */
export function fit(w: number, h: number, maxW: number, maxH: number): { width: number; height: number } {
  const s = Math.min(maxW / w, maxH / h);
  return { width: w * s, height: h * s };
}
