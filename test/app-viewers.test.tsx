// Drive the real <App/> to the two pagers (Transcripts, History → diff) with on-disk
// fixture projects. Both live in ONE file on purpose: they mutate the shared
// .workspace/tui directory, and vitest runs files in parallel — a sibling's cleanup
// mid-navigation re-renders the Projects list and resets the cursor.
//
// Regression pinned here: the pagers must fit the 24-row frame. When the page size
// ignored the frame chrome, Yoga squeezed a row and two lines rendered on top of each
// other ("Used a gradient background.tered card.").

import React from "react";
import { render } from "ink-testing-library";
import { describe, it, expect } from "vitest";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import App from "../src/tui/App.js";
import { projectRoot, tuiRoot } from "../src/tui/engine.js";
import { initRepo, commitTask, history, commitDiff } from "../src/git.js";

const DOWN = "\u001b[B";
const ENTER = "\r";
const PGDN = "\u001b[6~";
const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
/** Poll until `pred` holds (Ink processes stdin asynchronously; under parallel-worker
 *  load a fixed delay is not enough and a walker would overshoot the menu row). */
async function until(pred: () => boolean, frame: () => string, timeoutMs = 2000): Promise<boolean> {
  const t0 = Date.now();
  while (!pred()) {
    if (Date.now() - t0 > timeoutMs) {
      if (timeoutMs >= 2000) throw new Error(`timed out waiting for the UI\n${frame()}`);
      return false;
    }
    await tick(10);
  }
  return true;
}
const hasGit = spawnSync("git", ["--version"]).status === 0;

/** Mount the app with a key present (→ "Ready" setup screen) and a menu walker. */
function mountApp() {
  const prevKey = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY ||= "test";
  const { lastFrame, stdin, unmount } = render(<App />);
  const frame = () => lastFrame() ?? "";
  const highlighted = () => frame().split("\n").find((l) => /^[\s│]*→ /.test(l)) ?? "";
  /** Move down until `label` is the highlighted row, press Enter, wait for the screen to change. */
  const pick = async (label: string) => {
    await until(() => highlighted() !== "", frame); // a menu is on screen (rows may scroll)
    // A menu's useInput subscribes one tick after it renders; a keypress sent before
    // that is dropped, so resend DOWN whenever the highlight doesn't move.
    for (let i = 0; i < 40 && !highlighted().includes(label); i++) {
      const before = highlighted();
      stdin.write(DOWN);
      await until(() => highlighted() !== before, frame, 150);
    }
    if (!highlighted().includes(label)) throw new Error(`menu item not reachable: ${label}\n${frame()}`);
    const before = frame();
    for (let i = 0; i < 10 && frame() === before; i++) {
      stdin.write(ENTER);
      await until(() => frame() !== before, frame, 150);
    }
    if (frame() === before) throw new Error(`Enter did nothing on: ${label}\n${frame()}`);
  };
  const close = () => { unmount(); if (prevKey === undefined) delete process.env.OPENROUTER_API_KEY; };
  return { frame, stdin, pick, close };
}

const fixtureDir = (slug: string) => join(tuiRoot(), slug);

describe("transcript viewer", () => {
  it("renders every line intact inside the frame and pages", async () => {
    const dir = fixtureDir("test-transcript-fixture");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "build-state.json"), JSON.stringify({
      id: "test-transcript-fixture", idea: "transcript fixture", status: "complete", totalCost: 0.25,
      tasks: [{ id: "C-1", title: "Build index.html", capability: "code", difficulty: "low", dependsOn: [], estTokens: { input: 1, output: 1 } }],
      outcomes: [{
        taskId: "C-1", capability: "code", provider: "anthropic", modelId: "claude-opus-5", round: 0, cost: 0.25, files: ["index.html"],
        finalText: ["FIRST-LINE-MARKER centered card.", "SECOND-LINE-MARKER gradient.", ...Array.from({ length: 40 }, (_, i) => `detail ${i + 1}`)].join("\n"),
      }],
    }));
    const app = mountApp();
    try {
      await tick(150);
      await app.pick("Start a build");
      await app.pick("Projects (");
      await app.pick("transcript fixture");
      await app.pick("Transcripts (what each role said)");
      await app.pick("C-1");
      const f = app.frame();
      expect(f).toContain("FIRST-LINE-MARKER centered card.");
      expect(f).toContain("SECOND-LINE-MARKER gradient.");
      expect(f).not.toContain("gradient.tered"); // the overlap symptom
      expect(f.split("\n").length).toBeLessThanOrEqual(24);
      const m = f.match(/lines 1–(\d+) of 44/); // 42 text lines + blank + "Files after this run"
      expect(m).not.toBeNull();
      app.stdin.write(PGDN);
      await tick();
      expect(app.frame()).toContain(`lines ${Number(m![1]) + 1}–`);
    } finally {
      app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("transcript split pane", () => {
  // The run list stays beside the text on a wide terminal and ←/→ walk it, so reading several
  // transcripts isn't a round-trip through the picker each time.
  const RIGHT = "\u001b[C";
  const LEFT = "\u001b[D";

  it("←/→ move between runs without leaving the viewer, and the list shows which is open", async () => {
    const dir = fixtureDir("test-split-fixture");
    mkdirSync(dir, { recursive: true });
    const runs = [
      { taskId: "S-1", capability: "design", finalText: "ALPHA-MARKER the spec" },
      { taskId: "S-2", capability: "code", finalText: "BRAVO-MARKER the code" },
      { taskId: "S-3", capability: "test", finalText: "CHARLIE-MARKER the test" },
    ];
    writeFileSync(join(dir, "build-state.json"), JSON.stringify({
      id: "test-split-fixture", idea: "split fixture", status: "complete", totalCost: 0.3,
      tasks: runs.map((r) => ({ id: r.taskId, title: `${r.taskId} title`, capability: r.capability, difficulty: "low", dependsOn: [], estTokens: { input: 1, output: 1 } })),
      outcomes: runs.map((r) => ({ ...r, provider: "anthropic", modelId: "claude-opus-5", round: 0, cost: 0.1, files: [] })),
    }));
    const app = mountApp();
    try {
      await tick(150);
      await app.pick("Start a build");
      await app.pick("Projects (");
      await app.pick("split fixture");
      await app.pick("Transcripts (what each role said)");
      await app.pick("S-1");
      expect(app.frame()).toContain("ALPHA-MARKER");
      expect(app.frame()).toContain("run 1 of 3");

      app.stdin.write(RIGHT);
      await until(() => app.frame().includes("BRAVO-MARKER"), app.frame);
      expect(app.frame()).toContain("run 2 of 3");
      expect(app.frame()).not.toContain("ALPHA-MARKER"); // the text really switched

      app.stdin.write(LEFT);
      await until(() => app.frame().includes("ALPHA-MARKER"), app.frame);
      expect(app.frame()).toContain("run 1 of 3");
    } finally {
      app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // NOTE: the narrow fallback (termCols < 100 hides the side list) is NOT covered here.
  // ink-testing-library renders through its own stdout pinned at 100 columns and ignores a
  // custom one, so a width assertion would pass or fail for the wrong reason. Don't add one
  // back without a harness that actually controls the width.

  it("stops at the ends instead of wrapping", async () => {
    const dir = fixtureDir("test-split-edge");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "build-state.json"), JSON.stringify({
      id: "test-split-edge", idea: "edge fixture", status: "complete", totalCost: 0.2,
      tasks: [
        { id: "E-1", title: "one", capability: "code", difficulty: "low", dependsOn: [], estTokens: { input: 1, output: 1 } },
        { id: "E-2", title: "two", capability: "code", difficulty: "low", dependsOn: [], estTokens: { input: 1, output: 1 } },
      ],
      outcomes: [
        { taskId: "E-1", capability: "code", provider: "anthropic", modelId: "claude-opus-5", round: 0, cost: 0.1, files: [], finalText: "FIRST-RUN-MARKER" },
        { taskId: "E-2", capability: "code", provider: "anthropic", modelId: "claude-opus-5", round: 0, cost: 0.1, files: [], finalText: "LAST-RUN-MARKER" },
      ],
    }));
    const app = mountApp();
    try {
      await tick(150);
      await app.pick("Start a build");
      await app.pick("Projects (");
      await app.pick("edge fixture");
      await app.pick("Transcripts (what each role said)");
      await app.pick("E-1");
      app.stdin.write(LEFT); // already at the first run
      await tick(80);
      expect(app.frame(), "left at the first run wrapped to the last").toContain("FIRST-RUN-MARKER");
      app.stdin.write(RIGHT);
      await until(() => app.frame().includes("LAST-RUN-MARKER"), app.frame);
      app.stdin.write(RIGHT); // already at the last run
      await tick(80);
      expect(app.frame(), "right at the last run wrapped to the first").toContain("LAST-RUN-MARKER");
      expect(app.frame().split("\n").length).toBeLessThanOrEqual(24);
    } finally {
      app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe.skipIf(!hasGit)("commit diff", () => {
  const dir = fixtureDir("test-diff-fixture");

  function fixture(): string {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "build-state.json"), JSON.stringify({
      id: "test-diff-fixture", idea: "diff fixture", status: "complete", totalCost: 0.1,
      tasks: [{ id: "C-1", title: "Build index.html", capability: "code", difficulty: "low", dependsOn: [], estTokens: { input: 1, output: 1 } }],
      outcomes: [],
    }));
    initRepo(dir);
    writeFileSync(join(dir, "index.html"), "<h1>ADDED-LINE-MARKER</h1>\n");
    return commitTask(dir, "C-1", "Build index.html")!;
  }

  it("commitDiff returns the stat and the patch for a task commit", () => {
    const hash = fixture();
    try {
      const d = commitDiff(dir, hash);
      expect(d.stat.join("\n")).toMatch(/index\.html.*\|/);
      expect(d.patch).toContain("+<h1>ADDED-LINE-MARKER</h1>");
      expect(history(dir)[0]!.hash).toBe(hash);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("History → pick a commit → the diff renders inside the frame", async () => {
    fixture();
    const app = mountApp();
    try {
      await tick(150);
      await app.pick("Start a build");
      await app.pick("Projects (");
      await app.pick("diff fixture");
      await app.pick("History (per-task commits)");
      await app.pick("C-1: Build index.html");
      const first = app.frame();
      expect(first).toMatch(/index\.html.*\|/); // the --stat line, page 1
      expect(first.split("\n").length).toBeLessThanOrEqual(24);
      app.stdin.write(PGDN); // → the hunk
      await tick();
      expect(app.frame()).toContain("+<h1>ADDED-LINE-MARKER</h1>");
    } finally {
      app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("import an existing folder", () => {
  it("Home → Import → path → lands on the project screen with Add-to-backlog available", async () => {
    const src = join(projectRoot(), ".workspace", "tui-import-src");
    rmSync(src, { recursive: true, force: true });
    mkdirSync(src, { recursive: true });
    writeFileSync(join(src, "index.html"), "<h1>hi</h1>");
    const app = mountApp();
    let dir: string | undefined;
    try {
      await tick(150);
      await app.pick("Start a build");
      await app.pick("Import an existing folder");
      await until(() => app.frame().includes("Import an existing folder as a project"), app.frame);
      // Same race as menus: the input subscribes a tick after render. Type, verify, retry.
      for (let i = 0; i < 10 && !app.frame().includes(src.slice(-12)); i++) {
        app.stdin.write(src);
        await until(() => app.frame().includes(src.slice(-12)), app.frame, 150);
      }
      expect(app.frame()).toContain(src.slice(-12));
      app.stdin.write(ENTER);
      await until(() => app.frame().includes("Imported 1 file"), app.frame);
      const f = app.frame();
      expect(f).toContain("Add to backlog");
      expect(f).toContain("Imported: tui-import-src");
      dir = join(tuiRoot(), "imported-tui-import-src");
      expect(existsSync(join(dir, "index.html"))).toBe(true);
    } finally {
      app.close();
      rmSync(src, { recursive: true, force: true });
      if (dir) rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("sprints & burndown", () => {
  it("shows one row per sprint with velocity, and ←/→ switches the burndown between sprints", async () => {
    const dir = fixtureDir("test-sprints-fixture");
    mkdirSync(dir, { recursive: true });
    const task = (id: string) => ({ id, title: id, capability: "code", difficulty: "low", dependsOn: [], estTokens: { input: 1, output: 1 } });
    const out = (taskId: string, cost: number) => ({ taskId, capability: "code", provider: "anthropic", modelId: "m", round: 0, cost, files: [], finalText: "" });
    writeFileSync(join(dir, "build-state.json"), JSON.stringify({
      id: "test-sprints-fixture", idea: "sprints fixture", status: "complete", totalCost: 0.3,
      tasks: [task("S1-A"), task("S1-B"), task("S2-C")],
      outcomes: [out("S1-A", 0.1), out("S1-B", 0.1), out("S2-C", 0.1)],
      sprints: [
        { n: 1, startedAt: 1000, endedAt: 121_000, taskIds: ["S1-A", "S1-B", "S2-C"], outcomeStart: 0, outcomeEnd: 2, status: "halted" },
        { n: 2, startedAt: 200_000, endedAt: 230_000, taskIds: ["S2-C"], outcomeStart: 2, outcomeEnd: 3, status: "complete" },
      ],
    }));
    const app = mountApp();
    try {
      await tick(150);
      await app.pick("Start a build");
      await app.pick("Projects (");
      await app.pick("sprints fixture");
      await app.pick("Sprints & burndown");
      const f = app.frame();
      expect(f).toMatch(/S1\s+3\s+2\s+0\s+\$0\.20\s+2m\s+halted/);
      expect(f).toMatch(/→ S2\s+1\s+1\s+0\s+\$0\.10\s+30s/);
      expect(f).toContain("Velocity: 1.5 tasks per sprint");
      expect(f).toContain("Burndown — sprint 2"); // latest by default
      expect(f).toContain("S2-C");
      app.stdin.write("\u001b[D"); // ←
      await until(() => app.frame().includes("Burndown — sprint 1"), app.frame);
      expect(app.frame()).toContain("S1-B");
      expect(app.frame()).not.toContain("S2-C ");
    } finally {
      app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

// Navigation audit: every project sub-screen must open, render something, and give Esc back.
// This is the class of bug manual clicking kept finding (a screen that crashes on render, or
// traps you with a dead Esc) and that per-screen tests never covered.
describe.skipIf(!hasGit)("project screen audit", () => {
  const ESC = "\u001b";
  // Read-only screens only — nothing that spends money, starts a server or writes files.
  const SCREENS = [
    "Board (view",
    "Retro (build summary)",
    "Sprints & burndown",
    "History (per-task commits)",
    "Transcripts (what each role said)",
    "Export (Markdown",
    "Deploy (Cloudflare",
    "Publish to GitHub",
    "Budget cap:",
    "Save as template",
    "Rename",
    // Delete has no screen any more: it deletes at once, u undoes (test/undo.test.tsx).
  ];
  it("every project sub-screen opens and Esc comes back", async () => {
    const dir = fixtureDir("test-audit-fixture");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), "<h1>audit</h1>");
    writeFileSync(join(dir, "build-state.json"), JSON.stringify({
      id: "test-audit-fixture", idea: "audit fixture", status: "complete", totalCost: 0.12,
      tasks: [
        { id: "T-01", title: "Build it", capability: "code", difficulty: "low", dependsOn: [], epic: "Core", estTokens: { input: 1, output: 1 } },
        { id: "T-02", title: "Test it", capability: "test", difficulty: "low", dependsOn: ["T-01"], epic: "Core", estTokens: { input: 1, output: 1 } },
      ],
      outcomes: [
        { taskId: "T-01", capability: "code", provider: "anthropic", modelId: "claude-opus-5", round: 0, cost: 0.07, files: ["index.html"], finalText: "built the page" },
        { taskId: "T-02", capability: "test", provider: "google", modelId: "gemini-3.8-flash", round: 0, cost: 0.05, files: [], finalText: "looks good",
          verdict: { passed: true, runtimeChecked: true, bugs: [] } },
      ],
    }));
    // Own git repo, or `git remote` walks up to the projectinator checkout and the Ship group
    // offers "Open a pull request" for THIS repo instead of "Publish to GitHub".
    initRepo(dir);
    commitTask(dir, "T-01", "Build it");
    const app = mountApp();
    try {
      await tick(150);
      await app.pick("Start a build");
      await app.pick("Projects (");
      await app.pick("audit fixture");
      // The menu has to stay usable on a short terminal. It used to spend its row budget on
      // group headers and render a SINGLE item (and the roster panel pushed the screen past
      // the viewport, which made the clipped frame overlap rows).
      // Count whatever slice of the menu is on screen — it scrolls, so which items show
      // depends on the window, but the bug rendered exactly ONE.
      const shown = [
        "Add to backlog", "Board (view", "Add a file / image", "Preview in browser",
        "Retro (build summary)", "Sprints & burndown", "History (per-task commits)",
        "Transcripts (what each role said)", "Deploy (Cloudflare", "Export (Markdown",
        "Share (zip", "Publish to GitHub", "Budget cap:", "Save as template", "Rename",
        "Duplicate", "Delete", "Back",
      ].filter((l) => app.frame().includes(l));
      expect(shown.length, `menu collapsed on a short terminal (only ${shown.length} item(s) visible)`).toBeGreaterThanOrEqual(4);
      // If the roster panel does render, its rows must be intact (they used to overlap).
      if (app.frame().includes("Your team")) {
        for (const role of ["Project manager", "Designer", "Developer", "Reviewer", "Tester", "Runner"]) {
          expect(app.frame(), `roster row corrupted: ${role}`).toContain(role);
        }
      }
      for (const label of SCREENS) {
        await app.pick(label);
        expect(app.frame().trim().length, `${label} rendered (almost) nothing`).toBeGreaterThan(40);
        app.stdin.write(ESC);
        // Dialogs float over the project page, so its header stays visible while one is open;
        // "back" means the status bar names the project screen again.
        const back = await until(() => app.frame().includes("● complete") && app.frame().includes("· Project ·"), app.frame, 1500);
        expect(back, `Esc did not come back from ${label}`).toBe(true);
      }
    } finally {
      app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 90_000);
});

describe("sidebar (wide terminal)", () => {
  it("tab focuses the sidebar, the page ignores arrows meanwhile, and Enter opens a project", async () => {
    const dir = fixtureDir("test-sidebar-fixture");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "build-state.json"), JSON.stringify({
      id: "test-sidebar-fixture", idea: "sidebar fixture", status: "complete", totalCost: 0.12, tasks: [], outcomes: [],
    }));
    const prevKey = process.env.OPENROUTER_API_KEY;
    process.env.OPENROUTER_API_KEY ||= "test";
    const r = render(<App />);
    const frame = () => r.lastFrame() ?? "";
    const so = r.stdout as unknown as { emit: (e: string) => void };
    Object.defineProperty(so, "columns", { value: 140, configurable: true });
    Object.defineProperty(so, "rows", { value: 40, configurable: true });
    so.emit("resize");
    const cursorRow = () => frame().split("\n").find((l) => /^[\s│]*→ /.test(l)) ?? "";
    try {
      await until(() => cursorRow().includes("Start a build"), frame);
      r.stdin.write(ENTER);
      await until(() => frame().includes("tab sidebar"), frame);
      // Focus the sidebar: the page's menu loses its `→`, the sidebar gets one.
      for (let i = 0; i < 10 && !frame().includes("Enter open"); i++) { r.stdin.write("\t"); await until(() => frame().includes("Enter open"), frame, 200); }
      const pageRowsBefore = frame().split("\n").filter((l) => l.includes("Compare models")).join();
      for (let i = 0; i < 40 && !cursorRow().includes("sidebar fixture"); i++) {
        const before = cursorRow();
        r.stdin.write(DOWN);
        await until(() => cursorRow() !== before, frame, 150);
      }
      expect(cursorRow()).toContain("sidebar fixture");
      expect(frame().split("\n").filter((l) => l.includes("Compare models")).join(), "page menu moved while the sidebar had focus").toBe(pageRowsBefore);
      r.stdin.write(ENTER);
      await until(() => frame().includes("sidebar fixture · Project"), frame);
      // The page sits right of the sidebar, so its `→` row follows the sidebar's text.
      expect(frame(), "focus returns to the page").toMatch(/│\s*→ Add to backlog/);
      expect(frame()).not.toMatch(/^[\s│]*→ /m); // and the sidebar shows no cursor
      // \ hides the sidebar (the page takes the width, the status bar says how to get it back)
      // and shows it again.
      r.stdin.write("\\");
      await until(() => !frame().includes("▾ Your team"), frame);
      expect(frame()).toContain("\\ sidebar");
      r.stdin.write("\\");
      await until(() => frame().includes("▾ Your team"), frame);
      // Shortcuts work while the sidebar has focus, too.
      r.stdin.write("\t");
      await until(() => frame().includes("Enter open"), frame);
      r.stdin.write("S");
      await until(() => frame().includes("▾ Models & providers"), frame);
    } finally {
      r.unmount();
      if (prevKey === undefined) delete process.env.OPENROUTER_API_KEY;
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

