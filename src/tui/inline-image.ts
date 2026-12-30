// Pictures in the terminal, for terminals that speak the kitty graphics protocol (kitty, Ghostty).
//
// Ink redraws the screen as text, so an image drawn at a cursor position would be painted over
// or left behind. Kitty's "Unicode placeholders" avoid that: the image is sent once as a virtual
// placement, and the page draws it as ordinary text — a grid of U+10EEEE cells whose colour names
// the image and whose combining marks give each cell's row and column. Ink lays those out like
// any other text, and the terminal paints the picture there.

import { readFileSync } from "node:fs";

/** True when this terminal can show placeholder images (kitty or Ghostty, not inside tmux,
 *  which would need its passthrough set up). */
export function inlineImagesSupported(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.TMUX || env.STY) return false;
  return env.TERM === "xterm-kitty" || !!env.KITTY_WINDOW_ID || env.TERM_PROGRAM === "ghostty" || env.TERM === "xterm-ghostty";
}

/** Kitty's row/column diacritics: the n-th one stands for n (first 64, enough for any pane). */
const DIACRITICS = [
  0x0305, 0x030d, 0x030e, 0x0310, 0x0312, 0x033d, 0x033e, 0x033f, 0x0346, 0x034a, 0x034b, 0x034c, 0x0350, 0x0351, 0x0352, 0x0357,
  0x035b, 0x0363, 0x0364, 0x0365, 0x0366, 0x0367, 0x0368, 0x0369, 0x036a, 0x036b, 0x036c, 0x036d, 0x036e, 0x036f, 0x0483, 0x0484,
  0x0485, 0x0486, 0x0487, 0x0592, 0x0593, 0x0594, 0x0595, 0x0597, 0x0598, 0x0599, 0x059c, 0x059d, 0x059e, 0x059f, 0x05a0, 0x05a1,
  0x05a8, 0x05a9, 0x05ab, 0x05ac, 0x05af, 0x05c4, 0x0610, 0x0611, 0x0612, 0x0613, 0x0614, 0x0615, 0x0616, 0x0617, 0x0657, 0x0658,
].map((c) => String.fromCodePoint(c));
export const MAX_CELLS = DIACRITICS.length;
const PLACEHOLDER = String.fromCodePoint(0x10eeee);
const ESC = "\x1b";

/** The escape that sends a PNG file and makes a virtual placement `cols`×`rows` cells big (the
 *  picture fits inside, aspect kept). Sent as data, not a path, so it also works over ssh. */
export function transmitImage(id: number, png: Buffer, cols: number, rows: number): string {
  const data = png.toString("base64");
  const chunks: string[] = [];
  for (let i = 0; i < data.length; i += 4096) chunks.push(data.slice(i, i + 4096));
  return chunks
    .map((chunk, i) => {
      const more = i < chunks.length - 1 ? 1 : 0;
      const head = i === 0 ? `a=T,U=1,f=100,i=${id},c=${cols},r=${rows},q=2,m=${more}` : `m=${more},q=2`;
      return `${ESC}_G${head};${chunk}${ESC}\\`;
    })
    .join("");
}

export const deleteImage = (id: number) => `${ESC}_Ga=d,d=I,i=${id},q=2${ESC}\\`;

/** The text grid that shows image `id`: one string per row, `cols` cells wide. The colour (the
 *  image id as 24-bit RGB) is set and reset inside each row, so Ink's own colours don't touch it. */
export function placeholderRows(id: number, cols: number, rows: number): string[] {
  const fg = `${ESC}[38;2;${(id >> 16) & 255};${(id >> 8) & 255};${id & 255}m`;
  const out: string[] = [];
  for (let r = 0; r < Math.min(rows, MAX_CELLS); r++) {
    let line = "";
    for (let c = 0; c < Math.min(cols, MAX_CELLS); c++) line += PLACEHOLDER + DIACRITICS[r] + DIACRITICS[c];
    out.push(`${fg}${line}${ESC}[39m`);
  }
  return out;
}

/** Send `path` to the terminal as image `id` (written straight to the terminal, not through Ink).
 *  False when the file can't be read. */
export function showImage(id: number, path: string, cols: number, rows: number, write: (s: string) => void = (s) => process.stdout.write(s)): boolean {
  let png: Buffer;
  try { png = readFileSync(path); } catch { return false; }
  write(transmitImage(id, png, Math.min(cols, MAX_CELLS), Math.min(rows, MAX_CELLS)));
  return true;
}
