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
import { byColumn, columnOf, firstCard, type BoardTask, type Col } from "./Kanban.js";
import { estimateTokens } from "../estimate.js";

const CAPS: Capability[] = ["plan", "design", "code", "review", "test", "ops"];
const DIFFS: Difficulty[] = ["trivial", "low", "medium", "high"];

type Prompt =
  | { kind: "title" | "epic" | "deps" | "notes" | "filter"; draft: string }
  | { kind: "add"; draft: string }
  | { kind: "delete" };

const LABEL: Record<Prompt["kind"], string> = {
  title: "Title",
  epic: "Epic",
  deps: "Depends on (ids)",
  notes: "Note (yours only, never sent to the model)",
  add: "New task",
  filter: "Filter",
  delete: "",
};

/** Cards matching every word of `query` (in the id, title, epic, role, difficulty, status or
 *  note). Each card keeps the column it has on the whole board: a card whose dependency is
 *  filtered out still sits in Backlog. */
export function filterCards(view: BoardTask[], query: string): BoardTask[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return view;
  const done = new Set(view.filter((t) => t.status === "done" || t.status === "skipped").map((t) => t.id));
  return view
    .map((t) => ({ ...t, column: columnOf(t, done) }))
    .filter((t) => {
      const text = [t.id, t.title, t.epic, ROLE_META[t.capability].label, t.difficulty, t.status, t.notes].filter(Boolean).join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
}

/** The edit keys every board answers, for the help screen. */
export const BOARD_KEYS: { keys: string; label: string }[] = [
  { keys: "←→ ↑↓ / h l j k", label: "move between cards" },
  { keys: "g / G", label: "top / bottom of column" },
  { keys: "e", label: "edit the title" },
  { keys: "a", label: "add a task to this epic" },
  { keys: "d", label: "delete (asks first)" },
  { keys: "n", label: "note" },
  { keys: "E", label: "epic" },
  { keys: "D", label: "depends on" },
  { keys: "c / f", label: "next role / next difficulty" },
  { keys: "K / J", label: "move the card up / down" },
  { keys: "/", label: "filter the cards (Esc clears)" },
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
    onTyping(p !== null); // a prompt (even the delete y/n) owns the keyboard
  };
  const selected = tasks.find((t) => t.id === selectedId);
  const locked = !!selected && doneIds.has(selected.id);

  const update = (id: string, patch: Partial<Task>) => onChange(tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)));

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
    onChange(next);
  };

  const submit = (p: Prompt & { draft: string }) => {
    justSubmitted.current = true;
    queueMicrotask(() => { justSubmitted.current = false; });
    const text = p.draft.trim();
    if (p.kind === "filter") setFilter(text);
    else if (p.kind === "add") {
      if (text) {
        const id = nextId();
        onChange([...tasks, { id, title: text, capability: "code", difficulty: "low", dependsOn: [], epic: selected?.epic || "General", estTokens: estimateTokens("code", "low") }]);
        setSelectedId(id);
      }
    } else if (selected) {
      if (p.kind === "title") update(selected.id, { title: text || selected.title });
      else if (p.kind === "epic") update(selected.id, { epic: text || selected.epic });
      else if (p.kind === "notes") update(selected.id, { notes: text || undefined });
      else if (p.kind === "deps") {
        const ids = new Set(tasks.map((t) => t.id));
        const deps = text.split(/[\s,]+/).filter((d) => d && d !== selected.id && ids.has(d));
        update(selected.id, { dependsOn: [...new Set(deps)] });
      }
    }
    setPrompt(null);
  };

  useInput((input, key) => {
    if (prompt?.kind === "delete") {
      if (input === "y" && selected) {
        const ix = tasks.findIndex((t) => t.id === selected.id);
        const rest = tasks.filter((t) => t.id !== selected.id);
        onChange(rest.map((t) => ({ ...t, dependsOn: (t.dependsOn ?? []).filter((d) => d !== selected.id) })));
        setSelectedId(rest[Math.min(ix, rest.length - 1)]?.id);
        setMessage(`Deleted ${selected.id}.`);
      }
      setPrompt(null);
      return;
    }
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
    if (!selected) return;
    if (input === "K") return reorder(-1);
    if (input === "J") return reorder(1);
    if (input === "n") return setPrompt({ kind: "notes", draft: selected.notes ?? "" });
    if (input === "E") return setPrompt({ kind: "epic", draft: selected.epic || "General" });
    if (locked && (input === "e" || input === "D" || input === "c" || input === "f" || input === "d")) {
      setMessage(`${selected.id} is already built — only its epic (E) and note (n) can change.`);
      return;
    }
    if (input === "e") setPrompt({ kind: "title", draft: selected.title });
    else if (input === "D") setPrompt({ kind: "deps", draft: (selected.dependsOn ?? []).join(" ") });
    else if (input === "d") setPrompt({ kind: "delete" });
    else if (input === "c") {
      const cap = CAPS[(CAPS.indexOf(selected.capability) + 1) % CAPS.length]!;
      update(selected.id, { capability: cap, estTokens: estimateTokens(cap, selected.difficulty) });
    } else if (input === "f") {
      const diff = DIFFS[(DIFFS.indexOf(selected.difficulty) + 1) % DIFFS.length]!;
      update(selected.id, { difficulty: diff, estTokens: estimateTokens(selected.capability, diff) });
    }
  }, { isActive: active });

  const line = prompt?.kind === "delete" ? (
    <Text color={C.warn}>{`Delete ${selected?.id ?? ""}? y to delete, any other key keeps it`}</Text>
  ) : prompt ? (
    <Box>
      <Text color={C.accent}>{`${LABEL[prompt.kind]}: `}</Text>
      {/* Keyed so each prompt starts from its own text, not the last prompt's. */}
      {/* Functional update: the field can report a change after submit closed the prompt,
          and a stale `{ ...prompt }` would reopen it. */}
      <TextField key={`${prompt.kind}-${selectedId}`} value={prompt.draft} onChange={(v) => setPromptState((p) => (p && p.kind !== "delete" ? { ...p, draft: v } : p))} onSubmit={() => submit(prompt)} />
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
      hints="e edit · a add · d delete"
      prompt={line}
      navDisabled={prompt !== null}
    />
  );
}
