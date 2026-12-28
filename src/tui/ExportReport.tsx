// Export a status report — the `e` dialog on the Reports page. Pick the formats and sections,
// optionally fill in the details (title, who it's by and for, a logo, your own summary, risks,
// decisions and next steps), and export. Everything left empty is written from the build.
// The choices are saved on the project, so the next export starts where this one left off.
// Self-contained like Settings: it owns its keys, Esc included (App's goBack skips this phase).

import React, { useMemo, useState } from "react";
import { Box, Text, useInput } from "ink";
import { Spinner } from "@inkjs/ui";
import { join } from "node:path";
import { C, Panel, SelRow, TextField, KeyHint, useInputActive } from "./components.js";
import { openInBrowser, projectReports } from "./engine.js";
import { loadState } from "../build-state.js";
import { autoStatus, FORMATS, ranDates, RAG_LABEL, SECTIONS, shortName, type FormatId, type Rag, type ReportFields, type ReportSettings, type SectionId, type StatusChoice } from "../report/content.js";
import { exportReport, reportSettings, saveReportSettings, REPORTS_DIR } from "../report/export.js";

type TextKey = Exclude<keyof ReportFields, "status">;

const FIELDS: { key: TextKey; label: string; empty: string }[] = [
  { key: "title", label: "Title", empty: "Project status report" },
  { key: "project", label: "Project name", empty: "" },
  { key: "preparedBy", label: "Prepared by", empty: "you or your team (optional)" },
  { key: "preparedFor", label: "Prepared for", empty: "a client, sponsor or team (optional)" },
  { key: "period", label: "Period", empty: "" },
  { key: "logo", label: "Logo", empty: "path to a PNG, JPG or SVG (optional)" },
  { key: "summary", label: "Summary", empty: "written from the numbers; yours goes above them" },
  { key: "risks", label: "Risks & issues", empty: "found in the build; add yours, separated by ;" },
  { key: "decisions", label: "Decisions needed", empty: "separate items with ; (optional)" },
  { key: "nextSteps", label: "Next steps", empty: "the remaining tasks; add yours, separated by ;" },
];

const STATUS_ORDER: StatusChoice[] = ["auto", "green", "amber", "red"];

type Row =
  | { kind: "format"; id: FormatId }
  | { kind: "section"; id: SectionId }
  | { kind: "status" }
  | { kind: "field"; key: TextKey }
  | { kind: "export" };

type Line = { kind: "header"; text: string } | { kind: "gap" } | { kind: "row"; row: Row; ix: number };

const LABEL_W = 18;

export function ExportReport({ dir, maxRows, onExit, onTyping }: { dir: string; maxRows: number; onExit: () => void; onTyping: (typing: boolean) => void }): React.ReactElement {
  const [settings, setSettings] = useState<ReportSettings>(() => reportSettings(dir));
  const [cur, setCur] = useState(() => 0);
  const [editing, setEditing] = useState<{ key: TextKey; draft: string } | null>(null);
  const [run, setRun] = useState<{ busy: true } | { paths: string[] } | { error: string } | null>(null);
  const active = useInputActive();

  // What an empty field turns into, and the status "Auto" stands for.
  const auto = useMemo(() => {
    const state = loadState(join(dir, "build-state.json"));
    const r = projectReports(dir);
    const rag: Rag | undefined = state && r ? autoStatus({ state, forecast: r.forecast }) : undefined;
    return {
      rag,
      done: r?.forecast.tasks === 0,
      project: state ? shortName(state.idea?.trim() || state.id) : "",
      period: (state && ranDates(state)) ?? "",
    };
  }, [dir]);

  const lines: Line[] = [];
  const rows: Row[] = [];
  const add = (row: Row) => { lines.push({ kind: "row", row, ix: rows.length }); rows.push(row); };
  lines.push({ kind: "header", text: "Formats" });
  for (const f of FORMATS) add({ kind: "format", id: f.id });
  lines.push({ kind: "gap" }, { kind: "header", text: "Sections" });
  for (const s of SECTIONS) add({ kind: "section", id: s.id });
  lines.push({ kind: "gap" }, { kind: "header", text: "Details (all optional)" });
  add({ kind: "status" });
  for (const f of FIELDS) add({ kind: "field", key: f.key });
  lines.push({ kind: "gap" });
  add({ kind: "export" });
  const at = Math.min(cur, rows.length - 1);
  const row = rows[at]!;

  // Saved on every change: the dialog unmounts under the quit or help overlay, and remounts
  // from what's on disk.
  const update = (next: ReportSettings) => {
    setSettings(next);
    saveReportSettings(dir, next);
  };
  const toggle = <T extends string>(list: T[], id: T): T[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const cycleStatus = (dirn: 1 | -1) => {
    const i = STATUS_ORDER.indexOf(settings.fields.status ?? "auto");
    update({ ...settings, fields: { ...settings.fields, status: STATUS_ORDER[(i + dirn + STATUS_ORDER.length) % STATUS_ORDER.length] } });
  };
  const close = () => {
    onTyping(false);
    onExit();
  };
  const startEdit = (key: TextKey) => {
    setEditing({ key, draft: settings.fields[key] ?? "" });
    onTyping(true);
  };
  const stopEdit = (save: boolean) => {
    if (save && editing) update({ ...settings, fields: { ...settings.fields, [editing.key]: editing.draft.trim() || undefined } });
    setEditing(null);
    onTyping(false);
  };
  const doExport = () => {
    setRun({ busy: true });
    exportReport(dir, settings).then((paths) => setRun({ paths }), (e) => setRun({ error: e instanceof Error ? e.message : String(e) }));
  };

  useInput((input, key) => {
    if (editing) {
      if (key.escape) stopEdit(false);
      return; // the text field has the keys
    }
    if (run) {
      if ("busy" in run) return;
      if ("paths" in run) {
        if (input === "o" && run.paths[0]) return openInBrowser(run.paths[0]);
        if (input === "f") return openInBrowser(join(dir, REPORTS_DIR));
        if (key.escape || key.return) return close();
        return;
      }
      if (key.escape || key.return) setRun(null); // the error: back to the form
      return;
    }
    if (key.escape) return close();
    const n = rows.length;
    if (key.upArrow || input === "k") return setCur((at - 1 + n) % n);
    if (key.downArrow || input === "j") return setCur((at + 1) % n);
    if (input === "g" || key.home) return setCur(0);
    if (input === "G" || key.end) return setCur(n - 1);
    if (input === "x") return doExport();
    if (row.kind === "status" && (key.leftArrow || input === "h" || key.rightArrow || input === "l" || input === " " || key.return)) {
      return cycleStatus(key.leftArrow || input === "h" ? -1 : 1);
    }
    if (input === " " || key.return) {
      if (row.kind === "format") return update({ ...settings, formats: toggle(settings.formats, row.id) });
      if (row.kind === "section") return update({ ...settings, sections: toggle(settings.sections, row.id) });
      if (row.kind === "field") return startEdit(row.key);
      if (row.kind === "export" && key.return) return doExport();
    }
    if ((key.backspace || key.delete) && row.kind === "field" && settings.fields[row.key]) {
      update({ ...settings, fields: { ...settings.fields, [row.key]: undefined } });
    }
  }, { isActive: active });

  if (run && "busy" in run) {
    return (
      <Panel title="Export report">
        <Spinner label={`Writing ${settings.formats.map((f) => FORMATS.find((x) => x.id === f)!.label).join(", ")}…`} />
      </Panel>
    );
  }
  if (run && "paths" in run) {
    return (
      <Panel title="Export report">
        <Text color={C.good}>{`✓ Saved ${run.paths.length === 1 ? "the report" : `${run.paths.length} files`} in ${join(dir, REPORTS_DIR)}`}</Text>
        <Box flexDirection="column" marginTop={1}>
          {run.paths.map((p) => <Text key={p} color={C.text}>{`  ${p.split("/").pop()}`}</Text>)}
        </Box>
        <Box marginTop={1}><KeyHint hints={[{ keys: "o", label: "open" }, { keys: "f", label: "open folder" }, { keys: "Esc", label: "close" }]} /></Box>
      </Panel>
    );
  }

  const check = (on: boolean) => (on ? "[x]" : "[ ]");
  const rowText = (r: Row): React.ReactNode => {
    switch (r.kind) {
      case "format": {
        const f = FORMATS.find((x) => x.id === r.id)!;
        return `${check(settings.formats.includes(r.id))} ${f.label} (.${f.ext})`;
      }
      case "section": {
        const s = SECTIONS.find((x) => x.id === r.id)!;
        return (
          <>
            {`${check(settings.sections.includes(r.id))} ${s.label.padEnd(LABEL_W)}`}
            <Text color={C.textMuted}>{s.hint}</Text>
          </>
        );
      }
      case "status": {
        const s = settings.fields.status ?? "auto";
        const label = s === "auto" ? `Auto (${auto.rag ? (auto.done && auto.rag === "green" ? "Complete" : RAG_LABEL[auto.rag]) : "from the build"})` : RAG_LABEL[s];
        return `${"Overall status".padEnd(LABEL_W)}‹ ${label} ›`;
      }
      case "field": {
        const f = FIELDS.find((x) => x.key === r.key)!;
        const value = settings.fields[r.key];
        const empty = r.key === "project" ? auto.project : r.key === "period" ? auto.period || "the dates the build ran" : f.empty;
        return (
          <>
            {f.label.padEnd(LABEL_W)}
            {value ? value : <Text color={C.textMuted}>{empty}</Text>}
          </>
        );
      }
      case "export":
        return <Text bold>{`Export ${settings.formats.length ? settings.formats.map((f) => FORMATS.find((x) => x.id === f)!.label).join(" + ") : "(pick a format)"}`}</Text>;
    }
  };

  // Scroll so the selection stays in view.
  const budget = Math.max(6, maxRows - 4);
  const selLine = lines.findIndex((l) => l.kind === "row" && l.ix === at);
  const start = lines.length > budget ? Math.max(0, Math.min(selLine - Math.floor(budget / 2), lines.length - budget)) : 0;
  const shown = lines.slice(start, start + budget);
  const hint = editing
    ? [{ keys: "Enter", label: "save" }, { keys: "Esc", label: "cancel" }]
    : row.kind === "status"
      ? [{ keys: "←/→", label: "change" }, { keys: "x", label: "export" }, { keys: "Esc", label: "close" }]
      : row.kind === "field"
        ? [{ keys: "Enter", label: "edit" }, { keys: "Backspace", label: "clear" }, { keys: "x", label: "export" }, { keys: "Esc", label: "close" }]
        : [{ keys: "Space", label: "tick" }, { keys: "x", label: "export" }, { keys: "Esc", label: "close" }];

  return (
    <Panel title="Export report">
      {start > 0 ? <Text color={C.dim}>  ↑ more</Text> : null}
      {shown.map((l, i) => {
        if (l.kind === "gap") return <Text key={`g${start + i}`}> </Text>;
        if (l.kind === "header") return <Text key={`h${start + i}`} color={C.text} bold>{`▾ ${l.text}`}</Text>;
        if (editing && l.row.kind === "field" && l.row.key === editing.key) {
          const f = FIELDS.find((x) => x.key === editing.key)!;
          return (
            <Box key={`r${l.ix}`}>
              <Text color={C.marker}>{"→ "}</Text>
              <Text color={C.text} bold>{f.label.padEnd(LABEL_W)}</Text>
              <TextField value={editing.draft} onChange={(v) => setEditing((e) => (e ? { ...e, draft: v } : e))} onSubmit={() => stopEdit(true)} placeholder={f.empty} />
            </Box>
          );
        }
        return <SelRow key={`r${l.ix}`} sel={l.ix === at}>{rowText(l.row)}</SelRow>;
      })}
      {start + budget < lines.length ? <Text color={C.dim}>  ↓ more</Text> : null}
      {run && "error" in run ? <Box marginTop={1}><Text color={C.bad}>{`${run.error}  (Enter to go back)`}</Text></Box> : null}
      <Box marginTop={1}><KeyHint hints={hint} /></Box>
    </Panel>
  );
}
