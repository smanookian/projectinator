// The exported status report — what it says, independent of the file format.
//
// Shaped like a project status report: a header (title, who it's by and for, the period, a logo),
// the overall status in one colour and one sentence, then the sections the user picked. Every
// field the user can fill is optional; what they leave out is written from the build's own data
// (the same numbers as the Reports page), so an empty form still gives a complete report.
// The PDF, Word and PowerPoint writers only lay this out.

import { completedIds, type BuildState } from "../build-state.js";
import { NO_EPIC, type CostSlice } from "../breakdown.js";
import { MIN_SAMPLES, type Forecast } from "../forecast.js";
import type { Burnup } from "../burnup.js";
import type { CostBreakdown } from "../breakdown.js";
import type { Capability } from "../types.js";
import { computeCycleTime, computeQuality, reworkWhy } from "../quality.js";
import { money, pct, duration, longDate } from "./format.js";

export type Rag = "green" | "amber" | "red";
export type StatusChoice = "auto" | Rag;

export const SECTIONS = [
  { id: "summary", label: "Summary", hint: "overall status, key numbers, highlights" },
  { id: "progress", label: "Progress", hint: "burn-up chart, work per epic" },
  { id: "forecast", label: "Forecast", hint: "time and money left, budget risk" },
  { id: "cost", label: "Cost", hint: "spend by epic, role and model; rework" },
  { id: "quality", label: "Quality", hint: "failed tests and reviews, bugs, rework, cycle time" },
  { id: "risks", label: "Risks & issues", hint: "budget risk, failed tasks, decisions needed" },
  { id: "next", label: "Next steps", hint: "what gets built next" },
  { id: "team", label: "Team", hint: "which model plays each role" },
  { id: "tasks", label: "Task list", hint: "every task with its status and cost (appendix)" },
] as const;
export type SectionId = (typeof SECTIONS)[number]["id"];

export const FORMATS = [
  { id: "pdf", label: "PDF", ext: "pdf" },
  { id: "docx", label: "Word", ext: "docx" },
  { id: "pptx", label: "PowerPoint", ext: "pptx" },
] as const;
export type FormatId = (typeof FORMATS)[number]["id"];

/** What the user can add. All optional. */
export interface ReportFields {
  title?: string;
  /** Default: the idea's first sentence. */
  project?: string;
  preparedBy?: string;
  preparedFor?: string;
  /** Free text ("Sprint 3", "December 2026"); default: the dates the build ran. */
  period?: string;
  /** Path to a PNG, JPG or SVG. */
  logo?: string;
  status?: StatusChoice;
  summary?: string;
  /** Lists: items separated by ";" or new lines. */
  risks?: string;
  decisions?: string;
  nextSteps?: string;
}

/** Saved on the project, so the next export starts from the last one's choices. */
export interface ReportSettings {
  fields: ReportFields;
  formats: FormatId[];
  sections: SectionId[];
}

export const DEFAULT_REPORT_SETTINGS: ReportSettings = {
  fields: { status: "auto" },
  formats: ["pdf"],
  sections: SECTIONS.filter((s) => s.id !== "tasks").map((s) => s.id),
};

export type Tone = "accent" | "good" | "warn" | "bad" | "muted";

export type Chart =
  | { kind: "burnup"; title: string; done: number[]; scope: number[] }
  | { kind: "bars"; title: string; items: { label: string; value: number }[] };

export type Block =
  | { kind: "text"; text: string; muted?: boolean }
  | { kind: "bullets"; items: string[] }
  /** Label → value rows. */
  | { kind: "facts"; rows: [string, string][] }
  | { kind: "table"; head: string[]; rows: string[][]; right?: number[] }
  | { kind: "chart"; chart: Chart; caption?: string }
  | { kind: "status"; rag: Rag; label: string; text: string }
  | { kind: "heading"; text: string };

export interface Section {
  id: SectionId;
  title: string;
  blocks: Block[];
}

export interface ReportDoc {
  title: string;
  project: string;
  preparedBy?: string;
  preparedFor?: string;
  period?: string;
  date: string;
  status: { rag: Rag; label: string; text: string };
  sections: Section[];
}

export const RAG_LABEL: Record<Rag, string> = { green: "On track", amber: "At risk", red: "Off track" };
export const RAG_TONE: Record<Rag, Tone> = { green: "good", amber: "warn", red: "bad" };

export interface ReportInput {
  state: BuildState;
  forecast: Forecast;
  burnup: Burnup;
  breakdown: CostBreakdown;
  budgetCap: number;
  /** Role → model, in role order. */
  team: { capability: Capability; model: string }[];
  fields: ReportFields;
  sections: SectionId[];
  now: number;
  roleName: (c: Capability) => string;
  modelName: (id: string) => string;
}

/** A short project name from the idea: its first sentence (or clause), at most 60 characters. */
export function shortName(idea: string): string {
  const first = idea.trim().split(/(?<=[.!?])\s|[:;]\s/)[0]!.replace(/[.!?]$/, "");
  return first.length > 60 ? `${first.slice(0, 59).replace(/\s+\S*$/, "")}…` : first;
}

/** A list field: items split on ";" or new lines, blanks dropped. */
export function listItems(text: string | undefined): string[] {
  return (text ?? "").split(/[;\n]/).map((s) => s.trim()).filter(Boolean);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const span = (lo: number, hi: number, fmt: (n: number) => string) => (fmt(lo) === fmt(hi) ? fmt(lo) : `${fmt(lo)} – ${fmt(hi)}`);

/** Tasks whose last run failed (and that haven't passed since). */
function failedTasks(state: BuildState) {
  const done = completedIds(state);
  const last = new Map<string, boolean>();
  for (const o of state.outcomes) last.set(o.taskId, !o.error);
  return state.tasks.filter((t) => !done.has(t.id) && last.get(t.id) === false);
}

/** The dates the build ran, "Dec 1, 2026 – Dec 28, 2026". */
export function ranDates(state: BuildState): string | undefined {
  const starts = [...state.outcomes.map((o) => o.startedAt), ...(state.sprints ?? []).map((s) => s.startedAt)].filter((n): n is number => !!n);
  const ends = [...state.outcomes.map((o) => o.endedAt), ...(state.sprints ?? []).map((s) => s.endedAt)].filter((n): n is number => !!n);
  if (!starts.length) return undefined;
  const a = longDate(Math.min(...starts));
  const b = longDate(Math.max(...starts, ...ends));
  return a === b ? a : `${a} – ${b}`;
}

/** Overall status from the numbers: done → green; likely over the cap or stopped for budget →
 *  red; a real chance of crossing it, a stopped build or failing tasks → amber. */
export function autoStatus(input: Pick<ReportInput, "state" | "forecast">): Rag {
  const { state, forecast: f } = input;
  if (f.tasks === 0) return "green";
  const budgetHalt = state.status === "halted" && /budget|cap/i.test(state.haltReason ?? "");
  if (f.overCap >= 0.5 || budgetHalt) return "red";
  if (f.overCap >= 0.2 || state.status === "halted" || failedTasks(state).length) return "amber";
  return "green";
}

/** One sentence: where the project stands. */
function headline(input: ReportInput, done: number, scope: number): string {
  const { forecast: f, breakdown: b, budgetCap } = input;
  if (f.tasks === 0) return `All ${plural(scope, "task")} are done, for ${money(b.total)} against a ${money(budgetCap)} budget.`;
  const time = f.ms ? `, about ${duration(f.ms.mid)} of build time` : "";
  return (
    `${done} of ${plural(scope, "task")} done (${pct(scope ? done / scope : 0)}). ${money(b.total)} spent; ` +
    `about ${money(f.cost.mid)} more expected${time}, ${money(f.total.mid)} in total against a ${money(budgetCap)} budget.`
  );
}

/** Done / left / spent per epic, in backlog order. */
function epicRows(state: BuildState, b: CostBreakdown): string[][] {
  const done = completedIds(state);
  const order: string[] = [];
  const by = new Map<string, { done: number; left: number }>();
  for (const t of state.tasks) {
    const e = t.epic || NO_EPIC;
    if (!by.has(e)) { by.set(e, { done: 0, left: 0 }); order.push(e); }
    const r = by.get(e)!;
    if (done.has(t.id)) r.done++;
    else r.left++;
  }
  const spent = new Map(b.byEpic.map((s) => [s.key, s.cost]));
  return order.map((e) => [e, String(by.get(e)!.done), String(by.get(e)!.left), money(spent.get(e) ?? 0)]);
}

/** At most `max` points, always keeping the first and last. */
function thin<T>(xs: T[], max: number): T[] {
  if (xs.length <= max) return xs;
  const out: T[] = [];
  const step = (xs.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(xs[Math.round(i * step)]!);
  return out;
}

function sliceRows(slices: CostSlice[], name: (s: CostSlice) => string): string[][] {
  return slices.map((s) => [name(s), money(s.cost), pct(s.share), String(s.tasks), String(s.attempts)]);
}

export function buildReportDoc(input: ReportInput): ReportDoc {
  const { state, forecast: f, burnup, breakdown: b, budgetCap, fields } = input;
  const project = fields.project?.trim() || shortName(state.idea?.trim() || state.id);
  const doneIds = completedIds(state);
  const scope = state.tasks.length;
  const done = state.tasks.filter((t) => doneIds.has(t.id)).length;
  const rag = !fields.status || fields.status === "auto" ? autoStatus(input) : fields.status;
  const status = { rag, label: f.tasks === 0 && rag === "green" ? "Complete" : RAG_LABEL[rag], text: headline(input, done, scope) };
  const failed = failedTasks(state);
  const reworkShare = b.total > 0 ? b.rework / b.total : 0;

  const build: Record<SectionId, () => Section> = {
    summary: () => {
      const facts: [string, string][] = [
        ["Tasks done", `${done} of ${scope}`],
        ["Spent", `${money(b.total)} of a ${money(budgetCap)} budget`],
      ];
      if (f.tasks > 0) {
        facts.push(["Forecast total", `${money(f.total.mid)} (likely ${span(f.total.lo, f.total.hi, money)})`]);
        if (f.ms) facts.push(["Build time left", `${duration(f.ms.mid)} (likely ${span(f.ms.lo, f.ms.hi, duration)})`]);
      }
      if (b.rework > 0) facts.push(["Rework", `${money(b.rework)} (${pct(reworkShare)} of spend)`]);
      const highlights: string[] = [];
      if (burnup.added) highlights.push(`Scope grew by ${plural(burnup.added, "task")} after work began.`);
      const topEpic = b.byEpic[0];
      if (topEpic && b.byEpic.length > 1) highlights.push(`${topEpic.key} took the most money: ${money(topEpic.cost)} (${pct(topEpic.share)}).`);
      if (f.tasks > 0 && f.overCap >= 0.05) highlights.push(`${pct(f.overCap)} chance of crossing the ${money(budgetCap)} budget cap before the work is done.`);
      if (failed.length) highlights.push(`${plural(failed.length, "task")} failed on the last try and need another run.`);
      const blocks: Block[] = [{ kind: "status", ...status }];
      if (fields.summary?.trim()) blocks.push({ kind: "text", text: fields.summary.trim() });
      blocks.push({ kind: "facts", rows: facts });
      if (highlights.length) blocks.push({ kind: "heading", text: "Highlights" }, { kind: "bullets", items: highlights });
      return { id: "summary", title: "Summary", blocks };
    },

    progress: () => {
      const blocks: Block[] = [
        { kind: "text", text: `${done} of ${plural(scope, "task")} are done. ${burnup.added ? `Scope grew by ${burnup.added} after work began, so the target moved.` : "Scope hasn't changed since work began."}` },
      ];
      if (burnup.points.length >= 2) {
        const pts = thin(burnup.points, 60);
        blocks.push({
          kind: "chart",
          chart: { kind: "burnup", title: "Burn-up: tasks done against scope", done: pts.map((p) => p.done), scope: pts.map((p) => p.scope) },
          caption: "Each step is one task run, retries included. The gap between the lines is the work left.",
        });
      }
      blocks.push({ kind: "table", head: ["Epic", "Done", "Left", "Spent"], rows: epicRows(state, b), right: [1, 2, 3] });
      return { id: "progress", title: "Progress", blocks };
    },

    forecast: () => {
      if (f.tasks === 0) return { id: "forecast", title: "Forecast", blocks: [{ kind: "text", text: `Everything planned is done. The project cost ${money(b.total)}.` }] };
      const rows: [string, string][] = [["Tasks left", String(f.tasks)]];
      rows.push(["Build time", f.ms ? `${duration(f.ms.mid)} (likely ${span(f.ms.lo, f.ms.hi, duration)})` : "Not known yet: no task of these kinds has been timed"]);
      rows.push(["Still to spend", `${money(f.cost.mid)} (likely ${span(f.cost.lo, f.cost.hi, money)})`]);
      rows.push(["Project total", `${money(f.total.mid)} (likely ${span(f.total.lo, f.total.hi, money)})`]);
      rows.push(["Budget cap", money(budgetCap)]);
      rows.push(["Chance of crossing it", pct(f.overCap)]);
      const blocks: Block[] = [{ kind: "facts", rows }];
      blocks.push({
        kind: "text",
        muted: true,
        text:
          (f.basis === "project"
            ? `The ranges are learned from ${f.samples} finished tasks of this project: how far their estimates were off, retries included.`
            : `The ranges are rough: fewer than ${MIN_SAMPLES} tasks have finished, so they use a generic spread instead of this project's own.`) +
          " \"Likely\" means 8 in 10 simulated runs of the remaining work land in that range." +
          (f.untimed > 0 && f.ms ? ` ${plural(f.untimed, "task")} with no timing yet ${f.untimed === 1 ? "is" : "are"} left out of the time.` : ""),
      });
      return { id: "forecast", title: "Forecast", blocks };
    },

    cost: () => {
      if (b.total <= 0) return { id: "cost", title: "Cost", blocks: [{ kind: "text", text: "Nothing has been spent yet." }] };
      const blocks: Block[] = [
        { kind: "text", text: `${money(b.total)} spent. ${b.rework > 0 ? `${money(b.rework)} (${pct(reworkShare)}) of it went on rework: fix rounds after a failed test or review, escalations to a stronger model, and reruns.` : "No money went on rework."}` },
        { kind: "chart", chart: { kind: "bars", title: "Spend by epic", items: b.byEpic.slice(0, 8).map((s) => ({ label: s.key, value: s.cost })) } },
        { kind: "heading", text: "By role" },
        { kind: "table", head: ["Role", "Spent", "Share", "Tasks", "Runs"], rows: sliceRows(b.byRole, (s) => input.roleName(s.key as Capability)), right: [1, 2, 3, 4] },
        { kind: "heading", text: "By model" },
        { kind: "table", head: ["Model", "Spent", "Share", "Tasks", "Runs"], rows: sliceRows(b.byModel, (s) => input.modelName(s.key)), right: [1, 2, 3, 4] },
      ];
      return { id: "cost", title: "Cost", blocks };
    },

    quality: () => {
      const q = computeQuality(state);
      const c = computeCycleTime(state);
      if (!q.byModel.length) return { id: "quality", title: "Quality", blocks: [{ kind: "text", text: "Nothing has run yet." }] };
      const bugs = q.bugs.high + q.bugs.medium + q.bugs.low;
      const rows: [string, string][] = [
        ["Tests", `${plural(q.tests.runs, "run")}, ${q.tests.failed} failed`],
        ["Reviews", `${plural(q.reviews.runs, "run")}, ${q.reviews.failed} failed`],
        ["Bugs found", bugs ? `${bugs} (${q.bugs.high} high, ${q.bugs.medium} medium, ${q.bugs.low} low)` : "0"],
        ["Code right first time", q.firstPass.tasks ? `${q.firstPass.passed} of ${plural(q.firstPass.tasks, "task")} (${pct(q.firstPass.passed / q.firstPass.tasks)})` : "—"],
        ["Fix rounds", String(q.fixRounds)],
        ["Escalated", `${plural(q.escalations, "task")} moved to a stronger model`],
        ["Stopped at a limit", plural(q.errors, "run")],
        ["Rework", q.totalCost > 0 ? `${money(q.reworkCost)} (${pct(q.reworkCost / q.totalCost)} of spend)` : money(0)],
      ];
      if (c.tasks.length) rows.push(["Cycle time", `median ${duration(c.median!)}, 85% of tasks within ${duration(c.p85!)}`]);
      const blocks: Block[] = [{ kind: "facts", rows }];
      blocks.push(
        { kind: "heading", text: "By model" },
        {
          kind: "table",
          head: ["Model", "Runs", "Right first time", "Stopped", "Rework"],
          rows: q.byModel.map((m) => [input.modelName(m.modelId), String(m.runs), m.codeTasks ? `${m.firstPass} of ${m.codeTasks}` : "—", String(m.errors), money(m.reworkCost)]),
          right: [1, 2, 3, 4],
        },
      );
      if (q.tasks.length) {
        blocks.push(
          { kind: "heading", text: "Tasks that needed rework" },
          {
            kind: "table",
            head: ["ID", "Task", "Runs", "Failed checks", "Bugs", "Why", "Rework"],
            rows: q.tasks.slice(0, 12).map((t) => [t.taskId, t.title, String(t.runs), String(t.judgedFailed), String(t.bugs), reworkWhy(t), money(t.reworkCost)]),
            right: [2, 3, 4, 6],
          },
        );
        if (q.tasks.length > 12) blocks.push({ kind: "text", muted: true, text: `…and ${q.tasks.length - 12} more.` });
      }
      if (c.tasks.length) blocks.push({ kind: "text", muted: true, text: "Cycle time runs from a task's first start to its finish, fix rounds included." });
      return { id: "quality", title: "Quality", blocks };
    },

    risks: () => {
      const items: string[] = [];
      if (f.tasks > 0 && f.overCap >= 0.05) {
        items.push(`Budget: ${pct(f.overCap)} chance the project crosses its ${money(budgetCap)} cap (forecast ${money(f.total.mid)}, likely ${span(f.total.lo, f.total.hi, money)}). The build stops at the cap until it is raised.`);
      }
      if (state.status === "halted") items.push(`The build is stopped${state.haltReason ? `: ${state.haltReason}` : "."}`);
      for (const t of failed.slice(0, 8)) items.push(`${t.id} ${t.title} failed on its last try.`);
      if (failed.length > 8) items.push(`${failed.length - 8} more tasks failed on their last try.`);
      if (reworkShare >= 0.25) items.push(`Rework is ${pct(reworkShare)} of spend: tasks often needed a second attempt.`);
      if (f.tasks > 0 && f.basis === "rough") items.push(`The forecast is rough until ${MIN_SAMPLES} tasks have finished.`);
      items.push(...listItems(fields.risks));
      const blocks: Block[] = [items.length ? { kind: "bullets", items } : { kind: "text", text: "No open risks or issues." }];
      const decisions = listItems(fields.decisions);
      if (decisions.length) blocks.push({ kind: "heading", text: "Decisions needed" }, { kind: "bullets", items: decisions });
      return { id: "risks", title: "Risks & issues", blocks };
    },

    next: () => {
      const own = listItems(fields.nextSteps);
      const left = state.tasks.filter((t) => !doneIds.has(t.id));
      const blocks: Block[] = [];
      if (own.length) blocks.push({ kind: "bullets", items: own });
      if (left.length) {
        if (own.length) blocks.push({ kind: "heading", text: "Remaining work" });
        const shown = left.slice(0, 10).map((t) => `${t.id} ${t.title}`);
        if (left.length > 10) shown.push(`…and ${left.length - 10} more.`);
        blocks.push({ kind: "bullets", items: shown });
      } else if (!own.length) blocks.push({ kind: "text", text: "All planned work is done." });
      return { id: "next", title: "Next steps", blocks };
    },

    team: () => ({
      id: "team",
      title: "Team",
      blocks: [
        { kind: "text", text: "Each role in the build is an AI model:" },
        { kind: "table", head: ["Role", "Model"], rows: input.team.map((r) => [input.roleName(r.capability), input.modelName(r.model)]) },
      ],
    }),

    tasks: () => {
      const last = new Map<string, boolean>();
      const cost = new Map<string, number>();
      for (const o of state.outcomes) {
        last.set(o.taskId, !o.error);
        cost.set(o.taskId, (cost.get(o.taskId) ?? 0) + o.cost);
      }
      const rows = state.tasks.map((t) => [
        t.id,
        t.title,
        t.epic || NO_EPIC,
        input.roleName(t.capability),
        doneIds.has(t.id) ? "Done" : last.get(t.id) === false ? "Failed" : "To do",
        cost.has(t.id) ? money(cost.get(t.id)!) : "—",
      ]);
      return { id: "tasks", title: "Task list", blocks: [{ kind: "table", head: ["ID", "Task", "Epic", "Role", "Status", "Spent"], rows, right: [5] }] };
    },
  };

  return {
    title: fields.title?.trim() || "Project status report",
    project,
    preparedBy: fields.preparedBy?.trim() || undefined,
    preparedFor: fields.preparedFor?.trim() || undefined,
    period: fields.period?.trim() || ranDates(state),
    date: longDate(input.now),
    status,
    sections: SECTIONS.filter((s) => input.sections.includes(s.id)).map((s) => build[s.id]()),
  };
}
