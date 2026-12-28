// Forecast — "when will it be done, and what will it cost?" for the work not done yet.
//
// Each remaining task has an estimate (the router's price, the calibrated time for its model).
// Estimates are off in a project-specific way — retries, fix rounds, a model that runs long — so
// the forecast learns how far off they were on this project's finished tasks (actual ÷ estimate)
// and replays the remaining work many times with those misses drawn at random. Each replay is
// scheduled the way the orchestrator runs a backlog: dependencies first, up to `concurrency`
// tasks at once, one code task at a time unless code tasks get their own worktrees. The 10th and
// 90th percentile of the replays give an 80% range.

import type { Capability } from "./types.js";

export interface ForecastTask {
  id: string;
  capability: Capability;
  dependsOn?: string[];
  estCost: number;
  /** Expected wall-clock ms; undefined when no run of its kind has been timed yet. */
  estMs?: number;
  /** For a task running now: ms it has been running. */
  elapsedMs?: number;
}

/** A finished task of this project: its estimate and what it actually took (all attempts). */
export interface ForecastSample {
  estCost: number;
  cost: number;
  estMs?: number;
  ms?: number;
}

export interface ForecastInput {
  remaining: ForecastTask[];
  history: ForecastSample[];
  concurrency: number;
  parallelCode: boolean;
  spent: number;
  budgetCap: number;
  draws?: number;
  seed?: number;
}

export interface Range { mid: number; lo: number; hi: number }

export interface Forecast {
  tasks: number;
  /** Spend still to come, and the project's total once it's done. */
  cost: Range;
  total: Range;
  /** Build time still to come (ms); undefined when no remaining task can be timed. */
  ms?: Range;
  /** Remaining tasks with no time estimate (left out of `ms`). */
  untimed: number;
  /** "project": misses learned from ≥ MIN_SAMPLES finished tasks; "rough": a generic spread. */
  basis: "project" | "rough";
  samples: number;
  /** Share of replays that end over the budget cap. */
  overCap: number;
}

export const MIN_SAMPLES = 3;
/** Before the project has history: estimates land between 0.6× and 1.6×, centred a bit high
 *  (retries only ever add). */
const ROUGH = [0.6, 0.8, 0.9, 1, 1, 1.1, 1.25, 1.4, 1.6];

/** Deterministic PRNG, so the same project shows the same forecast. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

const range = (xs: number[]): Range => {
  const s = [...xs].sort((a, b) => a - b);
  return { mid: percentile(s, 0.5), lo: percentile(s, 0.1), hi: percentile(s, 0.9) };
};

/** Wall-clock for one replay: list scheduling over the dependency graph. Dependencies outside
 *  `tasks` are done already. */
export function makespan(tasks: ForecastTask[], ms: Map<string, number>, concurrency: number, parallelCode: boolean): number {
  const ids = new Set(tasks.map((t) => t.id));
  const finished = new Set<string>();
  const running: { id: string; code: boolean; end: number }[] = [];
  const waiting = [...tasks];
  let now = 0;
  while (waiting.length || running.length) {
    let codeBusy = running.some((r) => r.code);
    for (let i = 0; i < waiting.length && running.length < concurrency; ) {
      const t = waiting[i]!;
      const ready = (t.dependsOn ?? []).every((d) => !ids.has(d) || finished.has(d));
      const code = t.capability === "code";
      if (ready && !(code && codeBusy && !parallelCode)) {
        running.push({ id: t.id, code, end: now + (ms.get(t.id) ?? 0) });
        if (code) codeBusy = true;
        waiting.splice(i, 1);
      } else i++;
    }
    if (!running.length) break; // a dependency cycle: nothing can start (toposort refuses these anyway)
    running.sort((a, b) => a.end - b.end);
    const next = running.shift()!;
    now = next.end;
    finished.add(next.id);
  }
  return now;
}

export function computeForecast(input: ForecastInput): Forecast {
  const { remaining, history } = input;
  const costRatios = history.filter((h) => h.estCost > 0).map((h) => h.cost / h.estCost);
  const timeRatios = history.filter((h) => h.estMs && h.ms).map((h) => h.ms! / h.estMs!);
  const basis = costRatios.length >= MIN_SAMPLES ? "project" : "rough";
  const cr = basis === "project" ? costRatios : ROUGH;
  const tr = timeRatios.length >= MIN_SAMPLES ? timeRatios : ROUGH;
  const timed = remaining.filter((t) => t.estMs !== undefined);
  const rand = mulberry32(input.seed ?? 1);
  const pick = (xs: number[]) => xs[Math.floor(rand() * xs.length)]!;
  const draws = input.draws ?? 2000;
  const costs: number[] = [];
  const times: number[] = [];
  let over = 0;
  for (let d = 0; d < draws; d++) {
    let c = 0;
    const ms = new Map<string, number>();
    for (const t of remaining) {
      // A running task has already spent part of its time; what's left is never below zero.
      c += t.estCost * pick(cr);
      if (t.estMs !== undefined) ms.set(t.id, Math.max(0, t.estMs * pick(tr) - (t.elapsedMs ?? 0)));
    }
    costs.push(c);
    if (input.spent + c > input.budgetCap) over++;
    if (timed.length) times.push(makespan(timed, ms, Math.max(1, input.concurrency), input.parallelCode));
  }
  const cost = range(costs);
  return {
    tasks: remaining.length,
    cost,
    total: { mid: input.spent + cost.mid, lo: input.spent + cost.lo, hi: input.spent + cost.hi },
    ms: timed.length ? range(times) : undefined,
    untimed: remaining.length - timed.length,
    basis,
    samples: costRatios.length,
    overCap: draws ? over / draws : 0,
  };
}
