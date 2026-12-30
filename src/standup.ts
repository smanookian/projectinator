// Standup — "what happened since I last looked, what's stuck, what's next?", readable in ten
// seconds when you come back to a build. Pure: the state, the time you last looked, and the
// budget in; the digest out.

import { completedIds, type BuildState } from "./build-state.js";
import { parkedIds } from "./priority.js";
import type { Capability } from "./types.js";

export interface StandupInput {
  state: BuildState;
  /** Epoch ms you last looked at this project; 0 = never (everything counts). */
  since: number;
  budgetCap: number;
  /** Forecast: share of replays that cross the cap (optional). */
  overCap?: number;
  /** Task ids on the critical path (optional), so "next" can say which one holds up the finish. */
  critical?: string[];
}

export interface StandupTask { id: string; title: string; capability: Capability }

export interface RoleActivity {
  capability: Capability;
  /** Runs that succeeded / failed in the window, and what they cost. */
  done: number;
  failed: number;
  cost: number;
  /** Titles of the tasks it finished, in order. */
  tasks: string[];
}

export interface Blocker { level: "bad" | "warn"; text: string }

export interface Standup {
  since: number;
  /** Tasks finished in the window (their last run succeeded). */
  finished: StandupTask[];
  /** Runs in the window, failed runs among them, and their cost. */
  runs: number;
  failedRuns: number;
  spent: number;
  byRole: RoleActivity[];
  blockers: Blocker[];
  /** Tasks that can start now (dependencies done), critical-path ones first. */
  next: (StandupTask & { critical: boolean })[];
  /** Nothing ran and nothing is blocked: "all quiet". */
  quiet: boolean;
  /** Every planned task is done. */
  allDone: boolean;
}

const ROLE_ORDER: Capability[] = ["plan", "design", "code", "review", "test", "ops"];
const firstLine = (s: string, max = 90) => {
  const l = s.split("\n").find((x) => x.trim())?.trim() ?? s.trim();
  return l.length > max ? `${l.slice(0, max - 1)}…` : l;
};
const money = (n: number) => `$${n.toFixed(2)}`;

export function computeStandup({ state, since, budgetCap, overCap, critical = [] }: StandupInput): Standup {
  const byId = new Map(state.tasks.map((t) => [t.id, t]));
  const at = (o: { endedAt?: number; startedAt?: number }) => o.endedAt ?? o.startedAt ?? 0;
  const window = state.outcomes.filter((o) => since === 0 || at(o) > since);

  // Last run per task decides done / failing.
  const lastRun = new Map<string, (typeof state.outcomes)[number]>();
  for (const o of state.outcomes) lastRun.set(o.taskId, o);
  // "Won't" tasks (and what waits on them) aren't built: neither left to do nor next.
  const done = completedIds(state);
  const parked = parkedIds(state.tasks);
  const windowSet = new Set(window);
  const finished: StandupTask[] = [];
  for (const [id, o] of lastRun) {
    const t = byId.get(id);
    if (t && !o.error && windowSet.has(o)) finished.push({ id, title: t.title, capability: t.capability });
  }

  const roles = new Map<Capability, RoleActivity>();
  for (const o of window) {
    const r = roles.get(o.capability) ?? { capability: o.capability, done: 0, failed: 0, cost: 0, tasks: [] };
    if (o.error) r.failed++;
    else {
      r.done++;
      const title = byId.get(o.taskId)?.title;
      if (title && !r.tasks.includes(title)) r.tasks.push(title);
    }
    r.cost += o.cost;
    roles.set(o.capability, r);
  }

  const blockers: Blocker[] = [];
  if (state.status === "halted") blockers.push({ level: "bad", text: `Build stopped${state.haltReason ? `: ${firstLine(state.haltReason)}` : ""}` });
  const failing = [...lastRun.values()].filter((o) => o.error && byId.has(o.taskId) && !done.has(o.taskId));
  for (const o of failing) {
    const waiting = state.tasks.filter((t) => !done.has(t.id) && (t.dependsOn ?? []).includes(o.taskId)).map((t) => t.id);
    blockers.push({
      level: "bad",
      text: `${o.taskId} failed: ${firstLine(o.error!)}${waiting.length ? ` · ${waiting.join(", ")} wait${waiting.length === 1 ? "s" : ""} on it` : ""}`,
    });
  }
  const rounds = new Map<string, number>();
  for (const o of window) rounds.set(o.taskId, Math.max(rounds.get(o.taskId) ?? 0, o.round));
  for (const [id, n] of rounds) if (n >= 2) blockers.push({ level: "warn", text: `${id} needed ${n} fix rounds` });
  const spentTotal = state.outcomes.reduce((n, o) => n + o.cost, 0);
  const left = state.tasks.some((t) => !done.has(t.id) && !parked.has(t.id));
  // The budget only matters while there's work left to pay for.
  if (left && budgetCap > 0 && spentTotal >= budgetCap * 0.8) {
    blockers.push({ level: spentTotal >= budgetCap ? "bad" : "warn", text: `Spent ${money(spentTotal)} of the ${money(budgetCap)} cap (${Math.round((spentTotal / budgetCap) * 100)}%)` });
  } else if (left && overCap !== undefined && overCap >= 0.5) {
    blockers.push({ level: "warn", text: `Likely to cross the ${money(budgetCap)} cap (${Math.round(overCap * 100)}% of forecasts do)` });
  }

  const onPath = new Set(critical);
  const next = state.tasks
    .filter((t) => !done.has(t.id) && !parked.has(t.id) && (t.dependsOn ?? []).every((d) => done.has(d) || !byId.has(d)) && !failing.some((o) => o.taskId === t.id))
    .map((t) => ({ id: t.id, title: t.title, capability: t.capability, critical: onPath.has(t.id) }))
    .sort((a, b) => Number(b.critical) - Number(a.critical));

  return {
    since,
    finished,
    runs: window.length,
    failedRuns: window.filter((o) => o.error).length,
    spent: window.reduce((n, o) => n + o.cost, 0),
    byRole: ROLE_ORDER.map((c) => roles.get(c)).filter((r): r is RoleActivity => !!r),
    blockers,
    next,
    quiet: window.length === 0 && blockers.length === 0,
    allDone: !left,
  };
}
