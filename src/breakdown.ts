// Cost breakdown — where the money went: per epic, per role, per model, and how much of it was
// rework (a second attempt at a task: a fix round after a failed test or review, an escalation,
// a rerun after a halt).

import type { BuildState } from "./build-state.js";
import type { Capability } from "./types.js";

export interface CostSlice {
  key: string;
  cost: number;
  /** Share of the total, 0..1. */
  share: number;
  /** Distinct tasks and attempts behind it. */
  tasks: number;
  attempts: number;
}

export interface CostBreakdown {
  total: number;
  byEpic: CostSlice[];
  byRole: (CostSlice & { capability: Capability })[];
  byModel: CostSlice[];
  /** Spend on attempts after a task's first. */
  rework: number;
}

export const NO_EPIC = "(no epic)";
const round2 = (n: number) => Math.round(n * 100) / 100;

function slices<K extends string>(rows: { key: K; taskId: string; cost: number }[], total: number) {
  const by = new Map<K, { cost: number; tasks: Set<string>; attempts: number }>();
  for (const r of rows) {
    const s = by.get(r.key) ?? { cost: 0, tasks: new Set<string>(), attempts: 0 };
    s.cost += r.cost;
    s.tasks.add(r.taskId);
    s.attempts++;
    by.set(r.key, s);
  }
  return [...by.entries()]
    .map(([key, s]) => ({ key, cost: round2(s.cost), share: total > 0 ? s.cost / total : 0, tasks: s.tasks.size, attempts: s.attempts }))
    .sort((a, b) => b.cost - a.cost || a.key.localeCompare(b.key));
}

export function computeBreakdown(state: BuildState): CostBreakdown {
  const epicOf = new Map(state.tasks.map((t) => [t.id, t.epic || NO_EPIC]));
  const total = state.outcomes.reduce((n, o) => n + o.cost, 0);
  const seen = new Set<string>();
  let rework = 0;
  for (const o of state.outcomes) {
    if (seen.has(o.taskId)) rework += o.cost;
    seen.add(o.taskId);
  }
  const rows = (key: (o: BuildState["outcomes"][number]) => string) => state.outcomes.map((o) => ({ key: key(o), taskId: o.taskId, cost: o.cost }));
  return {
    total: round2(total),
    // A task removed from the backlog after it ran keeps its spend, under no epic.
    byEpic: slices(rows((o) => epicOf.get(o.taskId) ?? NO_EPIC), total),
    byRole: slices(rows((o) => o.capability), total).map((s) => ({ ...s, capability: s.key as Capability })),
    byModel: slices(rows((o) => o.modelId), total),
    rework: round2(rework),
  };
}
