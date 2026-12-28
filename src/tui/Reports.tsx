// Reports — a project's forecast, burn-up and cost breakdown, one tab each (←/→ or 1-3).
// Presentational: the numbers come from engine.projectReports, the tab from App.

import React from "react";
import { Box, Text } from "ink";
import { C, ROLE_META } from "./components.js";
import { modelLabel, type ProjectReports } from "./engine.js";
import { MIN_SAMPLES, type Range } from "../forecast.js";
import type { Capability } from "../types.js";
import type { Burnup } from "../burnup.js";
import type { CostSlice } from "../breakdown.js";

export const REPORT_TABS = ["Forecast", "Burn-up", "Cost"] as const;
export type ReportTab = 0 | 1 | 2;

const money = (n: number) => `$${n.toFixed(2)}`;
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** "25 min", "1 h 40 min", "40 s". */
export function duration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`;
}

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function Tabs({ tab }: { tab: ReportTab }): React.ReactElement {
  return (
    <Box flexShrink={0} marginBottom={1}>
      {REPORT_TABS.map((label, i) => (
        <Box key={label} backgroundColor={i === tab ? C.accent : C.titleBar} paddingX={1} marginRight={1}>
          <Text bold={i === tab} color={i === tab ? C.onAccent : C.textMuted}>{`${i + 1} ${label}`}</Text>
        </Box>
      ))}
    </Box>
  );
}

/** One labelled line: the middle value, then the 80% range. */
function RangeRow({ label, r, fmt, extra }: { label: string; r: Range; fmt: (n: number) => string; extra?: string }): React.ReactElement {
  return (
    <Box>
      <Box width={16} flexShrink={0}><Text color={C.dim}>{label}</Text></Box>
      <Text color={C.text} bold>{fmt(r.mid)}</Text>
      <Text color={C.textMuted}>{`   80% likely ${fmt(r.lo)} – ${fmt(r.hi)}`}{extra ?? ""}</Text>
    </Box>
  );
}

function ForecastTab({ r, now }: { r: ProjectReports; now: number }): React.ReactElement {
  const f = r.forecast;
  if (f.tasks === 0) {
    return <Text color={C.textMuted}>Everything planned is done ({money(r.spent)} spent). Add to the backlog for a new forecast.</Text>;
  }
  return (
    <Box flexDirection="column">
      <Text color={C.text}>{f.tasks} task{f.tasks === 1 ? "" : "s"} left</Text>
      <Box marginTop={1} flexDirection="column">
        {f.ms ? (
          <>
            <RangeRow label="Build time" r={f.ms} fmt={duration} />
            <Box>
              <Box width={16} flexShrink={0}><Text color={C.dim}>Done around</Text></Box>
              <Text color={C.text} bold>{clock(now + f.ms.mid)}</Text>
              <Text color={C.textMuted}>{`   if it builds from now (${clock(now + f.ms.lo)} – ${clock(now + f.ms.hi)})`}</Text>
            </Box>
          </>
        ) : (
          <Box>
            <Box width={16} flexShrink={0}><Text color={C.dim}>Build time</Text></Box>
            <Text color={C.textMuted}>not known yet: no task of these kinds has been timed</Text>
          </Box>
        )}
        <RangeRow label="Still to spend" r={f.cost} fmt={money} />
        <RangeRow label="Project total" r={f.total} fmt={money} extra={` of your ${money(r.budgetCap)} cap`} />
      </Box>
      {f.overCap >= 0.05 ? (
        <Box marginTop={1}>
          <Text color={f.overCap >= 0.5 ? C.bad : C.warn}>
            {`▲ ${pct(f.overCap)} chance of crossing the ${money(r.budgetCap)} cap: the build would stop there (raise it in the project menu)`}
          </Text>
        </Box>
      ) : null}
      <Box marginTop={1} flexDirection="column">
        <Text color={C.textMuted} wrap="wrap">
          {f.basis === "project"
            ? `Learned from ${f.samples} finished tasks of this project: how far their estimates were off, retries included.`
            : `Rough until ${MIN_SAMPLES} tasks of this project finish: the range is a generic one, not learned yet.`}
        </Text>
        {f.untimed > 0 && f.ms ? <Text color={C.textMuted}>{f.untimed} task{f.untimed === 1 ? " has" : "s have"} no timing yet and are left out of the time.</Text> : null}
      </Box>
    </Box>
  );
}

/** Columns of done (bars) under the scope line, one column per step (thinned to fit). */
function BurnupChart({ b, width, height }: { b: Burnup; width: number; height: number }): React.ReactElement {
  const axis = 4;
  const room = Math.max(4, width - axis - 1);
  const n = b.points.length;
  const step = Math.max(1, n / room);
  const picks: number[] = [];
  for (let x = 0; x < n; x += step) picks.push(Math.floor(x));
  if (picks.at(-1) !== n - 1) picks.push(n - 1); // always end on "now"
  const pts = picks.slice(-room).map((i) => b.points[i]!);
  const colW = Math.max(1, Math.min(3, Math.floor(room / pts.length)));
  const max = Math.max(1, ...pts.map((p) => p.scope));
  const h = (v: number) => Math.round((v / max) * height);
  const rows: React.ReactElement[] = [];
  for (let level = height; level >= 1; level--) {
    // Runs of equal cells share one <Text>, so a 100-step chart is a few spans per row.
    const cells = pts.map((p) => (h(p.done) >= level ? "d" : h(p.scope) === level ? "s" : " "));
    const spans: React.ReactElement[] = [];
    for (let i = 0; i < cells.length; ) {
      let j = i;
      while (j < cells.length && cells[j] === cells[i]) j++;
      const kind = cells[i];
      const text = (kind === "d" ? "█" : kind === "s" ? "─" : " ").repeat((j - i) * colW);
      spans.push(<Text key={i} color={kind === "d" ? C.good : C.warn}>{text}</Text>);
      i = j;
    }
    const label = level === height ? String(max) : level === 1 ? "0" : "";
    rows.push(
      <Text key={level} wrap="truncate-end">
        <Text color={C.dim}>{label.padStart(axis - 1)} │</Text>
        {spans}
      </Text>,
    );
  }
  return (
    <Box flexDirection="column">
      {rows}
      <Text color={C.dim}>{" ".repeat(axis - 1)} └{"─".repeat(pts.length * colW)}</Text>
      <Text color={C.dim}>{" ".repeat(axis + 1)}start{" ".repeat(Math.max(1, pts.length * colW - 8))}now</Text>
    </Box>
  );
}

function BurnupTab({ r, width, rows }: { r: ProjectReports; width: number; rows: number }): React.ReactElement {
  const b = r.burnup;
  const last = b.points.at(-1)!;
  if (b.points.length < 2) return <Text color={C.textMuted}>Nothing has run yet: the burn-up starts with the first task.</Text>;
  return (
    <Box flexDirection="column">
      <Text color={C.text}>
        <Text bold>{last.done}</Text> of <Text bold>{last.scope}</Text> tasks done
        <Text color={C.textMuted}>{b.added ? ` · scope grew by ${b.added} after work began` : " · scope unchanged since the start"}</Text>
      </Text>
      <Box marginTop={1}>
        <BurnupChart b={b} width={width} height={Math.max(4, Math.min(14, rows - 9))} />
      </Box>
      <Text>
        <Text color={C.good}>█</Text><Text color={C.textMuted}> done   </Text>
        <Text color={C.warn}>─</Text><Text color={C.textMuted}> scope (all tasks in the backlog)   X: each task run, retries included</Text>
      </Text>
    </Box>
  );
}

function Slices({ title, slices, label, total, max, width }: { title: string; slices: CostSlice[]; label: (s: CostSlice) => string; total: number; max: number; width: number }): React.ReactElement {
  const nameW = Math.min(32, Math.max(12, Math.floor(width * 0.34)));
  const barW = Math.max(6, Math.min(30, width - nameW - 22));
  const top = slices[0]?.cost || 1;
  const shown = slices.slice(0, max);
  const rest = slices.slice(max);
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color={C.text}>{title}</Text>
      {shown.map((s) => (
        <Text key={s.key} wrap="truncate-end">
          <Text color={C.text}>{label(s).slice(0, nameW - 1).padEnd(nameW)}</Text>
          <Text color={C.accent}>{"█".repeat(Math.max(s.cost > 0 ? 1 : 0, Math.round((s.cost / top) * barW))).padEnd(barW)}</Text>
          <Text color={C.text}>{money(s.cost).padStart(9)}</Text>
          <Text color={C.textMuted}>{pct(s.share).padStart(5)}</Text>
        </Text>
      ))}
      {rest.length ? (
        <Text color={C.textMuted}>{`${rest.length} more: ${money(rest.reduce((n, s) => n + s.cost, 0))} (${pct(total > 0 ? rest.reduce((n, s) => n + s.cost, 0) / total : 0)})`}</Text>
      ) : null}
    </Box>
  );
}

function CostTab({ r, width, rows }: { r: ProjectReports; width: number; rows: number }): React.ReactElement {
  const b = r.breakdown;
  if (b.total <= 0) return <Text color={C.textMuted}>Nothing spent yet.</Text>;
  const max = Math.max(2, Math.floor((rows - 6) / 3) - 2);
  return (
    <Box flexDirection="column">
      <Text color={C.text}>
        <Text bold>{money(b.total)}</Text> spent
        <Text color={C.textMuted}>{b.rework > 0 ? ` · ${money(b.rework)} (${pct(b.rework / b.total)}) of it on rework: fix rounds, escalations, reruns` : " · no rework"}</Text>
      </Text>
      <Box marginTop={1} flexDirection="column">
        <Slices title="By epic" slices={b.byEpic} label={(s) => s.key} total={b.total} max={max} width={width} />
        <Slices title="By role" slices={b.byRole} label={(s) => ROLE_META[s.key as Capability].label} total={b.total} max={max} width={width} />
        <Slices title="By model" slices={b.byModel} label={(s) => modelLabel(s.key)} total={b.total} max={max} width={width} />
      </Box>
    </Box>
  );
}

export function Reports({ reports, tab, width, rows, now = Date.now() }: { reports: ProjectReports; tab: ReportTab; width: number; rows: number; now?: number }): React.ReactElement {
  return (
    <Box flexDirection="column">
      <Tabs tab={tab} />
      {tab === 0 ? <ForecastTab r={reports} now={now} /> : tab === 1 ? <BurnupTab r={reports} width={width} rows={rows} /> : <CostTab r={reports} width={width} rows={rows} />}
    </Box>
  );
}
