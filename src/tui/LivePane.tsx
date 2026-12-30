// The work behind a card, while a build runs: what its role is saying and doing (streamed text,
// each tool call) and, for the Tester, the newest screenshot of the app. On kitty and Ghostty the
// screenshot is drawn in the pane; elsewhere the pane names it and `o` opens it.

import React, { useEffect } from "react";
import { Box, Text } from "ink";
import { basename } from "node:path";
import { C, ROLE_META } from "./components.js";
import { roleGlyph } from "./icons.js";
import { clock, type BoardTask } from "./Kanban.js";
import type { LiveFeed, LiveLine } from "../live-feed.js";
import { deleteImage, placeholderRows, showImage, MAX_CELLS } from "./inline-image.js";

/** Wrap one line to `width` columns at spaces (hard-cut words longer than a line). */
export function wrapLine(text: string, width: number): string[] {
  if (width <= 0) return [text];
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    let w = word;
    while (w.length > width) {
      if (line) { out.push(line); line = ""; }
      out.push(w.slice(0, width));
      w = w.slice(width);
    }
    if (!line) line = w;
    else if (line.length + 1 + w.length <= width) line += ` ${w}`;
    else { out.push(line); line = w; }
  }
  out.push(line);
  return out;
}

/** The last `rows` screen lines of the feed, wrapped to `width`. */
export function feedTail(lines: LiveLine[], width: number, rows: number): LiveLine[] {
  const out: LiveLine[] = [];
  for (let i = lines.length - 1; i >= 0 && out.length < rows; i--) {
    const l = lines[i]!;
    const wrapped = l.kind === "text" ? wrapLine(l.text, width) : [l.text.length > width ? `${l.text.slice(0, width - 1)}…` : l.text];
    for (let j = wrapped.length - 1; j >= 0 && out.length < rows; j--) out.unshift({ kind: l.kind, text: wrapped[j]! });
  }
  return out;
}

const IMAGE_ID = 0x50524f; // "PRO": one picture on screen at a time

/** The screenshot as placeholder text; sends the picture when the path or size changes. */
function InlineImage({ path, cols, rows }: { path: string; cols: number; rows: number }): React.ReactElement {
  useEffect(() => {
    showImage(IMAGE_ID, path, cols, rows);
    return () => { process.stdout.write(deleteImage(IMAGE_ID)); };
  }, [path, cols, rows]);
  return (
    <Box flexDirection="column" flexShrink={0}>
      {placeholderRows(IMAGE_ID, cols, rows).map((line, i) => <Text key={i} wrap="truncate">{line}</Text>)}
    </Box>
  );
}

export function LivePane({
  task,
  feed,
  height,
  width,
  images,
}: {
  task: BoardTask | undefined;
  feed: LiveFeed | undefined;
  /** Rows for the whole pane, border included. */
  height: number;
  /** Columns for the whole pane, border included. */
  width: number;
  /** The terminal can draw the screenshot. */
  images: boolean;
}): React.ReactElement {
  const inner = Math.max(1, height - 3); // border 2 + title bar 1
  const shot = feed?.shot;
  // A 1280×800 screenshot in cells about twice as tall as wide: columns ≈ rows × 3.2.
  const imgRows = Math.min(inner, MAX_CELLS);
  const imgCols = shot && images ? Math.min(MAX_CELLS, Math.round(imgRows * 3.2), Math.floor(width * 0.45)) : 0;
  const textWidth = Math.max(10, width - 4 - (imgCols ? imgCols + 2 : 0));
  const lines = feedTail(feed?.lines ?? [], textWidth, inner - (shot && !images ? 1 : 0));
  const title = task
    ? `${task.id} · ${task.title}`
    : "No task picked";
  const meta = task ? `${roleGlyph(task.capability)} ${ROLE_META[task.capability].label}${task.assignee ? ` · ${task.assignee}` : ""}${task.elapsedSec !== undefined && task.status === "running" ? ` · ${clock(task.elapsedSec)}` : ""}` : "";
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={C.border} height={height} flexShrink={0}>
      <Box backgroundColor={C.titleBar} paddingX={1} justifyContent="space-between" flexShrink={0}>
        <Box flexShrink={1}><Text bold color={C.text} wrap="truncate-end">{title}</Text></Box>
        <Box flexShrink={0} marginLeft={2}><Text color={C.textMuted}>{`${meta}   v details${shot ? " · o open screenshot" : ""}`}</Text></Box>
      </Box>
      <Box paddingX={1} flexGrow={1}>
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          {lines.length ? lines.map((l, i) => (
            <Text key={i} wrap="truncate-end" color={l.kind === "tool" ? C.accent : l.kind === "error" ? C.bad : l.kind === "note" ? C.dim : C.text}>{l.text || " "}</Text>
          )) : (
            <Text color={C.textMuted}>{task?.status === "pending" ? "Not started yet." : task?.status === "done" || task?.status === "skipped" ? "Finished before you opened this view (its transcript is on the Transcripts page)." : "Waiting for the first words…"}</Text>
          )}
          {shot && !images ? <Text color={C.textMuted} wrap="truncate-end">{`Screenshot: ${basename(shot)} · o opens it`}</Text> : null}
        </Box>
        {imgCols ? (
          <Box marginLeft={2} flexShrink={0}>
            <InlineImage path={shot!} cols={imgCols} rows={imgRows} />
          </Box>
        ) : null}
      </Box>
    </Box>
  );
}
