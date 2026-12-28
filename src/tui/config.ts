// Persistent app config — API keys + preferences — so the TUI is self-contained
// (no ~/.zshenv editing). Stored at ~/.projectinator/config.json with 0600 perms.
// Keys are applied to process.env on launch so Pi's auth picks them up.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { BuildMode, Capability, Provider, ReviewPolicy } from "../types.js";
import { DEFAULT_ID, type ThemeId } from "./theme.js";

export type WorkflowMode = "auto" | "approval";
/** When a newer model is out: ask (the M notice), switch the following roles by itself, or stay quiet. */
export type NewModelsMode = "ask" | "auto" | "never";

export interface AppConfig {
  keys: Partial<Record<Provider, string>>;
  budgetCapUSD?: number;
  concurrency?: number;
  /** Warn (not halt) once spend crosses this % of the cap. Default 80. */
  budgetAlertPct?: number;
  /** Per-task limits; 0 = unlimited. Defaults: 10 min, $3. */
  taskTimeoutMin?: number;
  taskCostCapUSD?: number;
  /** Run independent code tasks in parallel, each in its own git worktree, merged back per task.
   *  Off by default: conflicts cost a serial re-run. */
  parallelCode?: boolean;
  reviewPolicy?: ReviewPolicy;
  buildMode?: BuildMode;
  /** If set, always route to this provider (when it has a key), ignoring the others. */
  preferredProvider?: Provider;
  /** POST a JSON summary here when a build finishes or halts. Empty = off. */
  webhookUrl?: string;
  defaultMode?: WorkflowMode;
  /** Desktop notification + sound when a build finishes. Default on. */
  notify?: boolean;
  /** Default target stack for new web builds; "ask" prompts each time. */
  preferredStack?: "ask" | "vanilla" | "react" | "ai";
  /** Color theme (Settings → Appearance). Default catppuccin-mocha. */
  theme?: ThemeId;
  /** Role icon style: Nerd Font glyphs or portable ASCII. Default nerd. */
  icons?: "nerd" | "ascii";
  /** Check npm once a day for a new Projectinator (asked at the first start). */
  updateCheck?: boolean;
  /** The first-start question about update checks has been answered. */
  updateAsked?: boolean;
  /** Newer models you switched to: old id → new id, applied to every role that used the old one. */
  modelUpgrades?: Record<string, string>;
  /** Newer models you chose not to switch to (no notice for them again). */
  skippedModels?: string[];
  /** What happens when a newer model is out. Default "ask". */
  newModels?: NewModelsMode;
  /** Roles that stay on their exact model: never switched or offered a newer one. The others
   *  follow the newest version of their model. A model picked by hand pins its role. */
  pinnedRoles?: Capability[];
  /** The sidebar is hidden (`\` or Settings → Appearance). Default shown. */
  sidebarHidden?: boolean;
}

/** Providers that authenticate with an API key. "local" is configured under Settings → Local models. */
export type KeyedProvider = Exclude<Provider, "local">;

export const ENV_VAR: Record<KeyedProvider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  google: "GEMINI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

/** Where user data lives: config, projects, routing overrides. NEVER inside the installed
 *  package — `npm i -g` replaces that directory. Default `~/.projectinator`. */
export function dataHome(): string {
  return process.env.PROJECTINATOR_HOME?.trim() || join(homedir(), ".projectinator");
}

export function configPath(): string {
  const path = join(dataHome(), "config.json");
  // Config used to be pinned to $HOME, ignoring PROJECTINATOR_HOME. Anyone who had set that
  // var would otherwise lose their saved keys here, so bring the old file across once.
  const legacy = join(homedir(), ".projectinator", "config.json");
  if (path !== legacy && !existsSync(path) && existsSync(legacy)) {
    try {
      mkdirSync(dataHome(), { recursive: true });
      copyFileSync(legacy, path);
      chmodSync(path, 0o600);
    } catch { /* fall through: a fresh config is better than a crash */ }
  }
  return path;
}

export function loadConfig(): AppConfig {
  try {
    if (!existsSync(configPath())) return { keys: {} };
    const parsed = JSON.parse(readFileSync(configPath(), "utf-8")) as AppConfig;
    // Return the parsed config as-is. This used to project an explicit field list, which meant
    // every field somebody forgot to add here was written to disk and then silently dropped on
    // read: taskTimeoutMin, taskCostCapUSD, parallelCode, reviewPolicy and webhookUrl all
    // round-tripped to their defaults, so those settings appeared to do nothing.
    return { ...parsed, keys: parsed.keys ?? {} };
  } catch {
    return { keys: {} };
  }
}

export function getNotify(): boolean {
  return loadConfig().notify ?? true;
}
export function setNotify(v: boolean): void {
  const cfg = loadConfig();
  cfg.notify = v;
  saveConfig(cfg);
}

export function getWebhookUrl(): string {
  return loadConfig().webhookUrl ?? "";
}
export function setWebhookUrl(url: string): void {
  const cfg = loadConfig();
  const v = url.trim();
  if (v) cfg.webhookUrl = v;
  else delete cfg.webhookUrl;
  saveConfig(cfg);
}

export function getTheme(): ThemeId {
  return loadConfig().theme ?? DEFAULT_ID;
}
export function setTheme(v: ThemeId): void {
  const cfg = loadConfig();
  cfg.theme = v;
  saveConfig(cfg);
}

export function getSidebarHidden(): boolean {
  return loadConfig().sidebarHidden === true;
}
export function setSidebarHidden(hidden: boolean): void {
  const cfg = loadConfig();
  cfg.sidebarHidden = hidden;
  saveConfig(cfg);
}

export function getIconMode(): "nerd" | "ascii" {
  return loadConfig().icons ?? "nerd";
}
export function setIconMode(v: "nerd" | "ascii"): void {
  const cfg = loadConfig();
  cfg.icons = v;
  saveConfig(cfg);
}

export function getUpdateCheck(): { asked: boolean; on: boolean } {
  const cfg = loadConfig();
  return { asked: cfg.updateAsked === true, on: cfg.updateCheck === true };
}
export function setUpdateCheck(on: boolean): void {
  const cfg = loadConfig();
  cfg.updateAsked = true;
  cfg.updateCheck = on;
  saveConfig(cfg);
}

export function getModelUpgrades(): Record<string, string> {
  return loadConfig().modelUpgrades ?? {};
}
/** Switch every role on `from` to `to`. */
export function addModelUpgrade(from: string, to: string): void {
  const cfg = loadConfig();
  cfg.modelUpgrades = { ...cfg.modelUpgrades, [from]: to };
  saveConfig(cfg);
}
export function getSkippedModels(): string[] {
  return loadConfig().skippedModels ?? [];
}
export function skipModel(id: string): void {
  const cfg = loadConfig();
  cfg.skippedModels = [...new Set([...(cfg.skippedModels ?? []), id])];
  saveConfig(cfg);
}

export function getNewModelsMode(): NewModelsMode {
  return loadConfig().newModels ?? "ask";
}
export function setNewModelsMode(v: NewModelsMode): void {
  const cfg = loadConfig();
  cfg.newModels = v;
  saveConfig(cfg);
}
export function getPinnedRoles(): Capability[] {
  return loadConfig().pinnedRoles ?? [];
}
export function setRolePinned(capability: Capability, pinned: boolean): void {
  const cfg = loadConfig();
  const rest = (cfg.pinnedRoles ?? []).filter((c) => c !== capability);
  cfg.pinnedRoles = pinned ? [...rest, capability] : rest;
  saveConfig(cfg);
}

export function getPreferredStack(): "ask" | "vanilla" | "react" | "ai" {
  return loadConfig().preferredStack ?? "ask";
}
export function setPreferredStack(v: "ask" | "vanilla" | "react" | "ai"): void {
  const cfg = loadConfig();
  cfg.preferredStack = v;
  saveConfig(cfg);
}

export function setPreferredProvider(p: Provider | undefined): void {
  const cfg = loadConfig();
  cfg.preferredProvider = p;
  saveConfig(cfg);
}

export function getDefaultMode(): WorkflowMode {
  return loadConfig().defaultMode ?? "auto";
}
export function setDefaultMode(m: WorkflowMode): void {
  const cfg = loadConfig();
  cfg.defaultMode = m;
  saveConfig(cfg);
}

export function saveConfig(cfg: AppConfig): void {
  mkdirSync(dataHome(), { recursive: true });
  writeFileSync(configPath(), JSON.stringify(cfg, null, 2) + "\n");
  try {
    chmodSync(configPath(), 0o600); // keys are secrets — owner-only
  } catch {
    /* best effort */
  }
}

/** Put stored keys into process.env (without clobbering ones already set in the shell). */
export function applyKeysToEnv(cfg: AppConfig = loadConfig()): void {
  for (const p of Object.keys(cfg.keys) as KeyedProvider[]) {
    const v = cfg.keys[p];
    if (v && ENV_VAR[p] && !process.env[ENV_VAR[p]]?.trim()) process.env[ENV_VAR[p]] = v;
  }
}

/** Save a key both to disk and live env so availableProviders() updates immediately. */
export function setKey(provider: KeyedProvider, key: string): void {
  const cfg = loadConfig();
  cfg.keys[provider] = key;
  saveConfig(cfg);
  process.env[ENV_VAR[provider]] = key;
}

export interface Prefs {
  budgetCapUSD: number;
  concurrency: number;
  budgetAlertPct: number;
  taskTimeoutMin: number;
  taskCostCapUSD: number;
  parallelCode: boolean;
  reviewPolicy: ReviewPolicy;
  buildMode: BuildMode;
}

export function getPrefs(): Prefs {
  const cfg = loadConfig();
  return {
    budgetCapUSD: cfg.budgetCapUSD ?? 25,
    concurrency: cfg.concurrency ?? 3,
    budgetAlertPct: cfg.budgetAlertPct ?? 80,
    taskTimeoutMin: cfg.taskTimeoutMin ?? 10,
    taskCostCapUSD: cfg.taskCostCapUSD ?? 3,
    parallelCode: cfg.parallelCode ?? false,
    reviewPolicy: cfg.reviewPolicy ?? "high",
    buildMode: cfg.buildMode ?? "safe",
  };
}

export function setPrefs(prefs: Partial<Prefs>): void {
  const cfg = loadConfig();
  if (prefs.budgetCapUSD !== undefined) cfg.budgetCapUSD = prefs.budgetCapUSD;
  if (prefs.concurrency !== undefined) cfg.concurrency = prefs.concurrency;
  if (prefs.budgetAlertPct !== undefined) cfg.budgetAlertPct = prefs.budgetAlertPct;
  if (prefs.taskTimeoutMin !== undefined) cfg.taskTimeoutMin = prefs.taskTimeoutMin;
  if (prefs.taskCostCapUSD !== undefined) cfg.taskCostCapUSD = prefs.taskCostCapUSD;
  if (prefs.parallelCode !== undefined) cfg.parallelCode = prefs.parallelCode;
  if (prefs.reviewPolicy !== undefined) cfg.reviewPolicy = prefs.reviewPolicy;
  if (prefs.buildMode !== undefined) cfg.buildMode = prefs.buildMode;
  saveConfig(cfg);
}
