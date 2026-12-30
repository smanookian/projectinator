// Cumulative flow on Reports, and WIP limits and epic colours on the board.

import React, { useState } from "react";
import { render } from "ink-testing-library";
import { describe, it, expect } from "vitest";
import { computeFlow } from "../src/cfd.js";
import type { BuildState } from "../src/build-state.js";
import { Kanban, epicColors, type BoardTask } from "../src/tui/Kanban.js";
import { EditBoard } from "../src/tui/EditBoard.js";
import type { Task, TaskOutcome } from "../src/types.js";

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, title: `task ${id}`, capability: "code", difficulty: "low", estTokens: { input: 1, output: 1 }, dependsOn: [], ...extra });
const run = (taskId: string, extra: Partial<TaskOutcome> = {}): TaskOutcome =>
  ({ taskId, capability: "code", provider: "anthropic", modelId: "m", round: 0, finalText: "", files: [], cost: 0.1, ...extra });
// Every task planned up front (joined at step 0), as a saved project records it.
const state = (tasks: Task[], outcomes: TaskOutcome[]): BuildState =>
  ({ id: "p", tasks, outcomes, totalCost: 0, status: "running", scopeAt: Object.fromEntries(tasks.map((t) => [t.id, 0])) });

describe("cumulative flow", () => {
  const tasks = [task("A"), task("B", { dependsOn: ["A"] }), task("C"), task("W", { priority: "wont" })];

  it("by run when runs weren't timed: Backlog waits on a task, Ready could start, a failed run stays In progress", () => {
    const f = computeFlow(state(tasks, [run("A"), run("C", { error: "boom" }), run("C")]));
    expect(f.axis).toBe("step");
    const strip = f.points.map(({ backlog, ready, inProgress, done }) => [backlog, ready, inProgress, done]);
    // W ("won't") is left out entirely.
    expect(strip).toEqual([[1, 2, 0, 0], [0, 2, 0, 1], [0, 1, 1, 1], [0, 1, 0, 2]]);
    expect(f.peak.ready).toBe(2);
    expect(f.insight).toMatch(/^Work waited most in Ready/);
  });

  it("over time when every run was timed: a running task counts as In progress", () => {
    const f = computeFlow(state(tasks.slice(0, 3), [
      run("A", { startedAt: 1000, endedAt: 1100 }),
      run("C", { startedAt: 1100, endedAt: 1200 }),
    ]), 5);
    expect(f.axis).toBe("time");
    expect(f.points.map((p) => p.x)).toEqual([1000, 1050, 1100, 1150, 1200]);
    expect(f.points[1]).toMatchObject({ inProgress: 1, ready: 1, backlog: 1, done: 0 });
    expect(f.points[3]).toMatchObject({ inProgress: 1, ready: 1, done: 1 });
    expect(f.points[4]).toMatchObject({ done: 2, ready: 1, backlog: 0 });
  });

  it("has nothing to say before anything ran", () => {
    expect(computeFlow(state(tasks, [])).insight).toBeUndefined();
  });
});

describe("WIP limits and epic colours", () => {
  const cards: BoardTask[] = [
    { id: "T-1", capability: "code", title: "one", epic: "A", status: "running" },
    { id: "T-2", capability: "code", title: "two", epic: "B", status: "running" },
    { id: "T-3", capability: "code", title: "three", epic: "A", status: "pending" },
  ];

  it("a column over its limit says so in its title", () => {
    const out = render(<Kanban tasks={cards} wip={{ inProgress: 1, notStarted: 3 }} />).lastFrame()!;
    expect(out).toContain("In progress · 2/1!");
    expect(out).toContain("Not started · 1/3");
    expect(out).not.toContain("1/3!");
  });

  it("colours follow the epics' order on the whole board, so a filter doesn't repaint them", () => {
    const all = epicColors(cards);
    expect(all.size).toBe(2);
    expect(epicColors([cards[1]!])).not.toEqual(all); // filtered alone, B would take A's colour…
    const r = render(<Kanban tasks={[cards[1]!]} epicSource={cards} />).lastFrame()!;
    expect(r).toContain("▌"); // …so the board keeps the whole board's mapping (and shows strips)
  });

  it("W sets the limit of the selected card's column; empty clears it; Done has none", async () => {
    const tick = (ms = 60) => new Promise((res) => setTimeout(res, ms));
    const calls: [string, number | undefined][] = [];
    function Board() {
      const [tasks] = useState([task("T-1"), task("T-2", { dependsOn: ["T-1"] })]);
      const view: BoardTask[] = tasks.map((t) => ({ ...t, status: t.id === "T-1" ? "done" : "pending" }));
      return <EditBoard tasks={tasks} view={view} maxPerCol={5} footer="keys" onChange={() => {}} onBack={() => {}} onTyping={() => {}} wip={{}} onWip={(c, n) => calls.push([c, n])} />;
    }
    const r = render(<Board />);
    await tick(100);
    const key = async (s: string) => { r.stdin.write(s); await tick(); };
    // The first card is T-2 in Not started (its dependency is done).
    await key("W");
    expect(r.lastFrame()).toContain("WIP limit for Not started");
    await key("3");
    await key("\r");
    await key("W");
    await key("\r");
    expect(calls).toEqual([["notStarted", 3], ["notStarted", undefined]]);
    await key("l"); // over to Done
    await key("W");
    expect(r.lastFrame()).toContain("Done has no WIP limit");
    r.unmount();
  });
});
