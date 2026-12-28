// The command palette (fuzzy search over everything the app can do) and the board's card filter.

import React from "react";
import { render } from "ink-testing-library";
import { describe, it, expect } from "vitest";
import { fuzzyScore, searchPalette, Palette, type PaletteItem } from "../src/tui/Palette.js";
import { EditBoard, filterCards } from "../src/tui/EditBoard.js";
import type { BoardTask } from "../src/tui/Kanban.js";
import type { Task } from "../src/types.js";

const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const DOWN = "\u001b[B", ENTER = "\r", ESC = "\u001b";

const items: PaletteItem[] = [
  { group: "Project · Ship", label: "Deploy (Cloudflare, Vercel, Netlify)", value: "act:deploy" },
  { group: "Project · Reports", label: "Retro (build summary)", value: "act:retro" },
  { group: "Project · Reports", label: "Export a status report (PDF, Word, PowerPoint)", value: "act:exportReport" },
  { group: "App", label: "Theme", value: "go:theme" },
  { group: "Open project", label: "A recipe box", value: "project:/p/recipes" },
];

describe("command palette search", () => {
  it("matches letters in order, and prefers runs and word starts", () => {
    expect(fuzzyScore("dpl", "Deploy")).toBeDefined();
    expect(fuzzyScore("ldp", "Deploy")).toBeUndefined();
    expect(fuzzyScore("rep", "Report")!).toBeGreaterThan(fuzzyScore("rep", "Retro export plan")!);
  });

  it("every word must match; the best match comes first", () => {
    expect(searchPalette(items, "status pdf").map((i) => i.value)).toEqual(["act:exportReport"]);
    expect(searchPalette(items, "retro")[0]!.value).toBe("act:retro");
    expect(searchPalette(items, "recipe")[0]!.value).toBe("project:/p/recipes");
    // The group counts too, a little: "ship" finds Deploy.
    expect(searchPalette(items, "ship").map((i) => i.value)).toEqual(["act:deploy"]);
    expect(searchPalette(items, "")).toHaveLength(items.length);
  });

  it("Enter runs the highlighted match", async () => {
    let ran = "";
    const r = render(<Palette items={items} maxRows={20} onRun={(v) => { ran = v; }} />);
    await tick(100);
    r.stdin.write("re");
    await tick();
    r.stdin.write(DOWN);
    await tick();
    r.stdin.write(ENTER);
    await tick();
    expect(ran).toBe(searchPalette(items, "re")[1]!.value);
    r.unmount();
  });
});

const task = (id: string, title: string, epic: string, extra: Partial<Task> = {}): Task => ({ id, title, epic, capability: "code", difficulty: "low", estTokens: { input: 1, output: 1 }, ...extra });
const card = (t: Task, status: BoardTask["status"] = "pending"): BoardTask => ({ ...t, status });

describe("board filter", () => {
  const tasks = [
    task("T-01", "Save recipes", "Storage"),
    task("T-02", "Search by ingredient", "Search", { dependsOn: ["T-01"] }),
    task("T-03", "Test the search", "Search", { capability: "test", dependsOn: ["T-02"] }),
  ];
  const view = [card(tasks[0]!, "done"), card(tasks[1]!), card(tasks[2]!)];

  it("keeps cards matching every word, in the column they have on the whole board", () => {
    expect(filterCards(view, "search").map((t) => t.id)).toEqual(["T-02", "T-03"]);
    expect(filterCards(view, "search tester").map((t) => t.id)).toEqual(["T-03"]); // role
    expect(filterCards(view, "storage").map((t) => t.id)).toEqual(["T-01"]); // epic
    // T-03 waits on T-02, which isn't done: still Backlog when T-02 is filtered out.
    expect(filterCards(view, "test the")[0]!.column).toBe("backlog");
    expect(filterCards(view, "  ")).toBe(view);
  });

  it("/ filters as you type, Enter keeps it, Esc clears it before leaving the board", async () => {
    let left = false;
    const r = render(
      <EditBoard tasks={tasks} view={view} doneIds={new Set(["T-01"])} maxPerCol={5} footer="keys" onChange={() => {}} onBack={() => { left = true; }} onTyping={() => {}} />,
    );
    await tick(100);
    const key = async (s: string) => { r.stdin.write(s); await tick(); };
    await key("/");
    await key("ingredient");
    expect(r.lastFrame()).toContain("T-02");
    expect(r.lastFrame()).toMatch(/Done · 0/); // T-01 (done) is filtered out
    await key(ENTER);
    expect(r.lastFrame()).toMatch(/Filter: ingredient · 1 of 3 cards/);
    await key(ESC);
    expect(left).toBe(false);
    expect(r.lastFrame()).toMatch(/Done · 1/);
    await key(ESC);
    expect(left).toBe(true);
    r.unmount();
  });
});
