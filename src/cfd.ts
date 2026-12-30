// Cumulative flow — how many tasks sat in each column over the build: Backlog (waiting on a
// dependency), Ready (could start, hadn't), In progress (started, not done: running or back for a
// fix) and Done. A band that widens is where work piles up.
//
// X is time when every run was timed (0.31+), otherwise run order, as the burn-up. Tasks join
// when the burn-up's scope line says they did; "won't" tasks are left out.

import { stampScope, type BuildState } from "./build-state.js";
import { parkedIds } from "./priority.js";

export type FlowBand = "backlog" | "ready" | "inProgress" | "done";
export const FLOW_BANDS: FlowBand[] = ["done", "inProgress", "ready", "backlog"]; // bottom to top

export interface FlowPoint extends Record<FlowBand, number> {
  /** Epoch ms (time axis) or the number of runs so far (step axis). */
  x: number;
}

export interface Flow {
  axis: "time" | "step";
  points: FlowPoint[];
  /** Average and peak tasks per band (Done excluded: it only grows). */
  avg: Record<Exclude<FlowBand, "done">, number>;
  peak: Record<Exclude<FlowBand, "done">, number>;
  /** Where work waited most, in a sentence; undefined before anything ran. */
  insight?: string;
}

const WAITING: Exclude<FlowBand, "done">[] = ["backlog", "ready", "inProgress"];
const NAME: Record<FlowBand, string> = { backlog: "Backlog", ready: "Ready", inProgress: "In progress", done: "Done" };

export function computeFlow(state: BuildState, samples = 60): Flow {
  const parked = parkedIds(state.tasks);
  const tasks = state.tasks.filter((t) => !parked.has(t.id));
  const at = stampScope({ ...state, scopeAt: { ...state.scopeAt } }); // a copy: reading never writes
  const runs = state.outcomes.filter((o) => tasks.some((t) => t.id === o.taskId));
  const timed = runs.length > 0 && runs.every((o) => o.startedAt && o.endedAt);

  // The columns at one moment, given which runs had started and which had ended by then.
  const snapshot = (x: number, joined: (id: string) => boolean, started: (i: number) => boolean, ended: (i: number) => boolean): FlowPoint => {
    const last = new Map<string, boolean>(); // task → its last ended run passed
    const attempted = new Set<string>();
    state.outcomes.forEach((o, i) => {
      if (started(i)) attempted.add(o.taskId);
      if (ended(i)) last.set(o.taskId, !o.error);
    });
    const done = new Set([...last].filter(([, ok]) => ok).map(([id]) => id));
    const p: FlowPoint = { x, backlog: 0, ready: 0, inProgress: 0, done: 0 };
    for (const t of tasks) {
      if (!joined(t.id)) continue;
      if (done.has(t.id)) p.done++;
      else if (attempted.has(t.id)) p.inProgress++;
      else if ((t.dependsOn ?? []).every((d) => done.has(d) || parked.has(d) || !tasks.some((x) => x.id === d))) p.ready++;
      else p.backlog++;
    }
    return p;
  };

  const points: FlowPoint[] = [];
  if (timed) {
    const o = state.outcomes;
    const t0 = Math.min(...runs.map((r) => r.startedAt!));
    const t1 = Math.max(...runs.map((r) => r.endedAt!));
    // A task joined at step s → when run s-1 ended (step 0: from the start).
    const joinTime = (id: string) => (at[id]! <= 0 ? -Infinity : (o[at[id]! - 1]?.endedAt ?? Infinity));
    const n = Math.max(2, samples);
    for (let k = 0; k < n; k++) {
      const t = t0 + ((t1 - t0) * k) / (n - 1);
      points.push(snapshot(t, (id) => joinTime(id) <= t, (i) => !!o[i]!.startedAt && o[i]!.startedAt! <= t, (i) => !!o[i]!.endedAt && o[i]!.endedAt! <= t));
    }
  } else {
    for (let s = 0; s <= state.outcomes.length; s++) {
      // Step axis: a run is in progress only between steps, so "started" = "ended" here.
      points.push(snapshot(s, (id) => at[id]! <= s, (i) => i < s, (i) => i < s));
    }
  }

  const avg = Object.fromEntries(WAITING.map((b) => [b, points.length ? points.reduce((n, p) => n + p[b], 0) / points.length : 0])) as Flow["avg"];
  const peak = Object.fromEntries(WAITING.map((b) => [b, Math.max(0, ...points.map((p) => p[b]))])) as Flow["peak"];
  let insight: string | undefined;
  if (runs.length) {
    const worst = [...WAITING].sort((a, b) => avg[b] - avg[a])[0]!;
    const n = (x: number) => (Math.round(x * 10) / 10).toString();
    insight =
      worst === "ready" && (!timed || avg.inProgress < 1.5)
        ? `Work waited most in Ready (${n(avg.ready)} tasks on average, up to ${peak.ready})${timed ? ` while about ${n(avg.inProgress)} ran at once` : ""}: running more tasks at once (Settings) would clear it faster.`
        : worst === "inProgress"
          ? `Work sat longest In progress (${n(avg.inProgress)} on average, up to ${peak.inProgress}): tasks that went back for fixes hold it up (Quality shows which).`
          : `Work waited most in ${NAME[worst]} (${n(avg[worst])} tasks on average, up to ${peak[worst]})${worst === "backlog" ? ": tasks waiting on others. The Critical path tab shows the chain." : "."}`;
  }
  return { axis: timed ? "time" : "step", points, avg, peak, insight };
}
