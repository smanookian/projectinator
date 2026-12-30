// Reports — a project's forecast, burn-up, cost breakdown, quality, cycle time, critical path and
// cumulative flow, one tab each (←/→ or 1-7).
// Presentational: the numbers come from engine.projectReports, the tab from App.

import React from "react";
import { Box, Text } from "ink";
import { C, ROLE_META, BUILD_HINT } from "./components.js";
import { modelLabel, type ProjectReports } from "./engine.js";
import { MIN_SAMPLES, type Range } from "../forecast.js";
import type { Capability } from "../types.js";
import type { Burnup } from "../burnup.js";
import type { CostSlice } from "../breakdown.js";
import { reworkWhy, type CycleTime } from "../quality.js";
import { money, pct, duration } from "../report/format.js";
import { FLOW_BANDS, type Flow, type FlowBand, type FlowPoint } from "../cfd.js";

export const REPORT_TABS = ["Forecast", "Burn-up", "Cost", "Quality", "Cycle time", "Critical path", "Flow"] as const;
export type ReportTab = 0 | 1 | 2 | 3 | 4 | 5 | 6;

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
  if (b.points.length < 2) return <Text color={C.textMuted}>{`Nothing has run yet: the burn-up starts with the first task. ${BUILD_HINT}`}</Text>;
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
  if (b.total <= 0) return <Text color={C.textMuted}>{`Nothing spent yet. ${BUILD_HINT}`}</Text>;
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

/** A table row: fixed-width cells, the first left-aligned, the rest right-aligned. */
function Row({ cells, widths, head, color, tail }: { cells: string[]; widths: number[]; head?: boolean; color?: string; tail?: string }): React.ReactElement {
  return (
    <Text wrap="truncate-end" bold={head} color={head ? C.dim : (color ?? C.text)}>
      {cells.map((c, i) => (i === 0 ? c.slice(0, widths[0]! - 1).padEnd(widths[0]!) : c.padStart(widths[i]!))).join("")}
      {tail !== undefined ? <Text color={head ? C.dim : C.textMuted}>{`   ${tail}`}</Text> : null}
    </Text>
  );
}

function QualityTab({ r, width, rows }: { r: ProjectReports; width: number; rows: number }): React.ReactElement {
  const q = r.quality;
  if (q.totalCost <= 0 && !q.byModel.length) return <Text color={C.textMuted}>{`Nothing has run yet: quality shows once tasks are built, tested and reviewed. ${BUILD_HINT}`}</Text>;
  const bugs = q.bugs.high + q.bugs.medium + q.bugs.low;
  const judged = (label: string, j: { runs: number; failed: number }) => (
    <Text>
      <Text color={C.dim}>{label} </Text>
      <Text color={C.text} bold>{j.runs}</Text>
      <Text color={C.textMuted}>{j.runs === 1 ? " run · " : " runs · "}</Text>
      <Text color={j.failed ? C.warn : C.text} bold>{j.failed}</Text>
      <Text color={C.textMuted}> failed   </Text>
    </Text>
  );
  const nameW = Math.min(40, Math.max(16, width - 64));
  const modelRows = Math.max(1, Math.min(q.byModel.length, Math.floor((rows - 12) / 2)));
  const taskRows = Math.max(1, rows - 12 - modelRows);
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        {judged("Tests", q.tests)}
        {judged("Reviews", q.reviews)}
        <Text color={C.dim}>Bugs </Text>
        <Text color={C.text} bold>{bugs}</Text>
        <Text color={C.textMuted}>{bugs ? ` (${q.bugs.high} high, ${q.bugs.medium} medium, ${q.bugs.low} low)` : ""}</Text>
      </Text>
      <Text wrap="truncate-end" color={C.textMuted}>
        {"Code right first time "}
        <Text color={C.text} bold>{q.firstPass.tasks ? `${q.firstPass.passed} of ${q.firstPass.tasks} (${pct(q.firstPass.passed / q.firstPass.tasks)})` : "—"}</Text>
        {"   Rework "}
        <Text color={q.reworkCost > 0 ? C.warn : C.text} bold>{money(q.reworkCost)}</Text>
        {q.totalCost > 0 ? ` (${pct(q.reworkCost / q.totalCost)} of spend)` : ""}
      </Text>
      <Text wrap="truncate-end" color={C.textMuted}>
        {`${q.fixRounds} fix round${q.fixRounds === 1 ? "" : "s"} · ${q.escalations} escalated to a stronger model · ${q.errors} stopped at a limit`}
      </Text>
      <Box marginTop={1} flexDirection="column">
        <Text bold color={C.text}>By model</Text>
        <Row head widths={[nameW, 6, 17, 9, 9]} cells={["Model", "Runs", "Right 1st time", "Stopped", "Rework"]} />
        {q.byModel.slice(0, modelRows).map((m) => (
          <Row key={m.modelId} widths={[nameW, 6, 17, 9, 9]} cells={[modelLabel(m.modelId), String(m.runs), m.codeTasks ? `${m.firstPass}/${m.codeTasks}` : "—", String(m.errors), money(m.reworkCost)]} />
        ))}
      </Box>
      <Box marginTop={1} flexDirection="column">
        <Text bold color={C.text}>Needed rework</Text>
        {q.tasks.length ? (
          <>
            <Row head widths={[nameW, 6, 8, 6, 9]} cells={["Task", "Runs", "Failed", "Bugs", "Rework"]} tail="Why" />
            {q.tasks.slice(0, taskRows).map((t) => (
              <Row
                key={t.taskId}
                widths={[nameW, 6, 8, 6, 9]}
                color={t.errors ? C.warn : C.text}
                cells={[`${t.taskId} ${t.title}`, String(t.runs), String(t.judgedFailed), String(t.bugs), money(t.reworkCost)]}
                tail={reworkWhy(t)}
              />
            ))}
            {q.tasks.length > taskRows ? <Text color={C.textMuted}>{`${q.tasks.length - taskRows} more`}</Text> : null}
          </>
        ) : (
          <Text color={C.textMuted}>Every task passed on its first run.</Text>
        )}
      </Box>
    </Box>
  );
}

/** One dot per finished task (in finish order) by how long it took, under the 85% line. */
function CycleChart({ c, width, height }: { c: CycleTime; width: number; height: number }): React.ReactElement {
  const axis = 8;
  const colW = 2;
  const room = Math.max(4, Math.floor((width - axis - 1) / colW));
  const pts = c.tasks.slice(-room);
  const max = Math.max(1, ...pts.map((p) => p.ms));
  const lv = (ms: number) => Math.max(1, Math.round((ms / max) * height));
  const p85 = c.p85 !== undefined ? lv(c.p85) : -1;
  const rows: React.ReactElement[] = [];
  for (let level = height; level >= 1; level--) {
    const cells = pts.map((p) => (lv(p.ms) === level ? "d" : level === p85 ? "p" : " "));
    const spans: React.ReactElement[] = [];
    for (let i = 0; i < cells.length; ) {
      let j = i;
      while (j < cells.length && cells[j] === cells[i]) j++;
      const kind = cells[i];
      const text = (kind === "d" ? "● " : kind === "p" ? "┄┄" : "  ").repeat(j - i);
      spans.push(<Text key={i} color={kind === "d" ? C.accent : C.warn}>{text}</Text>);
      i = j;
    }
    const label = level === height ? duration(max) : level === p85 ? "85%" : level === 1 ? "0" : "";
    rows.push(
      <Text key={level} wrap="truncate-end">
        <Text color={level === p85 && level !== height ? C.warn : C.dim}>{label.padStart(axis - 2)} │</Text>
        {spans}
      </Text>,
    );
  }
  return (
    <Box flexDirection="column">
      {rows}
      <Text color={C.dim}>{" ".repeat(axis - 2)} └{"─".repeat(pts.length * colW)}</Text>
      <Text color={C.dim}>{" ".repeat(axis)}first{" ".repeat(Math.max(1, pts.length * colW - 13))}last done</Text>
    </Box>
  );
}

function CycleTab({ r, width, rows }: { r: ProjectReports; width: number; rows: number }): React.ReactElement {
  const c = r.cycleTime;
  if (!c.tasks.length) {
    return (
      <Text color={C.textMuted}>
        {c.untimed ? `No timed task yet: the ${c.untimed} finished task${c.untimed === 1 ? "" : "s"} ran before Projectinator timed tasks (0.31).` : `No task has finished yet. ${BUILD_HINT}`}
      </Text>
    );
  }
  const slow = [...c.tasks].sort((a, b) => b.ms - a.ms).slice(0, 3);
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text color={C.dim}>Median </Text>
        <Text color={C.text} bold>{duration(c.median!)}</Text>
        <Text color={C.dim}>   85% of tasks finished within </Text>
        <Text color={C.text} bold>{duration(c.p85!)}</Text>
        <Text color={C.textMuted}>{`   ${c.tasks.length} task${c.tasks.length === 1 ? "" : "s"} timed${c.untimed ? `, ${c.untimed} from before timing` : ""}`}</Text>
      </Text>
      <Box marginTop={1}>
        <CycleChart c={c} width={width} height={Math.max(4, Math.min(10, rows - 16))} />
      </Box>
      <Text color={C.textMuted}>From a task's first start to its finish, fix rounds included.</Text>
      <Box marginTop={1} flexDirection="column">
        <Text bold color={C.text}>By role (median)</Text>
        {c.byRole.map((b) => (
          <Text key={b.capability}>
            <Text color={C.text}>{ROLE_META[b.capability].label.padEnd(12)}</Text>
            <Text color={C.text} bold>{duration(b.median).padStart(9)}</Text>
            <Text color={C.textMuted}>{`   ${b.tasks} task${b.tasks === 1 ? "" : "s"}`}</Text>
          </Text>
        ))}
      </Box>
      <Box marginTop={1} flexDirection="column">
        <Text bold color={C.text}>Slowest</Text>
        {slow.map((s) => (
          <Text key={s.taskId} wrap="truncate-end">
            <Text color={C.text} bold>{duration(s.ms).padStart(9)}</Text>
            <Text color={C.text}>{`   ${s.taskId} ${s.title}`}</Text>
            <Text color={C.textMuted}>{s.runs > 1 ? `   ${s.runs} runs` : ""}</Text>
          </Text>
        ))}
      </Box>
    </Box>
  );
}

/** Which task holds up the finish: the longest dependency chain through the work left, and every
 *  remaining task by step with how long it can slip. */
export function CriticalTab({ r, rows }: { r: ProjectReports; rows: number }): React.ReactElement {
  const cp = r.critical;
  if (!cp.path.length) return <Text color={C.textMuted}>Everything planned is done: no task is holding up the finish.</Text>;
  const len = (ms: number) => (cp.timed ? duration(ms) : `${ms} step${ms === 1 ? "" : "s"}`);
  const title = (id: string) => r.tasks[id]?.title ?? "";
  // The task to watch: the chain's first task, the one everything on the chain waits for.
  const head = cp.path[0]!;
  const headNode = cp.nodes[head]!;
  const f = r.forecast;
  const listRows = Math.max(3, rows - 11);
  const lines: { id: string; level: number }[] = cp.levels.flatMap((ids, level) => ids.map((id) => ({ id, level })));
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        <Text color={C.dim}>Holds up the finish  </Text>
        <Text color={C.accent} bold>{`${head} ${title(head)}`}</Text>
        <Text color={C.textMuted}>{`   ${ROLE_META[r.tasks[head]?.capability ?? "code"].label}${headNode.blocks ? ` · ${headNode.blocks} task${headNode.blocks === 1 ? " waits" : "s wait"} on it` : ""}`}</Text>
      </Text>
      <Text wrap="truncate-end">
        <Text color={C.dim}>Critical path  </Text>
        <Text color={C.text} bold>{len(cp.length)}</Text>
        <Text color={C.text}>{`   ${cp.path.join(" → ")}`}</Text>
      </Text>
      <Text color={C.textMuted} wrap="wrap">
        {`The build can't finish sooner than this chain, however many tasks run at once: a task on it that runs long moves the finish.${f.ms && cp.timed ? ` With the tasks you run at once, the forecast says ${duration(f.ms.mid)}.` : ""}${cp.timed ? "" : " No task here has been timed yet, so every task counts as one step."}`}
      </Text>
      <Box marginTop={1} flexDirection="column">
        <Text bold color={C.text} wrap="truncate-end">Dependency graph <Text color={C.textMuted} bold={false}>  ★ on the critical path · +time = can slip that long</Text></Text>
        {lines.slice(0, listRows).map(({ id, level }, i) => {
          const n = cp.nodes[id]!;
          const first = i === 0 || lines[i - 1]!.level !== level;
          return (
            <Text key={id} wrap="truncate-end">
              <Text color={C.dim}>{(first ? (level === 0 ? "Can start" : `Step ${level + 1}`) : "").padEnd(11)}</Text>
              <Text color={n.critical ? C.accent : C.textMuted}>{n.critical ? "★ " : "  "}</Text>
              <Text color={n.critical ? C.text : C.textMuted} bold={n.critical}>{`${id} ${title(id)}`.slice(0, 44).padEnd(45)}</Text>
              <Text color={C.textMuted}>{len(n.ms).padStart(8)}</Text>
              <Text color={n.critical ? C.accent : C.good}>{(n.critical ? "" : `+${len(n.slack)}`).padStart(10)}</Text>
            </Text>
          );
        })}
        {lines.length > listRows ? <Text color={C.textMuted}>{`${lines.length - listRows} more`}</Text> : null}
        {cp.cyclic.length ? <Text color={C.warn}>{`Left out, their dependencies loop: ${cp.cyclic.join(", ")}`}</Text> : null}
      </Box>
    </Box>
  );
}

const BAND_LABEL: Record<FlowBand, string> = { done: "Done", inProgress: "In progress", ready: "Ready", backlog: "Backlog" };
const bandColor = (b: FlowBand) => (b === "done" ? C.good : b === "inProgress" ? C.info : b === "ready" ? C.warn : C.dim);

/** Stacked columns, one per moment: Done at the bottom, then In progress, Ready, Backlog. */
function FlowChart({ f, width, height }: { f: Flow; width: number; height: number }): React.ReactElement {
  const axis = 5;
  const cols = Math.max(4, Math.min(width - axis - 1, 120));
  // Resample to the chart's width (nearest point): a short build stretches, a long one thins.
  const n = cols;
  const pts = Array.from({ length: n }, (_, i) => f.points[Math.round((i * (f.points.length - 1)) / Math.max(1, n - 1))]!);
  const total = (p: FlowPoint) => p.done + p.inProgress + p.ready + p.backlog;
  const max = Math.max(1, ...pts.map(total));
  const rows: React.ReactElement[] = [];
  for (let level = height; level >= 1; level--) {
    const cell = (p: FlowPoint): FlowBand | " " => {
      let acc = 0;
      for (const b of FLOW_BANDS) {
        acc += p[b];
        if (Math.round((acc / max) * height) >= level) return b;
      }
      return " ";
    };
    const cells = pts.map(cell);
    const spans: React.ReactElement[] = [];
    for (let i = 0; i < cells.length; ) {
      let j = i;
      while (j < cells.length && cells[j] === cells[i]) j++;
      const b = cells[i]!;
      spans.push(<Text key={i} color={b === " " ? undefined : bandColor(b)}>{(b === " " ? " " : "█").repeat(j - i)}</Text>);
      i = j;
    }
    rows.push(
      <Text key={level} wrap="truncate-end">
        <Text color={C.dim}>{(level === height ? String(max) : level === 1 ? "0" : "").padStart(axis - 2)} │</Text>
        {spans}
      </Text>,
    );
  }
  return (
    <Box flexDirection="column">
      {rows}
      <Text color={C.dim}>{" ".repeat(axis - 2)} └{"─".repeat(pts.length)}</Text>
      <Text color={C.dim}>{" ".repeat(axis)}{f.axis === "time" ? "start" : "first run"}{" ".repeat(Math.max(1, pts.length - 13))}now</Text>
    </Box>
  );
}

export function FlowTab({ r, width, rows }: { r: ProjectReports; width: number; rows: number }): React.ReactElement {
  const f = r.flow;
  if (!f.insight) return <Text color={C.textMuted}>{`Nothing has run yet: the flow shows how tasks move through the columns once a build starts. ${BUILD_HINT}`}</Text>;
  const last = f.points.at(-1)!;
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        {[...FLOW_BANDS].reverse().map((b) => (
          <Text key={b}>
            <Text color={bandColor(b)}>█ </Text>
            <Text color={C.text}>{BAND_LABEL[b]} </Text>
            <Text color={C.textMuted}>{`${last[b]}${b === "done" ? "" : ` (avg ${Math.round(f.avg[b] * 10) / 10})`}   `}</Text>
          </Text>
        ))}
      </Text>
      <Box marginTop={1}>
        <FlowChart f={f} width={width} height={Math.max(5, Math.min(14, rows - 12))} />
      </Box>
      <Box marginTop={1}><Text color={C.text} wrap="wrap">{f.insight}</Text></Box>
      <Text color={C.textMuted} wrap="wrap">
        {`A band that widens is where work piles up. ${f.axis === "time" ? "Across the build's time." : "By run, in order (these runs weren't timed)."} Backlog waits on another task, Ready could start, In progress has started (or went back for a fix).`}
      </Text>
    </Box>
  );
}

export function Reports({ reports, tab, width, rows, now = Date.now() }: { reports: ProjectReports; tab: ReportTab; width: number; rows: number; now?: number }): React.ReactElement {
  const body =
    tab === 0 ? <ForecastTab r={reports} now={now} />
    : tab === 1 ? <BurnupTab r={reports} width={width} rows={rows} />
    : tab === 2 ? <CostTab r={reports} width={width} rows={rows} />
    : tab === 3 ? <QualityTab r={reports} width={width} rows={rows} />
    : tab === 4 ? <CycleTab r={reports} width={width} rows={rows} />
    : tab === 5 ? <CriticalTab r={reports} rows={rows} />
    : <FlowTab r={reports} width={width} rows={rows} />;
  return (
    <Box flexDirection="column">
      <Tabs tab={tab} />
      {body}
    </Box>
  );
}
