// Critical path — "which task actually holds up the finish?"
//
// Over the work not done yet: each task's expected duration, laid out along its dependencies.
// The longest chain is the critical path: with as many runners as you like, the build can't
// finish sooner than that chain, so a task on it that runs long moves the finish, and a task off
// it can slip by its slack without doing so. (The forecast also counts how many tasks run at
// once; this is the dependency-only view.)

export interface CPTask {
  id: string;
  dependsOn?: string[];
  /** Expected wall-clock ms; undefined when unknown. */
  ms?: number;
}

export interface CPNode {
  /** Expected duration used (ms, or 1 step when the path is untimed). */
  ms: number;
  earliestStart: number;
  finish: number;
  /** How long it can slip without moving the finish. 0 on the critical path. */
  slack: number;
  /** 0 = can start now; n = n tasks deep in the dependency chain. */
  level: number;
  /** How many remaining tasks wait on it, directly or through others. */
  blocks: number;
  critical: boolean;
}

export interface CriticalPath {
  /** The chain that sets the finish, first task first. Empty when nothing is left. */
  path: string[];
  /** Length of the chain: ms when timed, otherwise the number of tasks on it. */
  length: number;
  /** False when no remaining task has a time estimate: every task then counts as one step. */
  timed: boolean;
  nodes: Record<string, CPNode>;
  /** Task ids by level (what can start now, what comes after…), in backlog order. */
  levels: string[][];
  /** Tasks left out because their dependencies form a cycle. */
  cyclic: string[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : undefined;
};

export function computeCriticalPath(tasks: CPTask[]): CriticalPath {
  const ids = new Set(tasks.map((t) => t.id));
  // Dependencies outside the list are done already.
  const deps = new Map(tasks.map((t) => [t.id, (t.dependsOn ?? []).filter((d) => ids.has(d) && d !== t.id)]));
  const known = tasks.map((t) => t.ms).filter((m): m is number => m !== undefined && m > 0);
  const timed = known.length > 0;
  const fill = median(known) ?? 1;
  const dur = new Map(tasks.map((t) => [t.id, timed ? (t.ms && t.ms > 0 ? t.ms : fill) : 1]));

  // Kahn's toposort, keeping backlog order among tasks that are ready together.
  const succ = new Map<string, string[]>(tasks.map((t) => [t.id, []]));
  const indeg = new Map<string, number>();
  for (const t of tasks) {
    indeg.set(t.id, deps.get(t.id)!.length);
    for (const d of deps.get(t.id)!) succ.get(d)!.push(t.id);
  }
  const order: string[] = [];
  const queue = tasks.filter((t) => indeg.get(t.id) === 0).map((t) => t.id);
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const s of succ.get(id)!) {
      indeg.set(s, indeg.get(s)! - 1);
      if (indeg.get(s) === 0) queue.push(s);
    }
  }
  const placed = new Set(order);
  const cyclic = tasks.filter((t) => !placed.has(t.id)).map((t) => t.id);

  const nodes: Record<string, CPNode> = {};
  let end = 0;
  for (const id of order) {
    const ds = deps.get(id)!;
    const earliestStart = Math.max(0, ...ds.map((d) => nodes[d]!.finish));
    const level = ds.length ? 1 + Math.max(...ds.map((d) => nodes[d]!.level)) : 0;
    const ms = dur.get(id)!;
    nodes[id] = { ms, earliestStart, finish: earliestStart + ms, slack: 0, level, blocks: 0, critical: false };
    end = Math.max(end, earliestStart + ms);
  }
  // Latest finish that keeps the end where it is, walking back from the last tasks.
  const latestFinish = new Map<string, number>();
  for (const id of [...order].reverse()) {
    const after = succ.get(id)!.filter((s) => placed.has(s));
    const lf = after.length ? Math.min(...after.map((s) => latestFinish.get(s)! - nodes[s]!.ms)) : end;
    latestFinish.set(id, lf);
    const n = nodes[id]!;
    n.slack = Math.max(0, lf - n.finish);
    n.critical = n.slack < 1e-6 * Math.max(1, end);
    const down = new Set<string>();
    const stack = [...after];
    while (stack.length) {
      const s = stack.pop()!;
      if (down.has(s)) continue;
      down.add(s);
      stack.push(...succ.get(s)!.filter((x) => placed.has(x)));
    }
    n.blocks = down.size;
  }

  // The chain: from the task that finishes last (the one blocking most, on a tie), back through
  // the dependency that finished just as it could start.
  const path: string[] = [];
  const last = order.filter((id) => nodes[id]!.critical && Math.abs(nodes[id]!.finish - end) < 1e-6 * Math.max(1, end))
    .sort((a, b) => nodes[b]!.blocks - nodes[a]!.blocks)[0];
  for (let id = last; id; ) {
    path.unshift(id);
    const n = nodes[id]!;
    id = deps.get(id)!.find((d) => nodes[d]!.critical && Math.abs(nodes[d]!.finish - n.earliestStart) < 1e-6 * Math.max(1, end));
  }

  const levels: string[][] = [];
  for (const t of tasks) {
    const n = nodes[t.id];
    if (n) (levels[n.level] ??= []).push(t.id);
  }
  return { path, length: end, timed, nodes, levels, cyclic };
}
