// Export a project's status report: PDF, Word and/or PowerPoint, into <project>/status-reports/.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadState, saveState } from "../build-state.js";
import { initRepo, isRepo } from "../git.js";
import { availableProviders, modelLabel, projectRegistry, projectReports, ROLE_TIERS } from "../tui/engine.js";
import { ROLE_META } from "../tui/components.js";
import { buildReportDoc, DEFAULT_REPORT_SETTINGS, FORMATS, type ReportSettings } from "./content.js";
import { loadLogo } from "./assets.js";
import { renderPdf } from "./pdf.js";
import { renderDocx } from "./docx.js";
import { renderPptx } from "./pptx.js";

export const REPORTS_DIR = "status-reports";

/** The project's last export choices, or the defaults. */
export function reportSettings(dir: string): ReportSettings {
  const saved = loadState(join(dir, "build-state.json"))?.report;
  return saved ? { ...DEFAULT_REPORT_SETTINGS, ...saved, fields: { ...DEFAULT_REPORT_SETTINGS.fields, ...saved.fields } } : DEFAULT_REPORT_SETTINGS;
}

export function saveReportSettings(dir: string, settings: ReportSettings): void {
  const path = join(dir, "build-state.json");
  const state = loadState(path);
  if (!state) return;
  state.report = settings;
  saveState(state, path);
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "status-report";
const isoDay = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Write the report in each chosen format; returns the file paths. Saves the choices on the
 *  project first, so a failed export (a bad logo path) keeps what the user typed. */
export async function exportReport(dir: string, settings: ReportSettings, now = Date.now()): Promise<string[]> {
  saveReportSettings(dir, settings);
  const state = loadState(join(dir, "build-state.json"));
  const reports = projectReports(dir);
  if (!state || !reports) throw new Error("No build data to report on yet.");
  if (!settings.formats.length) throw new Error("Pick at least one format.");
  if (!settings.sections.length) throw new Error("Pick at least one section.");
  const logo = settings.fields.logo?.trim() ? loadLogo(settings.fields.logo) : undefined;

  const registry = projectRegistry(state, availableProviders());
  const team = ROLE_TIERS.flatMap((rt) => {
    const e = registry.find((x) => x.capability === rt.capability && x.tier === rt.tier);
    return e ? [{ capability: rt.capability, model: e.byBackend.api.model }] : [];
  });
  const doc = buildReportDoc({
    state,
    forecast: reports.forecast,
    burnup: reports.burnup,
    breakdown: reports.breakdown,
    budgetCap: reports.budgetCap,
    team,
    fields: settings.fields,
    sections: settings.sections,
    now,
    roleName: (c) => ROLE_META[c].label,
    modelName: modelLabel,
  });

  const out = join(dir, REPORTS_DIR);
  mkdirSync(out, { recursive: true });
  if (isRepo(dir)) initRepo(dir); // an existing repo: refresh its exclude list, so reports stay out of it
  const base = `${slug(doc.title)}-${isoDay(now)}`;
  const render = { pdf: renderPdf, docx: renderDocx, pptx: renderPptx };
  const paths: string[] = [];
  for (const f of FORMATS.filter((f) => settings.formats.includes(f.id))) {
    const p = join(out, `${base}.${f.ext}`);
    writeFileSync(p, await render[f.id](doc, logo));
    paths.push(p);
  }
  return paths;
}
