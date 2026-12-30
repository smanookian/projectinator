// The message log — `L` on any page. Status messages (pushed, exported, deleted, errors) used
// to vanish with the next action; this keeps every one from this session, newest first.

import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import { C, Panel, useInputActive } from "./components.js";

export interface LogEntry {
  at: number;
  text: string;
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

export function MessageLog({ entries, maxRows }: { entries: LogEntry[]; maxRows: number }): React.ReactElement {
  const active = useInputActive();
  const [top, setTop] = useState(0);
  const rows = Math.max(3, maxRows - 6);
  const newest = [...entries].reverse();
  const last = Math.max(0, newest.length - rows);
  useInput((input, key) => {
    if (key.downArrow || input === "j") setTop((t) => Math.min(last, t + 1));
    else if (key.upArrow || input === "k") setTop((t) => Math.max(0, t - 1));
    else if (key.pageDown) setTop((t) => Math.min(last, t + rows));
    else if (key.pageUp) setTop((t) => Math.max(0, t - rows));
  }, { isActive: active });
  return (
    <Panel title="Messages">
      {newest.length ? (
        newest.slice(top, top + rows).map((e, i) => (
          <Text key={top + i} wrap="wrap">
            <Text color={C.dim}>{`${clock(e.at)}  `}</Text>
            <Text color={C.text}>{e.text}</Text>
          </Text>
        ))
      ) : (
        <Text color={C.textMuted}>No messages yet. What the app tells you (pushed, exported, deleted…) collects here.</Text>
      )}
      <Box marginTop={1}>
        <Text color={C.textMuted}>
          {newest.length > rows ? `${top + 1}–${Math.min(newest.length, top + rows)} of ${newest.length} · ↑↓ scroll · ` : ""}Esc close
        </Text>
      </Box>
    </Panel>
  );
}
