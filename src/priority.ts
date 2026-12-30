// MoSCoW priorities on tasks: the build order among ready tasks, and which tasks are parked
// ("won't", plus everything that depends on one).

import type { Priority, Task } from "./types.js";

export const PRIORITIES: Priority[] = ["must", "should", "could", "wont"];
export const PRIORITY_LABEL: Record<Priority, string> = { must: "Must", should: "Should", could: "Could", wont: "Won't" };

/** Lower builds first. Unset counts as should. */
const RANK: Record<Priority, number> = { must: 0, should: 1, could: 2, wont: 3 };
export const priorityRank = (p: Priority | undefined): number => RANK[p ?? "should"];

/** Tasks sorted must → should → could → won't, keeping board order within each. */
export function byPriority<T extends Pick<Task, "priority">>(tasks: T[]): T[] {
  return tasks.map((t, i) => ({ t, i })).sort((a, b) => priorityRank(a.t.priority) - priorityRank(b.t.priority) || a.i - b.i).map((x) => x.t);
}

/** "won't" tasks and every task that depends on one, directly or not: these aren't built. */
export function parkedIds(tasks: Pick<Task, "id" | "priority" | "dependsOn">[]): Set<string> {
  const parked = new Set(tasks.filter((t) => t.priority === "wont").map((t) => t.id));
  for (let grew = true; grew; ) {
    grew = false;
    for (const t of tasks) {
      if (!parked.has(t.id) && (t.dependsOn ?? []).some((d) => parked.has(d))) {
        parked.add(t.id);
        grew = true;
      }
    }
  }
  return parked;
}

/** A model's or a user's spelling ("Must have", "M", "won't") → a priority, or undefined. */
export function coercePriority(s: unknown): Priority | undefined {
  if (typeof s !== "string") return undefined;
  const v = s.toLowerCase().replace(/[^a-z]/g, "");
  if (v.startsWith("must") || v === "m") return "must";
  if (v.startsWith("should") || v === "s") return "should";
  if (v.startsWith("could") || v === "c") return "could";
  if (v.startsWith("wont") || v.startsWith("willnot") || v === "w") return "wont";
  return undefined;
}

/** Criteria or labels from loose input: an array, or one string split on ";" (criteria) or
 *  commas/spaces (labels). Empty entries dropped. */
export function cleanList(v: unknown, split: RegExp): string[] | undefined {
  const items = (Array.isArray(v) ? v : typeof v === "string" ? v.split(split) : [])
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim())
    .filter(Boolean);
  return items.length ? items : undefined;
}

export const cleanCriteria = (v: unknown) => cleanList(v, /\s*;\s*|\n/);
export const cleanLabels = (v: unknown) => {
  const l = cleanList(v, /[\s,]+/)?.map((x) => x.replace(/^#+/, "").toLowerCase()).filter(Boolean);
  return l?.length ? [...new Set(l)] : undefined;
};
