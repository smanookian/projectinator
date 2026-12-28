// The command palette — Ctrl-K or `:` on any page. Type a few letters of anything the app can
// do (go somewhere, open a project, any action in the open project's menu) and Enter runs it.
// Matching is fuzzy, like an editor's palette: the letters in order, best matches first.

import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import { C, Panel, SelRow, TextField, useInputActive } from "./components.js";

export interface PaletteItem {
  label: string;
  /** Where it belongs: "Go to", "Projects", "This project · Reports"… */
  group: string;
  /** Its own key, when it has one. */
  keys?: string;
  value: string;
}

/** How well `query` matches `text`: undefined when it doesn't. Every word of the query must
 *  appear as letters in order; a match scores more for letters in a row and at word starts,
 *  less for gaps and for starting late. Letters scattered all over the text don't count as a
 *  match ("static" in "markdown scratchpad"): a word needs about half its letters in runs or
 *  at word starts. */
export function fuzzyScore(query: string, text: string): number | undefined {
  const hay = text.toLowerCase();
  let total = 0;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    // Try each place the word's first letter appears ("pdf" should start at "PDF", not at the
    // p of "export") and keep the best.
    let best: number | undefined;
    for (let from = hay.indexOf(word[0]!); from >= 0; from = hay.indexOf(word[0]!, from + 1)) {
      const s = wordScore(hay, word, from);
      if (s !== undefined && (best === undefined || s > best)) best = s;
    }
    if (best === undefined || best < word.length * 1.5) return undefined;
    total += best;
  }
  return total;
}

/** `word`'s letters in order in `hay`, starting at `from`: points for runs and word starts. */
function wordScore(hay: string, word: string, from: number): number | undefined {
  let score = -Math.min(2, from / 20), at = from - 1, last = from - 1;
  for (const ch of word) {
    const i = hay.indexOf(ch, at + 1);
    if (i < 0) return undefined;
    const wordStart = i === 0 || /[^a-z0-9]/.test(hay[i - 1]!);
    score += i === last + 1 && i !== from ? 3 : wordStart ? 2 : 1;
    if (i > at + 1 && i !== from) score -= Math.min(3, (i - at - 1) / 4);
    last = at = i;
  }
  return score;
}

/** Items matching `query`, best first; all of them, in order, for an empty query. */
export function searchPalette(items: PaletteItem[], query: string): PaletteItem[] {
  if (!query.trim()) return items;
  return items
    .map((it, i) => ({ it, i, s: fuzzyScore(query, it.label) ?? (fuzzyScore(query, `${it.group} ${it.label}`) ?? -Infinity) - 2 }))
    .filter((x) => x.s > -Infinity)
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.it);
}

export function Palette({ items, maxRows, onRun }: { items: PaletteItem[]; maxRows: number; onRun: (value: string) => void }): React.ReactElement {
  const active = useInputActive();
  const [query, setQuery] = useState("");
  const [ix, setIx] = useState(0);
  const hits = searchPalette(items, query);
  const cur = Math.min(ix, Math.max(0, hits.length - 1));
  const rows = Math.max(3, maxRows - 6);

  // Letters belong to the search field; arrows move the highlight.
  useInput((_input, key) => {
    if (key.upArrow) setIx(Math.max(0, cur - 1));
    else if (key.downArrow) setIx(Math.min(hits.length - 1, cur + 1));
    else if (key.pageUp) setIx(Math.max(0, cur - rows));
    else if (key.pageDown) setIx(Math.min(hits.length - 1, cur + rows));
  }, { isActive: active });

  const start = Math.max(0, Math.min(cur - Math.floor(rows / 2), hits.length - rows));
  const groupW = Math.min(28, Math.max(...items.map((i) => i.group.length), 0) + 2);
  return (
    <Panel title="Command palette">
      <Box>
        <Text color={C.accent}>{"> "}</Text>
        <TextField value={query} onChange={(v) => { setQuery(v); setIx(0); }} onSubmit={() => { if (hits[cur]) onRun(hits[cur]!.value); }} placeholder="type what you want to do: deploy, retro, theme, a project's name…" />
      </Box>
      <Box flexDirection="column" marginTop={1}>
        {hits.length === 0 ? <Text color={C.textMuted}>Nothing matches.</Text> : null}
        {hits.slice(start, start + rows).map((it, i) => (
          <SelRow key={it.value} sel={start + i === cur}>
            <Text color={C.textMuted}>{it.group.padEnd(groupW)}</Text>
            {it.label}
            {it.keys ? <Text color={C.textMuted}>{`  ${it.keys}`}</Text> : null}
          </SelRow>
        ))}
      </Box>
      <Box marginTop={1}><Text color={C.textMuted}>{`${hits.length} of ${items.length} · ↑↓ pick · Enter run · Esc close`}</Text></Box>
    </Panel>
  );
}
