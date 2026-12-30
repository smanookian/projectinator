// The work behind a card while a build runs: the live feed, the pane, and terminal images.

import React from "react";
import { render } from "ink-testing-library";
import { describe, it, expect } from "vitest";
import { appendLive, EMPTY_FEED, toLive, type LiveEntry, type LiveFeed } from "../src/live-feed.js";
import { LivePane, feedTail, wrapLine } from "../src/tui/LivePane.js";
import { inlineImagesSupported, placeholderRows, transmitImage } from "../src/tui/inline-image.js";
import type { BoardTask } from "../src/tui/Kanban.js";

const feed = (...entries: LiveEntry[]): LiveFeed => entries.reduce(appendLive, EMPTY_FEED);

describe("live feed", () => {
  it("turns Pi's events into text, tool calls and failures, and ignores the rest", () => {
    expect(toLive({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "Hi" } })).toEqual({ kind: "text", delta: "Hi" });
    expect(toLive({ type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: "hmm" } })).toBeNull();
    expect(toLive({ type: "tool_execution_start", toolName: "write", args: { path: "index.html", content: "…" } })).toEqual({ kind: "tool", name: "write", detail: "index.html" });
    expect(toLive({ type: "tool_execution_start", toolName: "bash", args: { command: "npm   test\n  --silent" } })).toEqual({ kind: "tool", name: "bash", detail: "npm test --silent" });
    expect(toLive({ type: "tool_execution_end", toolName: "edit", isError: true })).toEqual({ kind: "toolError", name: "edit" });
    expect(toLive({ type: "tool_execution_end", toolName: "edit", isError: false })).toBeNull();
    expect(toLive({ type: "turn_start" })).toBeNull();
  });

  it("joins streamed text into lines, keeps one blank line between paragraphs, and remembers the screenshot", () => {
    const f = feed(
      { kind: "start", round: 0, model: "claude-opus-5" },
      { kind: "text", delta: "Building the " },
      { kind: "text", delta: "page.\n\n\n\nNext" },
      { kind: "tool", name: "write", detail: "index.html" },
      { kind: "shot", path: "/p/.checks/T-9-r0-1280.png" },
    );
    expect(f.lines.map((l) => l.text)).toEqual(["Started · claude-opus-5", "Building the page.", "", "Next", "→ write index.html", "Screenshot taken"]);
    expect(f.shot).toBe("/p/.checks/T-9-r0-1280.png");
  });

  it("keeps only the newest lines", () => {
    const f = feed(...Array.from({ length: 400 }, (_, i): LiveEntry => ({ kind: "tool", name: `t${i}` })));
    expect(f.lines).toHaveLength(300);
    expect(f.lines.at(-1)!.text).toBe("→ t399");
  });
});

describe("live pane", () => {
  it("wraps text at spaces and shows the newest lines that fit", () => {
    expect(wrapLine("one two three four", 9)).toEqual(["one two", "three", "four"]);
    expect(wrapLine("abcdefghij", 4)).toEqual(["abcd", "efgh", "ij"]);
    const tail = feedTail([{ kind: "text", text: "aaa bbb ccc" }, { kind: "tool", text: "→ write a-very-long-file-name.html" }], 8, 3);
    expect(tail.map((l) => l.text)).toEqual(["aaa bbb", "ccc", "→ write…"]);
  });

  const task: BoardTask = { id: "T-09", capability: "test", title: "Test the app", status: "running", assignee: "Gemini 3.8 Flash", elapsedSec: 42 };

  it("shows the card, what its role is doing, and where the screenshot is when the terminal can't draw it", () => {
    const f = feed({ kind: "start", round: 0, model: "gemini" }, { kind: "tool", name: "check_app" }, { kind: "shot", path: "/p/.checks/T-09-r0-1280.png" });
    const { lastFrame } = render(<LivePane task={task} feed={f} height={10} width={100} images={false} />);
    const out = lastFrame()!;
    expect(out).toContain("T-09 · Test the app");
    expect(out).toContain("Tester · Gemini 3.8 Flash · 0:42");
    expect(out).toContain("→ check_app");
    expect(out).toContain("Screenshot: T-09-r0-1280.png · o opens it");
  });

  it("says when nothing has come in yet", () => {
    expect(render(<LivePane task={task} feed={undefined} height={8} width={80} images={false} />).lastFrame()).toContain("Waiting for the first words");
  });
});

describe("terminal images", () => {
  it("only on kitty or Ghostty, and not inside tmux", () => {
    expect(inlineImagesSupported({ TERM_PROGRAM: "ghostty" })).toBe(true);
    expect(inlineImagesSupported({ TERM: "xterm-kitty" })).toBe(true);
    expect(inlineImagesSupported({ TERM_PROGRAM: "ghostty", TMUX: "/tmp/tmux" })).toBe(false);
    expect(inlineImagesSupported({ TERM: "xterm-256color" })).toBe(false);
  });

  it("draws placeholder cells: the image id as the colour, row and column as diacritics", () => {
    const rows = placeholderRows(0x50524f, 3, 2);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.startsWith("\x1b[38;2;80;82;79m")).toBe(true);
    const cells = [...rows[1]!.replace(/\x1b\[[0-9;]*m/g, "")];
    // Each cell: U+10EEEE, the row's diacritic, the column's.
    expect(cells.map((c) => c.codePointAt(0)!.toString(16))).toEqual(["10eeee", "30d", "305", "10eeee", "30d", "30d", "10eeee", "30d", "30e"]);
  });

  it("sends the picture in 4 KB chunks, the first one placing it", () => {
    const esc = transmitImage(7, Buffer.alloc(6000, 1), 20, 6);
    const chunks = esc.split("\x1b\\").filter(Boolean);
    expect(chunks.length).toBe(2);
    expect(chunks[0]).toMatch(/^\x1b_Ga=T,U=1,f=100,i=7,c=20,r=6,q=2,m=1;/);
    expect(chunks[1]).toMatch(/^\x1b_Gm=0,q=2;/);
  });
});
