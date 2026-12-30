// A board you edit in place: pick a card and change it right there — the prompt opens in the
// details pane, and every change goes out through `onChange` at once. Used for a saved
// project's board (changes save to disk) and for the plan board before a build (changes stay in
// the plan until you build). Built (done) tasks are locked except their epic and note.
// Mode keys (build, move to Ready, break down an epic…) come in through `onKey`.

import React, { useRef, useState } from "react";
import { Box, Text, useInput, type Key } from "ink";
import type { Capability, Difficulty, Task } from "../types.js";
import { C, ROLE_META, TextField, useInputActive } from "./components.js";
import { TaskBoard } from "./TaskBoard.js";
import { COLUMNS, byColumn, columnOf, firstCard, type BoardTask, type Col } from "./Kanban.js";
import { estimateTokens } from "../estimate.js";
import { PRIORITIES, PRIORITY_LABEL, cleanCriteria, cleanLabels } from "../priority.js";

const CAPS: Capability[] = ["plan", "design", "code", "review", "test", "ops"];
const DIFFS: Difficulty[] = ["trivial", "low", "medium", "high"];

type Prompt = { kind: "title" | "epic" | "deps" | "notes" | "acceptance" | "labels" | "wip" | "filter" | "add"; draft: string; col?: Col };

const LABEL: Record<Prompt["kind"], string> = {
  title: "Title",
  epic: "Epic",
  deps: "Depends on (ids)",
  notes: "Note (yours only, never sent to the model)",
  acceptance: "Done when (separate with ;)",
  labels: "Labels (space or comma)",
  wip: "WIP limit (empty = none)",
  add: "New task",
  filter: "Filter",
};

/** One board change, so `u` can take it back. */
interface Change {
  label: string;
  before: Task[];
  after: Task[];
}
const UNDO_DEPTH = 50;

/** Cards matching every word of `query` (in the id, title, epic, role, difficulty, status,
 *  priority, labels, criteria or note). Each card keeps the column it has on the whole board: a
 *  card whose dependency is filtered out still sits in Backlog. */
export function filterCards(view: BoardTask[], query: string): BoardTask[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return view;
  const done = new Set(view.filter((t) => t.status === "done" || t.status === "skipped").map((t) => t.id));
  return view
    .map((t) => ({ ...t, column: columnOf(t, done) }))
    .filter((t) => {
      const text = [
        t.id, t.title, t.epic, ROLE_META[t.capability].label, t.difficulty, t.status, t.notes,
        t.priority ? PRIORITY_LABEL[t.priority] : "", ...(t.labels ?? []).map((l) => `#${l}`), ...(t.acceptance ?? []),
      ].filter(Boolean).join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
}

/** The edit keys every board answers, for the help screen. */
export const BOARD_KEYS: { keys: string; label: string }[] = [
  { keys: "←→ ↑↓ / h l j k", label: "move between cards" },
  { keys: "g / G", label: "top / bottom of column" },
  { keys: "e", label: "edit the title" },
  { keys: "a", label: "add a task to this epic" },
  { keys: "d", label: "delete (u brings it back)" },
  { keys: "u", label: "undo the last change" },
  { keys: "n", label: "note" },
  { keys: "p", label: "priority: must → should → could → won't" },
  { keys: "w", label: "done when (acceptance criteria)" },
  { keys: "#", label: "labels" },
  { keys: "E", label: "epic" },
  { keys: "D", label: "depends on" },
  { keys: "c / f", label: "next role / next difficulty" },
  { keys: "K / J", label: "move the card up / down" },
  { keys: "/", label: "filter the cards (Esc clears)" },
  { keys: "W", label: "WIP limit for the card's column" },
];

export function EditBoard({
  tasks,
  view,
  doneIds = new Set(),
  maxPerCol,
  labels,
  footer,
  notice,
  onChange,
  onKey,
  onBack,
  onTyping,
  onLog,
  wip,
  onWip,
}: {
  tasks: Task[];
  /** The same tasks as board cards (status, column, spend, model). */
  view: BoardTask[];
  /** Built tasks: locked except epic and note. */
  doneIds?: Set<string>;
  maxPerCol: number;
  labels?: Partial<Record<Col, string>>;
  /** The quiet key line in the details pane when no prompt or message is showing. */
  footer: string;
  /** A status from the mode (e.g. "Breaking down…"), shown instead of the footer. */
  notice?: React.ReactNode;
  onChange: (tasks: Task[]) => void;
  /** Mode keys, tried before the edit keys: true = handled, a string = handled + show it. */
  onKey?: (input: string, key: Key, selected: Task | undefined) => boolean | string | void;
  onBack: () => void;
  /** True while a prompt owns the keyboard (so the app's single-key shortcuts stay off). */
  onTyping: (typing: boolean) => void;
  /** Deletes and undos, for the app's message log. */
  onLog?: (text: string) => void;
  /** Column WIP limits, and where `W` saves a new one (boards without it have no limits). */
  wip?: Partial<Record<Col, number>>;
  onWip?: (col: Exclude<Col, "done">, limit: number | undefined) => void;
}): React.ReactElement {
  const active = useInputActive();
  const [selectedId, setSelectedId] = useState<string | undefined>(() => firstCard(view));
  const [prompt, setPromptState] = useState<Prompt | null>(null);
  const [message, setMessage] = useState("");
  const [filter, setFilter] = useState("");
  // While the filter is being typed it applies as you type.
  const query = prompt?.kind === "filter" ? prompt.draft : filter;
  const shown = filterCards(view, query);
  // The Enter that submits a prompt also reaches this board's handler in the same keypress;
  // without this it would run a mode key (the plan board builds on Enter).
  const justSubmitted = useRef(false);
  const setPrompt = (p: Prompt | null) => {
    setPromptState(p);
    onTyping(p !== null); // a prompt owns the keyboard
  };
  const selected = tasks.find((t) => t.id === selectedId);
  const locked = !!selected && doneIds.has(selected.id);

  // Every change goes through here, so `u` can undo it.
  const history = useRef<Change[]>([]);
  const change = (next: Task[], label: string) => {
    history.current = [...history.current.slice(1 - UNDO_DEPTH), { label, before: tasks, after: next }];
    onChange(next);
  };
  const undo = () => {
    const last = history.current.at(-1);
    if (!last) return setMessage("Nothing to undo.");
    history.current = history.current.slice(0, -1);
    // The board can change under us (a build finishing a task): don't roll that back.
    if (JSON.stringify(last.after) !== JSON.stringify(tasks)) {
      history.current = [];
      return setMessage("The board changed since then, so there's nothing to undo.");
    }
    onChange(last.before);
    const msg = `Undid: ${last.label}.`;
    setMessage(msg);
    onLog?.(msg);
  };

  const update = (id: string, patch: Partial<Task>, label: string) => change(tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)), `${label} of ${id}`);

  const nextId = () => {
    const ids = new Set(tasks.map((t) => t.id));
    let n = tasks.length + 1;
    let id = `T-${String(n).padStart(2, "0")}`;
    while (ids.has(id)) id = `T-${String(++n).padStart(2, "0")}`;
    return id;
  };

  // Move the card past its neighbour in the same column (board order = task order).
  const reorder = (dir: -1 | 1) => {
    if (!selected) return;
    const done = new Set(view.filter((t) => t.status === "done" || t.status === "skipped").map((t) => t.id));
    const me = view.find((t) => t.id === selected.id);
    if (!me) return;
    const col = byColumn(view)[columnOf(me, done)];
    const neighbour = col[col.findIndex((t) => t.id === selected.id) + dir];
    if (!neighbour) return;
    const next = [...tasks];
    const a = next.findIndex((t) => t.id === selected.id);
    const b = next.findIndex((t) => t.id === neighbour.id);
    [next[a], next[b]] = [next[b]!, next[a]!];
    change(next, `move ${selected.id}`);
  };

  const submit = (p: Prompt & { draft: string }) => {
    justSubmitted.current = true;
    queueMicrotask(() => { justSubmitted.current = false; });
    const text = p.draft.trim();
    if (p.kind === "filter") setFilter(text);
    else if (p.kind === "wip" && p.col && p.col !== "done") {
      const n = Number.parseInt(text, 10);
      onWip?.(p.col, Number.isFinite(n) && n > 0 ? n : undefined);
    }
    else if (p.kind === "add") {
      if (text) {
        const id = nextId();
        change([...tasks, { id, title: text, capability: "code", difficulty: "low", dependsOn: [], epic: selected?.epic || "General", estTokens: estimateTokens("code", "low") }], `add ${id}`);
        setSelectedId(id);
      }
    } else if (selected) {
      if (p.kind === "title") update(selected.id, { title: text || selected.title }, "title");
      else if (p.kind === "epic") update(selected.id, { epic: text || selected.epic }, "epic");
      else if (p.kind === "notes") update(selected.id, { notes: text || undefined }, "note");
      else if (p.kind === "acceptance") update(selected.id, { acceptance: cleanCriteria(text) }, "done when");
      else if (p.kind === "labels") update(selected.id, { labels: cleanLabels(text) }, "labels");
      else if (p.kind === "deps") {
        const ids = new Set(tasks.map((t) => t.id));
        const deps = text.split(/[\s,]+/).filter((d) => d && d !== selected.id && ids.has(d));
        update(selected.id, { dependsOn: [...new Set(deps)] }, "dependencies");
      }
    }
    setPrompt(null);
  };

  const remove = (task: Task) => {
    const ix = tasks.findIndex((t) => t.id === task.id);
    const rest = tasks.filter((t) => t.id !== task.id);
    change(rest.map((t) => ({ ...t, dependsOn: (t.dependsOn ?? []).filter((d) => d !== task.id) })), `delete ${task.id}`);
    setSelectedId(rest[Math.min(ix, rest.length - 1)]?.id);
    setMessage(`Deleted ${task.id} · u to undo`);
    onLog?.(`Deleted ${task.id} ${task.title}.`);
  };

  useInput((input, key) => {
    if (prompt) {
      if (key.escape) {
        if (prompt.kind === "filter") setFilter(""); // Esc on the filter clears it
        setPrompt(null);
      }
      return; // the text field has the keyboard
    }
    if (justSubmitted.current) return;
    if (filter && (key.escape || key.backspace || key.delete)) return setFilter(""); // first Esc clears the filter
    if (key.escape || key.backspace || key.delete) return onBack();
    setMessage("");
    if (input === "/") return setPrompt({ kind: "filter", draft: filter });
    const handled = onKey?.(input, key, selected);
    if (typeof handled === "string") return setMessage(handled);
    if (handled) return;
    if (input === "a") return setPrompt({ kind: "add", draft: "" });
    if (input === "u") return undo();
    if (!selected) return;
    if (input === "W" && onWip) {
      const done = new Set(view.filter((t) => t.status === "done" || t.status === "skipped").map((t) => t.id));
      const me = view.find((t) => t.id === selected.id);
      const col = me ? columnOf(me, done) : "backlog";
      if (col === "done") return setMessage("Done has no WIP limit: work there is finished.");
      return setPrompt({ kind: "wip", col, draft: wip?.[col] ? String(wip[col]) : "" });
    }
    if (input === "K") return reorder(-1);
    if (input === "J") return reorder(1);
    if (input === "n") return setPrompt({ kind: "notes", draft: selected.notes ?? "" });
    if (input === "E") return setPrompt({ kind: "epic", draft: selected.epic || "General" });
    if (input === "#") return setPrompt({ kind: "labels", draft: (selected.labels ?? []).join(" ") });
    if (locked && input.length === 1 && "eDcfdpw".includes(input)) {
      setMessage(`${selected.id} is already built — only its epic (E), labels (#) and note (n) can change.`);
      return;
    }
    if (input === "w") return setPrompt({ kind: "acceptance", draft: (selected.acceptance ?? []).join("; ") });
    if (input === "p") {
      // Unset → must → should → could → won't → unset.
      const next = selected.priority ? PRIORITIES[PRIORITIES.indexOf(selected.priority) + 1] : PRIORITIES[0];
      return update(selected.id, { priority: next }, "priority");
    }
    if (input === "e") setPrompt({ kind: "title", draft: selected.title });
    else if (input === "D") setPrompt({ kind: "deps", draft: (selected.dependsOn ?? []).join(" ") });
    else if (input === "d") remove(selected);
    else if (input === "c") {
      const cap = CAPS[(CAPS.indexOf(selected.capability) + 1) % CAPS.length]!;
      update(selected.id, { capability: cap, estTokens: estimateTokens(cap, selected.difficulty) }, "role");
    } else if (input === "f") {
      const diff = DIFFS[(DIFFS.indexOf(selected.difficulty) + 1) % DIFFS.length]!;
      update(selected.id, { difficulty: diff, estTokens: estimateTokens(selected.capability, diff) }, "difficulty");
    }
  }, { isActive: active });

  const line = prompt ? (
    <Box>
      <Text color={C.accent}>{`${prompt.kind === "wip" ? `WIP limit for ${labels?.[prompt.col!] ?? COLUMNS.find((c) => c.key === prompt.col)?.label} (empty = none)` : LABEL[prompt.kind]}: `}</Text>
      {/* Keyed so each prompt starts from its own text, not the last prompt's. */}
      {/* Functional update: the field can report a change after submit closed the prompt,
          and a stale `{ ...prompt }` would reopen it. */}
      <TextField key={`${prompt.kind}-${selectedId}`} value={prompt.draft} onChange={(v) => setPromptState((p) => (p ? { ...p, draft: v } : p))} onSubmit={() => submit(prompt)} />
    </Box>
  ) : message ? (
    <Text color={C.warn} wrap="truncate-end">{message}</Text>
  ) : notice ? (
    notice
  ) : filter ? (
    <Text color={C.textMuted} wrap="truncate-end">
      <Text color={C.accent}>{`Filter: ${filter}`}</Text>{` · ${shown.length} of ${view.length} cards · / change · Esc clear`}
    </Text>
  ) : (
    <Text color={C.textMuted} wrap="truncate-end">{footer}</Text>
  );

  return (
    <TaskBoard
      tasks={shown}
      selectedId={selectedId}
      onSelect={setSelectedId}
      maxPerCol={maxPerCol}
      labels={labels}
      wip={wip}
      epicSource={view}
      hints="e edit · a add · d delete · u undo"
      empty={filter && view.length
        ? "No card matches the filter. / changes it, Esc clears it."
        : "No tasks yet. a adds a card here, or Overview → Add to backlog describes the work and the PM plans it."}
      prompt={line}
      navDisabled={prompt !== null}
    />
  );
}
