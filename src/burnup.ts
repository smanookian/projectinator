// Burn-up — work done against total scope, step by step (X = outcome order, as the burndown).
// A burndown hides work added mid-build: a task added while three finish looks like progress
// stalled. The burn-up draws scope as its own line, so added work shows as the line rising.

import { stampScope, type BuildState } from "./build-state.js";

export interface BurnupPoint {
  /** The outcome this step records (absent for step 0, before any work). */
  taskId?: string;
  /** Tasks finished so far (last attempt succeeded). */
  done: number;
  /** Tasks in the backlog at this point. */
  scope: number;
  cumCost: number;
}

export interface Burnup {
  points: BurnupPoint[];
  /** Tasks added after work began (scope growth). */
  added: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function computeBurnup(state: BuildState): Burnup {
  const at = stampScope({ ...state, scopeAt: { ...state.scopeAt } }); // a copy: reading never writes
  const live = new Set(state.tasks.map((t) => t.id)); // removed tasks leave the scope entirely
  const joinedAt = state.tasks.map((t) => at[t.id]!);
  const scopeAfter = (step: number) => joinedAt.filter((j) => j <= step).length;
  const last = new Map<string, boolean>();
  const points: BurnupPoint[] = [{ done: 0, scope: scopeAfter(0), cumCost: 0 }];
  let cum = 0;
  state.outcomes.forEach((o, i) => {
    cum += o.cost;
    if (live.has(o.taskId)) last.set(o.taskId, !o.error);
    const done = [...last.values()].filter(Boolean).length;
    points.push({ taskId: o.taskId, done, scope: Math.max(scopeAfter(i + 1), done), cumCost: round2(cum) });
  });
  return { points, added: joinedAt.filter((j) => j > 0).length };
}
