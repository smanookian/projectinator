// The live feed behind a card: what its role is saying and doing right now (text as it streams,
// each tool it calls) and the Tester's latest screenshot. Pure: Pi's session events in, a short
// rolling transcript out; the UI keeps one feed per task.

export type LiveEntry =
  | { kind: "start"; round: number; model: string }
  | { kind: "text"; delta: string }
  | { kind: "tool"; name: string; detail?: string }
  | { kind: "toolError"; name: string }
  | { kind: "shot"; path: string };

export interface LiveLine { kind: "text" | "tool" | "error" | "note"; text: string }

export interface LiveFeed {
  lines: LiveLine[];
  /** Absolute path of the newest screenshot (Tester runs only). */
  shot?: string;
  /** Bumped on every change, so a viewer can tell the feed moved. */
  rev: number;
}

export const EMPTY_FEED: LiveFeed = { lines: [], rev: 0 };
const MAX_LINES = 300;
const oneLine = (s: string, max = 70) => {
  const l = s.replace(/\s+/g, " ").trim();
  return l.length > max ? `${l.slice(0, max - 1)}…` : l;
};

/** What a tool call is about, in a few words: the file, the command, the pattern. */
function toolDetail(args: unknown): string | undefined {
  if (!args || typeof args !== "object") return undefined;
  const a = args as Record<string, unknown>;
  const v = a.path ?? a.file_path ?? a.filePath ?? a.command ?? a.pattern ?? a.url ?? a.query;
  return typeof v === "string" && v.trim() ? oneLine(v, 60) : undefined;
}

/** One of Pi's session events → a feed entry, or null for the ones the feed ignores (thinking,
 *  bookkeeping). */
export function toLive(ev: unknown): LiveEntry | null {
  const e = ev as { type?: string; toolName?: string; args?: unknown; isError?: boolean; assistantMessageEvent?: { type?: string; delta?: string } };
  if (e.type === "message_update" && e.assistantMessageEvent?.type === "text_delta" && e.assistantMessageEvent.delta) {
    return { kind: "text", delta: e.assistantMessageEvent.delta };
  }
  if (e.type === "tool_execution_start" && e.toolName) return { kind: "tool", name: e.toolName, detail: toolDetail(e.args) };
  if (e.type === "tool_execution_end" && e.isError && e.toolName) return { kind: "toolError", name: e.toolName };
  return null;
}

/** The feed with one more entry. Streaming text joins the line it continues; a newline starts a
 *  new one. Keeps the last MAX_LINES lines. */
export function appendLive(feed: LiveFeed, e: LiveEntry): LiveFeed {
  const lines = [...feed.lines];
  let shot = feed.shot;
  if (e.kind === "start") lines.push({ kind: "note", text: `${e.round ? `Fix round ${e.round}` : "Started"} · ${e.model}` });
  else if (e.kind === "tool") lines.push({ kind: "tool", text: `→ ${e.name}${e.detail ? ` ${e.detail}` : ""}` });
  else if (e.kind === "toolError") lines.push({ kind: "error", text: `✗ ${e.name} failed` });
  else if (e.kind === "shot") {
    shot = e.path;
    lines.push({ kind: "note", text: "Screenshot taken" });
  } else {
    const parts = e.delta.split("\n");
    const last = lines.at(-1);
    if (last?.kind === "text") lines[lines.length - 1] = { kind: "text", text: last.text + parts[0] };
    else lines.push({ kind: "text", text: parts[0]! });
    for (const p of parts.slice(1)) lines.push({ kind: "text", text: p });
  }
  // Blank text lines between paragraphs: keep one, drop runs.
  const tidy = lines.filter((l, i) => !(l.kind === "text" && !l.text.trim() && (i === 0 || (lines[i - 1]!.kind === "text" && !lines[i - 1]!.text.trim()))));
  return { lines: tidy.slice(-MAX_LINES), shot, rev: feed.rev + 1 };
}
