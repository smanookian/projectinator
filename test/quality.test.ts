// Quality and cycle time: which runs needed rework, and how long tasks took.

import { describe, it, expect } from "vitest";
import { computeCycleTime, computeQuality, percentile } from "../src/quality.js";
import type { BuildState } from "../src/build-state.js";
import type { Capability, Task, TaskOutcome } from "../src/types.js";

const t = (id: string, capability: Capability = "code"): Task => ({ id, title: `title ${id}`, capability, difficulty: "low", estTokens: { input: 1, output: 1 } });
const o = (taskId: string, capability: Capability, extra: Partial<TaskOutcome> = {}): TaskOutcome => ({ taskId, capability, provider: "anthropic", modelId: "dev", round: 0, finalText: "", files: [], cost: 1, ...extra });
const state = (tasks: Task[], outcomes: TaskOutcome[]): BuildState => ({ id: "p", tasks, outcomes, totalCost: 0, status: "running" });

describe("quality", () => {
  // A: right first time. B: failed its test twice, the second fix escalated to a stronger model.
  // C: stopped at a limit, then rerun.
  const s = state(
    [t("A"), t("B"), t("C"), t("T", "test"), t("R", "review")],
    [
      o("A", "code"),
      o("B", "code"),
      o("R", "review", { modelId: "judge", verdict: { passed: true, bugs: [], runtimeChecked: false } }),
      o("T", "test", { modelId: "judge", verdict: { passed: false, bugs: [{ severity: "high", description: "x" }, { severity: "low", description: "y" }], runtimeChecked: true } }),
      o("B", "code", { round: 1 }),
      o("T", "test", { modelId: "judge", round: 1, verdict: { passed: false, bugs: [{ severity: "medium", description: "z" }], runtimeChecked: true } }),
      o("B", "code", { round: 2, modelId: "strong", cost: 3 }),
      o("T", "test", { modelId: "judge", round: 2, verdict: { passed: true, bugs: [], runtimeChecked: true } }),
      o("C", "code", { error: "time limit" }),
      o("C", "code"),
    ],
  );
  const q = computeQuality(s);

  it("counts failed judgements, their bugs, fix rounds, escalations and limit stops", () => {
    expect(q.tests).toEqual({ runs: 3, failed: 2 });
    expect(q.reviews).toEqual({ runs: 1, failed: 0 });
    expect(q.bugs).toEqual({ high: 1, medium: 1, low: 1 });
    expect(q.fixRounds).toBe(2);
    expect(q.escalations).toBe(1);
    expect(q.errors).toBe(1);
  });

  it("calls code right first time only when it never needed a second run", () => {
    expect(q.firstPass).toEqual({ tasks: 3, passed: 1 });
    const dev = q.byModel.find((m) => m.modelId === "dev")!;
    expect(dev).toMatchObject({ codeTasks: 3, firstPass: 1, errors: 1 });
    // The escalated fix ran (and cost) on the stronger model, but B was dev's task.
    expect(q.byModel.find((m) => m.modelId === "strong")).toMatchObject({ runs: 1, codeTasks: 0, reworkCost: 3 });
  });

  it("lists the tasks that needed rework, costliest first; a clean task isn't listed", () => {
    expect(q.tasks.map((x) => x.taskId)).toEqual(["B", "T", "C"]);
    expect(q.tasks[0]).toMatchObject({ runs: 3, retries: 2, escalated: true, reworkCost: 4 });
    expect(q.tasks[1]).toMatchObject({ judgedFailed: 2, bugs: 3 });
    expect(q.reworkCost).toBe(7);
    expect(q.totalCost).toBe(12);
  });
});

describe("cycle time", () => {
  it("runs from a task's first start to its finishing run, fix rounds and waits included", () => {
    const s = state(
      [t("A"), t("B"), t("C")],
      [
        o("A", "code", { startedAt: 0, endedAt: 10 }),
        o("B", "code", { startedAt: 5, endedAt: 20 }),
        o("B", "code", { round: 1, startedAt: 50, endedAt: 70 }),
        o("C", "code", { startedAt: 80, endedAt: 90, error: "stopped" }), // not done: no cycle time
      ],
    );
    const c = computeCycleTime(s);
    expect(c.tasks.map((x) => [x.taskId, x.ms, x.runs])).toEqual([["A", 10, 1], ["B", 65, 2]]);
    expect(c.median).toBe(10);
    expect(c.p85).toBe(65);
  });

  it("leaves out tasks that ran before tasks were timed", () => {
    const c = computeCycleTime(state([t("A"), t("B")], [o("A", "code"), o("B", "code", { startedAt: 0, endedAt: 4 })]));
    expect(c.untimed).toBe(1);
    expect(c.tasks).toHaveLength(1);
  });

  it("takes the nearest-rank percentile", () => {
    const xs = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(xs, 0.85)).toBe(17);
    expect(percentile(xs, 0.5)).toBe(10);
    expect(percentile([], 0.5)).toBeUndefined();
  });
});
