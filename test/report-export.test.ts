// The exported status report: what it says (status, sections, the user's own text), that each
// format comes out as a real file of that kind, and the logo rules.

import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { autoStatus, buildReportDoc, listItems, shortName, SECTIONS, type ReportDoc, type ReportInput, type SectionId } from "../src/report/content.js";
import { computeBurnup } from "../src/burnup.js";
import { computeBreakdown } from "../src/breakdown.js";
import type { Forecast } from "../src/forecast.js";
import type { BuildState } from "../src/build-state.js";
import type { Capability, Task, TaskOutcome } from "../src/types.js";
import { loadLogo } from "../src/report/assets.js";
import { fitColumns } from "../src/report/layout.js";
import { renderPdf } from "../src/report/pdf.js";
import { renderDocx } from "../src/report/docx.js";
import { renderPptx } from "../src/report/pptx.js";
import { exportReport, reportSettings } from "../src/report/export.js";

const tmp = mkdtempSync(join(tmpdir(), "report-test-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const t = (id: string, epic: string, capability: Capability = "code"): Task => ({ id, title: `Build ${id}`, capability, difficulty: "low", epic, estTokens: { input: 1, output: 1 } });
const o = (taskId: string, cost: number, extra: Partial<TaskOutcome> = {}): TaskOutcome => ({ taskId, capability: "code", provider: "anthropic", modelId: "claude-opus-5", round: 0, finalText: "", files: [], cost, startedAt: Date.UTC(2026, 11, 1), endedAt: Date.UTC(2026, 11, 2), ...extra });

function state(extra: Partial<BuildState> = {}): BuildState {
  return {
    id: "p1",
    idea: "A recipe box. Save recipes and search them by ingredient.",
    tasks: [t("T-01", "Storage"), t("T-02", "Storage"), t("T-03", "Search"), t("T-04", "Search", "test")],
    outcomes: [o("T-01", 0.2), o("T-02", 0.3, { error: "tests failed" }), o("T-02", 0.25)],
    totalCost: 0.75,
    status: "running",
    ...extra,
  };
}

const range = (mid: number) => ({ mid, lo: mid * 0.8, hi: mid * 1.3 });
const forecast = (extra: Partial<Forecast> = {}): Forecast => ({ tasks: 2, cost: range(0.4), total: range(1.15), ms: range(600_000), untimed: 0, basis: "project", samples: 3, overCap: 0, ...extra });

function input(s: BuildState, f: Forecast, extra: Partial<ReportInput> = {}): ReportInput {
  return {
    state: s,
    forecast: f,
    burnup: computeBurnup(s),
    breakdown: computeBreakdown(s),
    budgetCap: 2,
    team: [{ capability: "plan", model: "gpt-5.6-terra" }, { capability: "code", model: "claude-opus-5" }],
    fields: {},
    sections: SECTIONS.map((x) => x.id),
    now: Date.UTC(2026, 11, 28, 12),
    roleName: (c) => ({ plan: "Project manager", code: "Developer" } as Record<string, string>)[c] ?? c,
    modelName: (id) => id,
    ...extra,
  };
}

const text = (doc: ReportDoc) => JSON.stringify(doc);

describe("report content", () => {
  it("rates the project from its numbers", () => {
    expect(autoStatus({ state: state(), forecast: forecast() })).toBe("green");
    expect(autoStatus({ state: state(), forecast: forecast({ overCap: 0.3 }) })).toBe("amber");
    expect(autoStatus({ state: state(), forecast: forecast({ overCap: 0.6 }) })).toBe("red");
    expect(autoStatus({ state: state({ status: "halted", haltReason: "budget cap reached" }), forecast: forecast() })).toBe("red");
    expect(autoStatus({ state: state({ status: "halted", haltReason: "stopped by you" }), forecast: forecast() })).toBe("amber");
    // A task whose last run failed puts it at risk.
    const failing = state({ outcomes: [o("T-01", 0.2), o("T-03", 0.1, { error: "boom" })] });
    expect(autoStatus({ state: failing, forecast: forecast() })).toBe("amber");
    // Nothing left to do is done, whatever happened on the way.
    expect(autoStatus({ state: state({ status: "halted" }), forecast: forecast({ tasks: 0, overCap: 0.9 }) })).toBe("green");
  });

  it("the user's status wins over the computed one", () => {
    const doc = buildReportDoc(input(state(), forecast({ overCap: 0.9 }), { fields: { status: "green" } }));
    expect(doc.status).toMatchObject({ rag: "green", label: "On track" });
    expect(buildReportDoc(input(state(), forecast({ tasks: 0 }))).status.label).toBe("Complete");
  });

  it("has only the picked sections, in report order", () => {
    const doc = buildReportDoc(input(state(), forecast(), { sections: ["team", "summary", "cost"] as SectionId[] }));
    expect(doc.sections.map((s) => s.id)).toEqual(["summary", "cost", "team"]);
  });

  it("puts the user's text in, and writes the rest from the build", () => {
    const doc = buildReportDoc(input(state(), forecast({ overCap: 0.4 }), {
      fields: { title: "Weekly update", preparedFor: "Acme", summary: "Storage is in.", risks: "API key expires; vendor slow", decisions: "Pick a host", nextSteps: "Demo on Friday" },
    }));
    expect(doc).toMatchObject({ title: "Weekly update", preparedFor: "Acme", project: "A recipe box" });
    const all = text(doc);
    expect(all).toContain("Storage is in.");
    for (const s of ["API key expires", "vendor slow", "Pick a host", "Demo on Friday"]) expect(all).toContain(s);
    // From the build: the budget risk, and the task still to do.
    expect(all).toContain("40% chance the project crosses its $2.00 cap");
    expect(all).toContain("T-03 Build T-03");
    // Defaults when the form is empty.
    const plain = buildReportDoc(input(state(), forecast()));
    expect(plain.title).toBe("Project status report");
    expect(plain.period).toBe("Dec 1, 2026 – Dec 2, 2026");
  });

  it("counts a task done when a retry passed, and reports what's left per epic", () => {
    const doc = buildReportDoc(input(state(), forecast()));
    const progress = doc.sections.find((s) => s.id === "progress")!;
    const table = progress.blocks.find((b) => b.kind === "table");
    expect(table).toMatchObject({ rows: [["Storage", "2", "0", "$0.75"], ["Search", "0", "2", "$0.00"]] });
    expect(text(doc)).toContain("2 of 4 tasks done (50%)");
  });

  it("splits list fields on ; and new lines", () => {
    expect(listItems(" a ; b\nc;; ")).toEqual(["a", "b", "c"]);
    expect(listItems(undefined)).toEqual([]);
  });

  it("names the project after the idea's first sentence", () => {
    expect(shortName("A recipe box. Save recipes.")).toBe("A recipe box");
    expect(shortName("A static site with three pages: about, contact")).toBe("A static site with three pages");
    expect(shortName("x".repeat(80)).length).toBeLessThanOrEqual(60);
  });
});

describe("table columns", () => {
  it("never squeezes short columns when the table is too wide", () => {
    const w = fitColumns([30, 400, 60, 50], 300);
    expect(w[0]).toBe(30);
    expect(w[2]).toBe(60);
    expect(w[3]).toBe(50);
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(300);
  });
});

describe("report files", () => {
  const doc = buildReportDoc(input(state(), forecast(), { fields: { title: "Weekly update" } }));
  // A 2×1 red PNG.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4z8DAwMDAAAAN+AH/iHEVrQAAAABJRU5ErkJggg==", "base64");
  const logo = { data: png, type: "png" as const, width: 2, height: 1 };

  it("PDF", async () => {
    const pdf = await renderPdf(doc, logo);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.toString("latin1")).toMatch(/\/Type \/Page\b/);
  });

  it("Word: the text, the chart and the logo are in the document", async () => {
    const zip = await JSZip.loadAsync(await renderDocx(doc, logo));
    const xml = await zip.file("word/document.xml")!.async("string");
    expect(xml).toContain("Weekly update");
    expect(xml).toContain("A recipe box");
    expect(Object.keys(zip.files).filter((f) => f.startsWith("word/media/")).length).toBeGreaterThanOrEqual(2); // logo + burn-up
  });

  it("PowerPoint: a title slide, then the sections with native charts", async () => {
    const zip = await JSZip.loadAsync(await renderPptx(doc, logo));
    const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    expect(slides.length).toBeGreaterThan(doc.sections.length);
    expect(await zip.file("ppt/slides/slide1.xml")!.async("string")).toContain("Weekly update");
    expect(Object.keys(zip.files).some((f) => f.startsWith("ppt/charts/"))).toBe(true);
  });
});

describe("logo", () => {
  it("reads PNG, JPG and SVG; refuses anything else with a message", () => {
    const png = join(tmp, "l.png");
    writeFileSync(png, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAIAAAB7QOjdAAAAEElEQVR4nGP4z8DAwMDAAAAN+AH/iHEVrQAAAABJRU5ErkJggg==", "base64"));
    expect(loadLogo(png)).toMatchObject({ type: "png", width: 2, height: 1 });
    // Smallest JPEG header: SOI, then a SOF0 with 3 × 5 px.
    const jpg = join(tmp, "l.jpg");
    writeFileSync(jpg, Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x05, 0x00, 0x03, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    expect(loadLogo(jpg)).toMatchObject({ type: "jpg", width: 3, height: 5 });
    const svg = join(tmp, "l.svg");
    writeFileSync(svg, `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="red"/></svg>`);
    expect(loadLogo(svg)).toMatchObject({ type: "png", width: 160, height: 80 });
    expect(() => loadLogo(join(tmp, "nope.png"))).toThrow("Logo not found");
    const txt = join(tmp, "l.txt");
    writeFileSync(txt, "hello");
    expect(() => loadLogo(txt)).toThrow("PNG, JPG or SVG");
  });
});

describe("export", () => {
  const dir = join(tmp, "project");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "build-state.json"), JSON.stringify(state()));

  it("writes each picked format into status-reports/ and remembers the choices", async () => {
    const paths = await exportReport(dir, { formats: ["pdf", "pptx"], sections: ["summary", "cost"], fields: { preparedBy: "Steve" } }, Date.UTC(2026, 11, 28, 12));
    expect(paths.map((p) => p.split("/").slice(-2).join("/"))).toEqual(["status-reports/project-status-report-2026-12-28.pdf", "status-reports/project-status-report-2026-12-28.pptx"]);
    for (const p of paths) expect(existsSync(p)).toBe(true);
    expect(reportSettings(dir)).toMatchObject({ formats: ["pdf", "pptx"], sections: ["summary", "cost"], fields: { preparedBy: "Steve" } });
    // The project's own data is untouched.
    expect(JSON.parse(readFileSync(join(dir, "build-state.json"), "utf8")).tasks).toHaveLength(4);
  });

  it("a bad logo stops the export but keeps what was typed", async () => {
    await expect(exportReport(dir, { formats: ["pdf"], sections: ["summary"], fields: { logo: "/no/such/logo.png", preparedFor: "Acme" } })).rejects.toThrow("Logo not found");
    expect(reportSettings(dir).fields.preparedFor).toBe("Acme");
  });

  it("needs a format and a section", async () => {
    await expect(exportReport(dir, { formats: [], sections: ["summary"], fields: {} })).rejects.toThrow("Pick at least one format");
    await expect(exportReport(dir, { formats: ["pdf"], sections: [], fields: {} })).rejects.toThrow("Pick at least one section");
  });
});
