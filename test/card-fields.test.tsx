// Card fields: priority (MoSCoW), "done when" criteria and labels — on the board, in the build
// order, in what the Tester checks, and in what the PM writes.

import React, { useState } from "react";
import { render } from "ink-testing-library";
import { describe, it, expect } from "vitest";
import { runBacklog } from "../src/orchestrator.js";
import { lockRegistryToProvider } from "../src/roles.js";
import { DEFAULT_POLICY } from "../src/router.js";
import { flattenBacklog } from "../src/pm.js";
import { byPriority, cleanLabels, coercePriority, parkedIds } from "../src/priority.js";
import { EditBoard, filterCards } from "../src/tui/EditBoard.js";
import type { BoardTask } from "../src/tui/Kanban.js";
import type { RoleExecutor, Task } from "../src/types.js";

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, title: `task ${id}`, capability: "code", difficulty: "low", estTokens: { input: 5_000, output: 2_000 }, dependsOn: [], ...extra });

function fake(): { exec: RoleExecutor; calls: { id: string; context: string }[] } {
  const calls: { id: string; context: string }[] = [];
  const exec: RoleExecutor = async ({ task, contextText }) => {
    calls.push({ id: task.id, context: contextText });
    const verdict = task.capability === "test" || task.capability === "review" ? { passed: true, bugs: [], runtimeChecked: true } : undefined;
    return { finalText: `did ${task.id}`, files: [], cost: 0.01, verdict };
  };
  return { exec, calls };
}
const run = (tasks: Task[], exec: RoleExecutor) =>
  runBacklog(tasks, { policy: { ...DEFAULT_POLICY, backendMode: "api" }, execute: exec, registry: lockRegistryToProvider("anthropic") });

describe("priority", () => {
  it("builds must before should before could among ready tasks, board order within each", async () => {
    const { exec, calls } = fake();
    await run([task("A", { priority: "could" }), task("B"), task("C", { priority: "must" }), task("D", { priority: "must" })], exec);
    expect(calls.map((c) => c.id)).toEqual(["C", "D", "B", "A"]);
  });

  it("doesn't build a won't task or anything waiting on it, and keeps them on the board", async () => {
    const { exec, calls } = fake();
    const res = await run([task("A"), task("W", { priority: "wont" }), task("X", { dependsOn: ["W"] }), task("Y", { dependsOn: ["X"] })], exec);
    expect(calls.map((c) => c.id)).toEqual(["A"]);
    expect(res.halted).toBe(false);
    expect(res.tasks.map((t) => t.id).sort()).toEqual(["A", "W", "X", "Y"]);
    expect([...parkedIds(res.tasks)].sort()).toEqual(["W", "X", "Y"]);
  });

  it("reads the ways people and models spell it", () => {
    expect(["Must have", "M", "should", "Could-have", "Won't", "wont", "nah"].map(coercePriority)).toEqual(["must", "must", "should", "could", "wont", "wont", undefined]);
    expect(byPriority([{ priority: "could" as const }, {}, { priority: "must" as const }]).map((t) => t.priority)).toEqual(["must", undefined, "could"]);
  });
});

describe("done when", () => {
  it("the Tester gets the criteria of everything it tests, through reviews; the developer gets its own", async () => {
    const { exec, calls } = fake();
    await run([
      task("C1", { acceptance: ["Enter adds the item"] }),
      task("C2", { acceptance: ["the count updates"] }),
      task("R", { capability: "review", dependsOn: ["C1"] }),
      task("T", { capability: "test", dependsOn: ["R", "C2"] }),
    ], exec);
    const test = calls.find((c) => c.id === "T")!.context;
    expect(test).toContain("Acceptance criteria to check");
    expect(test).toContain("C1 task C1:\n- Enter adds the item");
    expect(test).toContain("C2 task C2:\n- the count updates");
    expect(calls.find((c) => c.id === "C1")!.context).not.toContain("Acceptance criteria");
  });
});

describe("the PM's backlog", () => {
  it("keeps criteria (a list or one string) and priority, and never parks work itself", () => {
    const [a, b, c] = flattenBacklog({ tasks: [
      { id: "T-01", title: "a", capability: "code", difficulty: "low", acceptance: ["x", " ", "y"], priority: "Must have" },
      { id: "T-02", title: "b", capability: "code", difficulty: "low", acceptance: "one; two", priority: "won't" },
      { id: "T-03", title: "c", capability: "test", difficulty: "low" },
    ] });
    expect(a).toMatchObject({ acceptance: ["x", "y"], priority: "must" });
    expect(b!.acceptance).toEqual(["one", "two"]);
    expect(b!.priority).toBeUndefined();
    expect(c!.acceptance).toBeUndefined();
  });
});

describe("on the board", () => {
  const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  function Board({ out }: { out: { tasks: Task[] } }) {
    const [tasks, setTasks] = useState([task("T-01"), task("T-02", { labels: ["ui"] })]);
    out.tasks = tasks;
    const view: BoardTask[] = tasks.map((t) => ({ ...t, status: "pending" }));
    return <EditBoard tasks={tasks} view={view} maxPerCol={5} footer="keys" onChange={setTasks} onBack={() => {}} onTyping={() => {}} />;
  }

  it("p cycles the priority, w sets criteria, # sets labels; the details pane shows them", async () => {
    const out = { tasks: [] as Task[] };
    const r = render(<Board out={out} />);
    await tick(100);
    const key = async (s: string) => { r.stdin.write(s); await tick(); };
    await key("p");
    expect(out.tasks[0]!.priority).toBe("must");
    for (const _ of [1, 2, 3]) await key("p");
    expect(out.tasks[0]!.priority).toBe("wont");
    await key("p");
    expect(out.tasks[0]!.priority).toBeUndefined();
    await key("w");
    await key("loads fast; works offline");
    await key("\r");
    expect(out.tasks[0]!.acceptance).toEqual(["loads fast", "works offline"]);
    await key("#");
    await key("#UI, mobile ui");
    await key("\r");
    expect(out.tasks[0]!.labels).toEqual(["ui", "mobile"]);
    expect(r.lastFrame()).toContain("#ui #mobile");
    expect(r.lastFrame()).toContain("loads fast · works offline");
    r.unmount();
  });

  it("the filter finds cards by label, priority and criteria", () => {
    const view: BoardTask[] = [
      { ...task("A", { labels: ["mobile"], priority: "must" }), status: "pending" },
      { ...task("B", { acceptance: ["works offline"] }), status: "pending" },
    ];
    expect(filterCards(view, "#mobile").map((t) => t.id)).toEqual(["A"]);
    expect(filterCards(view, "must").map((t) => t.id)).toEqual(["A"]);
    expect(filterCards(view, "offline").map((t) => t.id)).toEqual(["B"]);
    expect(cleanLabels("#UI, ui  mobile")).toEqual(["ui", "mobile"]);
  });
});
