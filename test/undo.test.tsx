// Undo instead of "are you sure": the board's u, and a deleted project's trash.

import React, { useState } from "react";
import { render } from "ink-testing-library";
import { describe, it, expect } from "vitest";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EditBoard } from "../src/tui/EditBoard.js";
import { deleteProject, purgeTrash, restoreProject, tuiRoot, TRASH_DAYS } from "../src/tui/engine.js";
import { dataHome } from "../src/tui/config.js";
import type { BoardTask } from "../src/tui/Kanban.js";
import type { Task } from "../src/types.js";

const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const task = (id: string, extra: Partial<Task> = {}): Task => ({ id, title: `task ${id}`, epic: "E", capability: "code", difficulty: "low", estTokens: { input: 1, output: 1 }, ...extra });

const start = [task("T-01"), task("T-02", { dependsOn: ["T-01"] }), task("T-03", { dependsOn: ["T-01", "T-02"] })];

/** The board with its tasks in state, as App and the plan board hold them. `outside` lets a
 *  test change the board behind the editor's back (a build finishing a task). */
function Board({ log, expose }: { log: string[]; expose: (set: (t: Task[]) => void, get: () => Task[]) => void }) {
  const [tasks, setTasks] = useState(start);
  expose(setTasks, () => tasks);
  const view: BoardTask[] = tasks.map((t) => ({ ...t, status: "pending" }));
  return <EditBoard tasks={tasks} view={view} maxPerCol={5} footer="keys" onChange={setTasks} onBack={() => {}} onTyping={() => {}} onLog={(m) => log.push(m)} />;
}

describe("board undo", () => {
  const mount = async () => {
    const log: string[] = [];
    let set!: (t: Task[]) => void, get!: () => Task[];
    const r = render(<Board log={log} expose={(s, g) => { set = s; get = g; }} />);
    await tick(100);
    const key = async (s: string) => { r.stdin.write(s); await tick(); };
    return { r, log, key, set: (t: Task[]) => set(t), get: () => get() };
  };

  it("d deletes at once (and drops it from other tasks' dependencies); u brings it all back", async () => {
    const { r, log, key, get } = await mount();
    await key("d");
    const gone = /Deleted (T-\d\d) · u to undo/.exec(r.lastFrame() ?? "")![1]!;
    expect(get().map((t) => t.id)).not.toContain(gone);
    expect(get().flatMap((t) => t.dependsOn ?? [])).not.toContain(gone);
    expect(log).toEqual([`Deleted ${gone} task ${gone}.`]);
    await key("u");
    expect(get()).toEqual(start);
    expect(r.lastFrame()).toContain(`Undid: delete ${gone}.`);
    await key("u");
    expect(r.lastFrame()).toContain("Nothing to undo.");
    r.unmount();
  });

  it("undoes several changes, last first", async () => {
    const { r, key, get } = await mount();
    await key("f"); // difficulty
    await key("d");
    await key("u");
    expect(get()).toHaveLength(3);
    expect(get().some((t) => t.difficulty === "medium")).toBe(true);
    await key("u");
    expect(get()).toEqual(start);
    r.unmount();
  });

  it("won't undo over a change made outside the board", async () => {
    const { r, key, get, set } = await mount();
    await key("d");
    const now = get();
    set([...now, task("T-09")]); // e.g. the build added a task meanwhile
    await tick();
    await key("u");
    expect(r.lastFrame()).toContain("The board changed since then");
    expect(get().map((t) => t.id)).toContain("T-09");
    r.unmount();
  });
});

describe("project trash", () => {
  const project = (name: string) => {
    const dir = join(tuiRoot(), name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "index.html"), "<h1>hi</h1>");
    return dir;
  };

  it("a deleted project moves to the trash and comes back whole", () => {
    const dir = project("trash-me");
    const path = deleteProject(dir);
    expect(existsSync(dir)).toBe(false);
    expect(existsSync(join(path, "index.html"))).toBe(true);
    expect(restoreProject(path, dir)).toEqual({ ok: true });
    expect(existsSync(join(dir, "index.html"))).toBe(true);
    expect(restoreProject(path, dir).ok).toBe(false); // already back
  });

  it("won't restore over a project that took the name since", () => {
    const dir = project("taken");
    const path = deleteProject(dir);
    project("taken");
    expect(restoreProject(path, dir)).toMatchObject({ ok: false, error: expect.stringMatching(/exists again/) });
  });

  it("empties itself of projects deleted more than a week ago", () => {
    const old = deleteProject(project("old-one"));
    const recent = deleteProject(project("recent-one"));
    const at = (p: string) => Number(p.split("/").pop()!.split("-")[0]);
    purgeTrash(at(recent) + TRASH_DAYS * 86_400_000 - 1);
    expect(existsSync(old) && existsSync(recent)).toBe(true);
    purgeTrash(at(recent) + TRASH_DAYS * 86_400_000 + 1);
    expect(readdirSync(join(dataHome(), "trash")).filter((n) => n.endsWith("-one"))).toEqual([]);
  });
});
