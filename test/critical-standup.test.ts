import { describe, expect, it } from "vitest";
import { computeCriticalPath } from "../src/critical-path.js";
import { computeStandup } from "../src/standup.js";
import type { BuildState } from "../src/build-state.js";
import type { Task, TaskOutcome } from "../src/types.js";

const MIN = 60_000;

describe("critical path", () => {
  // A(2) → B(5) → D(1) and A → C(1) → D: the chain through B sets the finish; C can slip 4 min.
  const tasks = [
    { id: "A", ms: 2 * MIN },
    { id: "B", dependsOn: ["A"], ms: 5 * MIN },
    { id: "C", dependsOn: ["A"], ms: 1 * MIN },
    { id: "D", dependsOn: ["B", "C"], ms: 1 * MIN },
  ];

  it("finds the longest chain, its length, and how long the others can slip", () => {
    const cp = computeCriticalPath(tasks);
    expect(cp.path).toEqual(["A", "B", "D"]);
    expect(cp.length).toBe(8 * MIN);
    expect(cp.nodes.C!.slack).toBe(4 * MIN);
    expect(cp.nodes.C!.critical).toBe(false);
    expect(cp.nodes.A!.blocks).toBe(3);
    expect(cp.levels).toEqual([["A"], ["B", "C"], ["D"]]);
  });

  it("treats dependencies that are already done as satisfied", () => {
    const cp = computeCriticalPath([{ id: "X", dependsOn: ["done-1"], ms: MIN }, { id: "Y", dependsOn: ["X"], ms: MIN }]);
    expect(cp.path).toEqual(["X", "Y"]);
    expect(cp.levels[0]).toEqual(["X"]);
  });

  it("counts steps when nothing is timed, and fills unknown times with the median", () => {
    const untimed = computeCriticalPath(tasks.map(({ ms: _ms, ...t }) => t));
    expect(untimed.timed).toBe(false);
    expect(untimed.length).toBe(3);
    const partly = computeCriticalPath([{ id: "A", ms: 4 * MIN }, { id: "B", dependsOn: ["A"] }]);
    expect(partly.length).toBe(8 * MIN);
  });

  it("leaves a dependency loop out instead of hanging", () => {
    const cp = computeCriticalPath([{ id: "P", dependsOn: ["Q"], ms: MIN }, { id: "Q", dependsOn: ["P"], ms: MIN }, { id: "R", ms: MIN }]);
    expect(cp.cyclic.sort()).toEqual(["P", "Q"]);
    expect(cp.path).toEqual(["R"]);
  });
});

describe("standup", () => {
  const task = (id: string, dependsOn: string[] = [], capability: Task["capability"] = "code"): Task =>
    ({ id, title: `Task ${id}`, capability, difficulty: "low", estTokens: { input: 1, output: 1 }, dependsOn });
  const run = (taskId: string, endedAt: number, extra: Partial<TaskOutcome> = {}): TaskOutcome =>
    ({ taskId, capability: "code", provider: "anthropic", modelId: "m", round: 0, finalText: "", files: [], cost: 0.1, startedAt: endedAt - MIN, endedAt, ...extra });
  const state = (outcomes: TaskOutcome[], status: BuildState["status"] = "running"): BuildState => ({
    id: "p", tasks: [task("T-1"), task("T-2", ["T-1"]), task("T-3", ["T-2"]), task("T-4")], outcomes, totalCost: 0, status,
  });

  it("counts only what happened since you last looked", () => {
    const s = computeStandup({ state: state([run("T-1", 1000), run("T-4", 5000)]), since: 2000, budgetCap: 10 });
    expect(s.finished.map((t) => t.id)).toEqual(["T-4"]);
    expect(s.runs).toBe(1);
    expect(s.byRole).toEqual([expect.objectContaining({ capability: "code", done: 1, tasks: ["Task T-4"] })]);
    expect(s.next.map((t) => t.id)).toEqual(["T-2"]);
  });

  it("names a failed task, the tasks waiting on it, and a stopped build as blockers", () => {
    const s = computeStandup({ state: state([run("T-1", 1000), run("T-2", 3000, { error: "Tester found 2 bugs\nmore" })], "halted"), since: 0, budgetCap: 10 });
    expect(s.blockers.map((b) => b.text)).toEqual(["Build stopped", "T-2 failed: Tester found 2 bugs · T-3 waits on it"]);
    expect(s.next.map((t) => t.id)).toEqual(["T-4"]);
  });

  it("warns near the budget cap and on many fix rounds, and puts the critical task first", () => {
    const s = computeStandup({
      state: state([run("T-1", 1000, { cost: 8.5, round: 2 })]), since: 0, budgetCap: 10, critical: ["T-2", "T-3"],
    });
    expect(s.blockers).toEqual([
      { level: "warn", text: "T-1 needed 2 fix rounds" },
      { level: "warn", text: "Spent $8.50 of the $10.00 cap (85%)" },
    ]);
    expect(s.next[0]).toMatchObject({ id: "T-2", critical: true });
  });

  it("doesn't warn about the budget once every task is done", () => {
    const done = state([run("T-1", 1000, { cost: 9.5 }), run("T-2", 2000), run("T-3", 3000), run("T-4", 4000)]);
    const s = computeStandup({ state: done, since: 0, budgetCap: 10, overCap: 1 });
    expect(s.blockers).toEqual([]);
    expect(s.allDone).toBe(true);
  });

  it("is quiet when nothing ran and nothing is stuck", () => {
    expect(computeStandup({ state: state([run("T-1", 1000)]), since: 2000, budgetCap: 10 }).quiet).toBe(true);
  });
});
