// Forecast, burn-up and cost breakdown: the numbers a PM reads off a project.

import { describe, it, expect } from "vitest";
import { computeForecast, makespan, type ForecastTask } from "../src/forecast.js";
import { computeBurnup } from "../src/burnup.js";
import { computeBreakdown, NO_EPIC } from "../src/breakdown.js";
import { stampScope, type BuildState } from "../src/build-state.js";
import type { Capability, Task, TaskOutcome } from "../src/types.js";

const t = (id: string, epic?: string, capability: Capability = "code"): Task => ({ id, title: id, capability, difficulty: "low", epic, estTokens: { input: 1, output: 1 } });
const o = (taskId: string, cost: number, extra: Partial<TaskOutcome> = {}): TaskOutcome => ({ taskId, capability: "code", provider: "anthropic", modelId: "m1", round: 0, finalText: "", files: [], cost, ...extra });
const ft = (id: string, capability: Capability, estMs: number, dependsOn: string[] = []): ForecastTask => ({ id, capability, dependsOn, estCost: 1, estMs });

describe("forecast schedule", () => {
  const ms = (tasks: ForecastTask[]) => new Map(tasks.map((x) => [x.id, x.estMs!]));

  it("runs independent tasks side by side, but one code task at a time", () => {
    const tasks = [ft("A", "code", 10), ft("B", "code", 10), ft("C", "design", 10)];
    expect(makespan(tasks, ms(tasks), 3, false)).toBe(20); // A ∥ C, then B
    expect(makespan(tasks, ms(tasks), 3, true)).toBe(10); // worktrees: all three at once
    expect(makespan(tasks, ms(tasks), 1, true)).toBe(30); // one at a time
  });

  it("waits for dependencies; one already done doesn't hold anything up", () => {
    const tasks = [ft("A", "design", 10), ft("B", "code", 5, ["A"]), ft("C", "test", 5, ["B", "DONE"])];
    expect(makespan(tasks, ms(tasks), 4, true)).toBe(20);
  });
});

describe("forecast", () => {
  const remaining = [ft("A", "code", 60_000), ft("B", "code", 60_000)];

  it("is rough until three tasks have finished, then learns this project's misses", () => {
    const rough = computeForecast({ remaining, history: [], concurrency: 1, parallelCode: false, spent: 0, budgetCap: 100 });
    expect(rough.basis).toBe("rough");
    // Every finished task cost twice its estimate and took twice as long: so will these.
    const history = [1, 2, 3].map(() => ({ estCost: 1, cost: 2, estMs: 1000, ms: 2000 }));
    const f = computeForecast({ remaining, history, concurrency: 1, parallelCode: false, spent: 6, budgetCap: 100 });
    expect(f.basis).toBe("project");
    expect(f.cost).toEqual({ mid: 4, lo: 4, hi: 4 });
    expect(f.total.mid).toBe(10);
    expect(f.ms!.mid).toBe(240_000); // two 60 s tasks, doubled, one after the other
  });

  it("gives the chance of crossing the cap", () => {
    const history = [1, 2, 3].map(() => ({ estCost: 1, cost: 2 }));
    expect(computeForecast({ remaining, history, concurrency: 1, parallelCode: false, spent: 0, budgetCap: 3 }).overCap).toBe(1);
    expect(computeForecast({ remaining, history, concurrency: 1, parallelCode: false, spent: 0, budgetCap: 5 }).overCap).toBe(0);
  });

  it("leaves untimed tasks out of the time, and has no time when none can be timed", () => {
    const f = computeForecast({ remaining: [ft("A", "code", 1000), { id: "B", capability: "code", estCost: 1 }], history: [], concurrency: 1, parallelCode: false, spent: 0, budgetCap: 9 });
    expect(f.untimed).toBe(1);
    expect(f.ms).toBeDefined();
    expect(computeForecast({ remaining: [{ id: "B", capability: "code", estCost: 1 }], history: [], concurrency: 1, parallelCode: false, spent: 0, budgetCap: 9 }).ms).toBeUndefined();
  });

  it("is the same every time for the same project", () => {
    const input = { remaining, history: [], concurrency: 2, parallelCode: false, spent: 1, budgetCap: 3 };
    expect(computeForecast(input)).toEqual(computeForecast(input));
  });
});

describe("burn-up", () => {
  it("shows scope rising when work is added after the start", () => {
    // A and B planned; C added after two outcomes; B failed once.
    const state: BuildState = {
      id: "p", tasks: [t("A"), t("B"), t("C")], totalCost: 0, status: "running",
      outcomes: [o("A", 0.1), o("B", 0.1, { error: "timeout" }), o("B", 0.1), o("C", 0.1)],
      scopeAt: { A: 0, B: 0, C: 2 },
    };
    const b = computeBurnup(state);
    expect(b.points.map((p) => [p.done, p.scope])).toEqual([[0, 2], [1, 2], [1, 3], [2, 3], [3, 3]]);
    expect(b.added).toBe(1);
    expect(b.points.at(-1)!.cumCost).toBe(0.4);
  });

  it("works out scope for projects from before it was recorded, without changing them", () => {
    const state: BuildState = {
      id: "p", tasks: [t("A"), t("B"), t("C")], totalCost: 0, status: "complete",
      outcomes: [o("A", 0.1), o("B", 0.1), o("C", 0.1)],
      sprints: [{ n: 1, startedAt: 1, taskIds: ["A", "B"], outcomeStart: 0, outcomeEnd: 2, status: "complete" }, { n: 2, startedAt: 2, taskIds: ["C"], outcomeStart: 2, outcomeEnd: 3, status: "complete" }],
    };
    expect(computeBurnup(state).points.map((p) => p.scope)).toEqual([2, 2, 3, 3]); // C joined when sprint 2 began
    expect(state.scopeAt).toBeUndefined();
    expect(stampScope(state)).toEqual({ A: 0, B: 0, C: 2 });
  });

  it("a removed task leaves the scope and the done count", () => {
    const state: BuildState = { id: "p", tasks: [t("A")], totalCost: 0, status: "complete", outcomes: [o("A", 0.1), o("GONE", 0.1)], scopeAt: { A: 0 } };
    expect(computeBurnup(state).points.at(-1)).toMatchObject({ done: 1, scope: 1, cumCost: 0.2 });
  });
});

describe("cost breakdown", () => {
  it("splits spend by epic, role and model, and counts rework", () => {
    const state: BuildState = {
      id: "p", tasks: [t("A", "Setup", "design"), t("B", "Editor"), t("C")], totalCost: 0, status: "complete",
      outcomes: [
        o("A", 1, { capability: "design", modelId: "opus" }),
        o("B", 2, { modelId: "opus" }),
        o("B", 1, { modelId: "opus", round: 1 }), // fix round
        o("C", 0.5, { modelId: "flash" }),
        o("GONE", 0.5, { modelId: "flash" }), // ran, then removed from the backlog
      ],
    };
    const b = computeBreakdown(state);
    expect(b.total).toBe(5);
    expect(b.rework).toBe(1);
    expect(b.byEpic.map((s) => [s.key, s.cost, s.tasks, s.attempts])).toEqual([["Editor", 3, 1, 2], [NO_EPIC, 1, 2, 2], ["Setup", 1, 1, 1]]);
    expect(b.byRole.map((s) => [s.capability, s.cost])).toEqual([["code", 4], ["design", 1]]);
    expect(b.byModel.map((s) => [s.key, s.share])).toEqual([["opus", 0.8], ["flash", 0.2]]);
  });
});
