// Quality and cycle time — where the build needed a second try, and how long tasks took.
//
// Quality answers "which model or role causes rework?": failed tests and reviews, the bugs they
// found, the fix rounds a developer needed, escalations to a stronger model and runs stopped at a
// limit. Cycle time is the classic Kanban number: from a task's first start to its finish, fix
// rounds included, with the 85th percentile as "most tasks finish within this".

import { completedIds, type BuildState } from "./build-state.js";
import type { Bug, Capability, TaskOutcome } from "./types.js";

export interface TaskQuality {
  taskId: string;
  title: string;
  capability: Capability;
  runs: number;
  /** Runs after the first: fix rounds, re-judging, escalations, reruns after a halt. */
  retries: number;
  /** Developer runs after a failed test or review. */
  fixRounds: number;
  /** Test or review runs that failed. */
  judgedFailed: number;
  /** Bugs its test or review runs reported. */
  bugs: number;
  /** Runs stopped at a limit (time, tokens, cost) or by an error. */
  errors: number;
  /** Ran on more than one model (an escalation one tier up). */
  escalated: boolean;
  reworkCost: number;
}

export interface ModelQuality {
  modelId: string;
  runs: number;
  /** Code tasks this model built first. */
  codeTasks: number;
  /** …of which never needed a second run. */
  firstPass: number;
  errors: number;
  /** Spend on runs that were rework (a task's second run or later). */
  reworkCost: number;
}

export interface Quality {
  tests: { runs: number; failed: number };
  reviews: { runs: number; failed: number };
  bugs: Record<Bug["severity"], number>;
  /** Developer runs after a failed test or review. */
  fixRounds: number;
  escalations: number;
  errors: number;
  reworkCost: number;
  totalCost: number;
  /** Code tasks that passed on their first run, out of the code tasks that ran. */
  firstPass: { tasks: number; passed: number };
  /** Tasks with any retry, error or failed judgement, worst (most rework spend) first. */
  tasks: TaskQuality[];
  byModel: ModelQuality[];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function byTask(state: BuildState): Map<string, TaskOutcome[]> {
  const runs = new Map<string, TaskOutcome[]>();
  for (const o of state.outcomes) {
    const list = runs.get(o.taskId);
    if (list) list.push(o);
    else runs.set(o.taskId, [o]);
  }
  return runs;
}

export function computeQuality(state: BuildState): Quality {
  const titles = new Map(state.tasks.map((t) => [t.id, t.title]));
  const q: Quality = {
    tests: { runs: 0, failed: 0 },
    reviews: { runs: 0, failed: 0 },
    bugs: { high: 0, medium: 0, low: 0 },
    fixRounds: 0,
    escalations: 0,
    errors: 0,
    reworkCost: 0,
    totalCost: 0,
    firstPass: { tasks: 0, passed: 0 },
    tasks: [],
    byModel: [],
  };
  const models = new Map<string, ModelQuality>();
  const model = (id: string) => {
    let m = models.get(id);
    if (!m) models.set(id, (m = { modelId: id, runs: 0, codeTasks: 0, firstPass: 0, errors: 0, reworkCost: 0 }));
    return m;
  };

  for (const [taskId, runs] of byTask(state)) {
    const first = runs[0]!;
    const capability = first.capability;
    const tq: TaskQuality = { taskId, title: titles.get(taskId) ?? taskId, capability, runs: runs.length, retries: runs.length - 1, fixRounds: 0, judgedFailed: 0, bugs: 0, errors: 0, escalated: new Set(runs.map((o) => o.modelId)).size > 1, reworkCost: 0 };
    runs.forEach((o, i) => {
      const m = model(o.modelId);
      m.runs++;
      q.totalCost += o.cost;
      if (i > 0) {
        tq.reworkCost += o.cost;
        m.reworkCost += o.cost;
      }
      if (o.error) {
        tq.errors++;
        m.errors++;
      }
      if (capability === "code" && o.round > 0) {
        q.fixRounds++;
        tq.fixRounds++;
      }
      if (o.verdict && (capability === "test" || capability === "review")) {
        const judged = capability === "test" ? q.tests : q.reviews;
        judged.runs++;
        if (!o.verdict.passed) {
          judged.failed++;
          tq.judgedFailed++;
        }
        tq.bugs += o.verdict.bugs.length;
        for (const b of o.verdict.bugs) q.bugs[b.severity]++;
      }
    });
    if (capability === "code") {
      const m = model(first.modelId);
      m.codeTasks++;
      q.firstPass.tasks++;
      if (runs.length === 1 && !first.error) {
        m.firstPass++;
        q.firstPass.passed++;
      }
    }
    if (tq.escalated) q.escalations++;
    q.errors += tq.errors;
    q.reworkCost += tq.reworkCost;
    if (tq.retries > 0 || tq.errors > 0 || tq.judgedFailed > 0) q.tasks.push({ ...tq, reworkCost: round2(tq.reworkCost) });
  }

  q.tasks.sort((a, b) => b.reworkCost - a.reworkCost || b.retries - a.retries || a.taskId.localeCompare(b.taskId));
  q.byModel = [...models.values()]
    .map((m) => ({ ...m, reworkCost: round2(m.reworkCost) }))
    .sort((a, b) => b.runs - a.runs || a.modelId.localeCompare(b.modelId));
  q.reworkCost = round2(q.reworkCost);
  q.totalCost = round2(q.totalCost);
  return q;
}

/** Why a task ran more than once, in a few words. */
export function reworkWhy(t: TaskQuality): string {
  const why: string[] = [];
  if (t.fixRounds) why.push(`${t.fixRounds} fix${t.fixRounds === 1 ? "" : "es"}`);
  if (t.judgedFailed) why.push("re-checked");
  if (t.escalated) why.push("escalated");
  if (t.errors) why.push("stopped");
  return why.join(", ") || (t.retries ? "rerun" : "—");
}

export interface CycleTask {
  taskId: string;
  title: string;
  capability: Capability;
  /** From the first run's start to the finishing run's end, fix rounds included. */
  ms: number;
  finishedAt: number;
  runs: number;
}

export interface CycleTime {
  /** Finished, timed tasks in the order they finished. */
  tasks: CycleTask[];
  median?: number;
  /** 85 in 100 tasks finished within this. */
  p85?: number;
  byRole: { capability: Capability; tasks: number; median: number }[];
  /** Finished tasks with a run from before tasks were timed (0.31). */
  untimed: number;
}

/** Nearest-rank percentile of sorted values. */
export function percentile(sorted: number[], p: number): number | undefined {
  if (!sorted.length) return undefined;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))];
}

export function computeCycleTime(state: BuildState): CycleTime {
  const done = completedIds(state);
  const tasks = new Map(state.tasks.map((t) => [t.id, t]));
  const out: CycleTask[] = [];
  let untimed = 0;
  for (const [taskId, runs] of byTask(state)) {
    if (!done.has(taskId)) continue;
    // A task finishes on its last good run; anything after it (none today) doesn't count.
    const last = runs.findLastIndex((o) => !o.error);
    const counted = runs.slice(0, last + 1);
    if (!counted.every((o) => o.startedAt !== undefined && o.endedAt !== undefined)) {
      untimed++;
      continue;
    }
    const t = tasks.get(taskId);
    const finishedAt = counted.at(-1)!.endedAt!;
    out.push({ taskId, title: t?.title ?? taskId, capability: counted[0]!.capability, ms: finishedAt - counted[0]!.startedAt!, finishedAt, runs: counted.length });
  }
  out.sort((a, b) => a.finishedAt - b.finishedAt);
  const sorted = out.map((c) => c.ms).sort((a, b) => a - b);
  const roles = new Map<Capability, number[]>();
  for (const c of out) roles.set(c.capability, [...(roles.get(c.capability) ?? []), c.ms]);
  const byRole = [...roles.entries()]
    .map(([capability, ms]) => ({ capability, tasks: ms.length, median: percentile(ms.sort((a, b) => a - b), 0.5)! }))
    .sort((a, b) => b.median - a.median);
  return { tasks: out, median: percentile(sorted, 0.5), p85: percentile(sorted, 0.85), byRole, untimed };
}
