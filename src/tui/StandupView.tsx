// The Standup page: what happened since you last looked, what's stuck, what's next, and what each
// role did. Presentational: the digest comes from engine.projectStandup.

import React from "react";
import { Box, Text } from "ink";
import { C, ROLE_META } from "./components.js";
import type { Standup } from "../standup.js";
import { money } from "../report/format.js";

/** "2 h ago", "yesterday 14:20", "Dec 28". */
export function ago(at: number, now: number): string {
  const min = Math.round((now - at) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = new Date(at);
  return h < 48 ? `yesterday ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

/** One line for the Overview: "Since you last looked (2 h ago): 3 done · 1 failed · $0.42".
 *  Null on a first visit (there's no "since") or when nothing ran since. */
export function standupLine(s: Standup, now: number): string | null {
  if (!s.runs || !s.since) return null;
  const parts = [
    s.finished.length ? `${s.finished.length} done` : "",
    s.failedRuns ? `${s.failedRuns} failed run${s.failedRuns === 1 ? "" : "s"}` : "",
    s.runs ? money(s.spent) : "",
    s.blockers.length ? `${s.blockers.length} to look at` : "",
  ].filter(Boolean);
  return `Since you last looked (${ago(s.since, now)}): ${parts.join(" · ")}`;
}

function Section({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  return (
    <Box marginTop={1} flexDirection="column">
      <Text bold color={C.text}>{title}</Text>
      {children}
    </Box>
  );
}

export function StandupView({ s, rows, now = Date.now() }: { s: Standup; rows: number; now?: number }): React.ReactElement {
  const cap = (n: number) => Math.max(1, Math.floor(n));
  const finishedRows = cap((rows - 14) / 3);
  const nextRows = cap((rows - 14) / 4);
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text color={C.dim}>{s.since ? `Since you last looked, ${ago(s.since, now)}   ` : "Since the project started   "}</Text>
        {s.runs ? (
          <>
            <Text color={C.text} bold>{`${s.finished.length} done`}</Text>
            <Text color={C.textMuted}>{` · ${s.runs} run${s.runs === 1 ? "" : "s"}`}</Text>
            {s.failedRuns ? <Text color={C.warn}>{` · ${s.failedRuns} failed`}</Text> : null}
            <Text color={C.textMuted}>{` · ${money(s.spent)}`}</Text>
          </>
        ) : (
          <Text color={C.textMuted}>nothing ran</Text>
        )}
      </Text>

      <Section title="Blockers">
        {s.blockers.length ? s.blockers.map((b, i) => (
          <Text key={i} wrap="truncate-end" color={b.level === "bad" ? C.bad : C.warn}>{`▲ ${b.text}`}</Text>
        )) : <Text color={C.good}>✓ Nothing is stuck.</Text>}
      </Section>

      {s.finished.length ? (
        <Section title="Done">
          {s.finished.slice(0, finishedRows).map((t) => (
            <Text key={t.id} wrap="truncate-end">
              <Text color={C.good}>✓ </Text>
              <Text color={C.text}>{`${t.id} ${t.title}`}</Text>
              <Text color={C.textMuted}>{`   ${ROLE_META[t.capability].label}`}</Text>
            </Text>
          ))}
          {s.finished.length > finishedRows ? <Text color={C.textMuted}>{`${s.finished.length - finishedRows} more`}</Text> : null}
        </Section>
      ) : null}

      {s.byRole.length ? (
        <Section title="Who did what">
          {s.byRole.map((r) => (
            <Text key={r.capability} wrap="truncate-end">
              <Text color={C.text}>{ROLE_META[r.capability].label.padEnd(12)}</Text>
              <Text color={C.text} bold>{`${r.done} done`.padStart(8)}</Text>
              <Text color={r.failed ? C.warn : C.textMuted}>{(r.failed ? `${r.failed} failed` : "").padStart(10)}</Text>
              <Text color={C.textMuted}>{money(r.cost).padStart(8)}</Text>
              <Text color={C.textMuted}>{r.tasks.length ? `   ${r.tasks.join(" · ")}` : ""}</Text>
            </Text>
          ))}
        </Section>
      ) : null}

      <Section title="Up next">
        {s.next.length ? (
          <>
            {s.next.slice(0, nextRows).map((t) => (
              <Text key={t.id} wrap="truncate-end">
                <Text color={t.critical ? C.accent : C.textMuted}>{t.critical ? "★ " : "  "}</Text>
                <Text color={C.text}>{`${t.id} ${t.title}`}</Text>
                <Text color={C.textMuted}>{`   ${ROLE_META[t.capability].label}${t.critical ? " · holds up the finish" : ""}`}</Text>
              </Text>
            ))}
            {s.next.length > nextRows ? <Text color={C.textMuted}>{`${s.next.length - nextRows} more ready`}</Text> : null}
          </>
        ) : (
          <Text color={C.textMuted}>{s.allDone ? "Everything planned is done." : "Nothing can start until the blockers above are sorted."}</Text>
        )}
      </Section>
    </Box>
  );
}
