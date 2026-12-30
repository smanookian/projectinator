// Projectinator TUI — the whole flow: setup -> idea -> plan -> build -> done.
// Dead simple: type what you want, confirm the cost, watch it build.

import { join } from "node:path";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Reports, REPORT_TABS, type ReportTab } from "./Reports.js";
import { ExportReport } from "./ExportReport.js";
import { Palette, type PaletteItem } from "./Palette.js";
import { MessageLog, type LogEntry } from "./MessageLog.js";
import { Box, Text, useApp, useInput, useStdout } from "ink";
import { Spinner, StatusMessage } from "@inkjs/ui";
import InkSpinner from "ink-spinner"; // a Text-based spinner, safe as an inline glyph inside <Text>
import type { Provider } from "../types.js";
import type { OrchestratorEvent } from "../orchestrator.js";
import { C, BudgetBar, Panel, Chip, SelRow, Menu as SelectInput, GroupedMenu, useTermRows, useTermCols, TextField as TextInput, ROLE_META, BUILD_HINT, type TaskView, type MenuGroup, type MenuItem } from "./components.js";
import { roleGlyph } from "./icons.js";
import { type BoardTask } from "./Kanban.js";
import { TaskBoard, DETAILS_ROWS } from "./TaskBoard.js";
import { EditBoard } from "./EditBoard.js";
import { Help } from "./Help.js";
import { Quit } from "./Quit.js";
import { Find } from "./Find.js";
import { ModelUpdates } from "./ModelUpdates.js";
import { UpdateAsk, UpdateDialog, findRelease, type Release } from "./Update.js";
import { currentVersion, isSkipped, requestRestart, takeDue } from "../update.js";
import { warmPiCatalog } from "../pi-catalog.js";
import { openRouterCacheAge, refreshOpenRouterModels } from "../openrouter.js";
import type { ModelUpgrade } from "../model-updates.js";
import { PlanBoard } from "./PlanBoard.js";
import { Team, Standup, ListView } from "./panels.js";
import { StandupView, standupLine } from "./StandupView.js";
import { LivePane } from "./LivePane.js";
import { inlineImagesSupported } from "./inline-image.js";
import { appendLive, EMPTY_FEED, type LiveEntry, type LiveFeed } from "../live-feed.js";
import { AppFrame } from "./Frame.js";
import { Sidebar, SIDEBAR_WIDTH, type NavGroup } from "./Sidebar.js";
import { Settings } from "./Settings.js";
import { BakeOff, type BakeOffPreset } from "./BakeOff.js";
import { Intake, type Answer } from "./Intake.js";
import { enrichBrief } from "../intake.js";
import type { IntakeQuestion } from "../intake.js";
import { StackPick } from "./StackPick.js";
import { stackInstruction, profileFor, PROFILES, type StackChoice } from "../stack.js";
import type { Epic, CouncilResult } from "../council.js";
import { allTemplates, saveUserTemplate, deleteUserTemplate, exportTemplate, importTemplate, type Template } from "./templates.js";
import { getPrefs, getDefaultMode, getNotify, getWebhookUrl, getPreferredStack, getUpdateCheck, setUpdateCheck, addModelUpgrade, skipModel, getSidebarHidden, setSidebarHidden as saveSidebarHidden, type WorkflowMode } from "./config.js";
import { notifyBuildDone, postWebhook } from "./notify.js";
import {
  availableProviders,
  chooseRegistry,
  planBuild,
  assessBuild,
  councilBuild,
  setProjectBudget,
  setAllowInstallScripts,
  startBuild,
  estimateTasks,
  costMatrix,
  listProjects,
  openInBrowser,
  mainFileOf,
  addAsset,
  importProject,
  shareBuild,
  renameProject,
  duplicateProject,
  deleteProject,
  restoreProject,
  purgeTrash,
  TRASH_DAYS,
  saveProjectTasks,
  exportProject,
  exportJira,
  exportTrello,
  projectHistory,
  undoLastTask,
  projectRetro,
  projectSprints,
  projectReports,
  projectStandup,
  quickStandup,
  setProjectWip,
  lastSeen,
  markSeen,
  getRetroNarrative,
  availableUpgrades,
  autoUpgrade,
  projectRegistry,
  teamChanges,
  adoptCurrentTeam,
  unconfirmedPrices,
  projectRoot,
  generateRetroNarrative,
  breakdownEpic,
  planExtraTasks,
  type BuildControl,

  modelLabel,
  PROVIDER_LABEL,
  type PlanResult,
  type ProjectInfo,
} from "./engine.js";
import { deploy, DEPLOY_META, type DeployTarget } from "./deploy.js";
import { startStaticServer, CHROMIUM_INSTALL_HINT, type StaticServer } from "../preview.js";
import type { Capability, Task, TaskOutcome } from "../types.js";
import { completedIds } from "../build-state.js";
import { parkedIds } from "../priority.js";
import { isStuck } from "../stuck.js";
import { commitDiff } from "../git.js";
import { ghStatus, githubInfo, publish, openPullRequest, prBody, exportIssues, repoSlug } from "../github.js";
import { loadState } from "../build-state.js";
import type { Verdict } from "../types.js";

/** Board label: PASS* = a TEST that passed without ever running the app (Chromium missing).
 *  Reviews never run anything, so they are plain PASS/FAIL. */
const verdictLabel = (v: Verdict, capability: Capability): "PASS" | "PASS*" | "FAIL" =>
  !v.passed ? "FAIL" : v.runtimeChecked || capability !== "test" ? "PASS" : "PASS*";

type Phase =
  | "setup" | "home" | "settings" | "projects" | "projectActions" | "addAsset" | "rename" | "filterEpic" | "kanban" | "templates" | "exportMenu" | "deployMenu" | "deploying" | "preview" | "bakeoff" | "history" | "diff" | "transcripts" | "transcript" | "retro" | "burndown" | "reports" | "standup" | "exportReport" | "palette" | "log" | "saveTemplate" | "importTemplate" | "myTemplates" | "tplActions" | "importProject" | "publish" | "find" | "models" | "update" | "updateAsk"
  | "idea" | "change" | "stack" | "assessing" | "intake" | "planMode" | "council" | "approveEpics" | "planning" | "plan" | "board" | "building" | "done" | "error" | "setCap";

/** Wizard steps, small prompts and Settings float as a dialog over the last page. */
const DIALOG_PHASES: Partial<Record<Phase, true>> = {
  settings: true, idea: true, change: true, stack: true, assessing: true, intake: true, planMode: true,
  council: true, approveEpics: true, planning: true, plan: true, setCap: true, rename: true,
  addAsset: true, importProject: true, saveTemplate: true, importTemplate: true,
  tplActions: true, exportMenu: true, deployMenu: true, deploying: true, filterEpic: true, publish: true, find: true,
  models: true, update: true, updateAsk: true, exportReport: true, palette: true, log: true,
};

const shortIdea = (s: string, max = 40) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** Pages the sidebar can take focus on and navigate away from — not mid-build, not while a
 *  board editor or other text field owns the keyboard. */
const NAV_PHASES: Partial<Record<Phase, true>> = {
  setup: true, home: true, projects: true, projectActions: true, kanban: true, burndown: true, reports: true, standup: true, retro: true,
  history: true, diff: true, transcripts: true, transcript: true, preview: true, templates: true, myTemplates: true,
};

/** Pages that belong to the open project — the main pane's title names it. */
const PROJECT_PAGES: Partial<Record<Phase, true>> = {
  projectActions: true, kanban: true, burndown: true, reports: true, standup: true, retro: true, history: true,
  diff: true, transcripts: true, transcript: true, preview: true,
};

/** Below this width the sidebar would squeeze the page, so it hides and pages use the full width. */
const SIDEBAR_MIN_COLS = 110;

export default function App(): React.ReactElement {
  const { exit } = useApp();
  const [phase, setPhase] = useState<Phase>("setup");
  const [providers, setProviders] = useState<Provider[]>(() => availableProviders());
  const [scope, setScope] = useState<"full" | "change">("full");
  const [mode, setMode] = useState<WorkflowMode>(() => getDefaultMode());
  const [idea, setIdea] = useState("");
  const [plan, setPlan] = useState<PlanResult | null>(null);
  const [error, setError] = useState<string>("");

  const [tasks, setTasks] = useState<TaskView[]>([]);
  const [spent, setSpent] = useState(0);
  // What each run of the current build cost, in order: the status bar's sparkline.
  const [runCosts, setRunCosts] = useState<number[]>([]);
  const [gate, setGate] = useState<{ resolve: (d: "continue" | "stop") => void } | null>(null);
  // Mid-build steering: the running build's control handle + which steering prompt is open.
  const [control, setControl] = useState<BuildControl | null>(null);
  const [steer, setSteer] = useState<null | { kind: "add"; text: string; busy?: boolean; error?: string } | { kind: "remove" }>(null);
  const [paused, setPaused] = useState(false);
  const [sprintIx, setSprintIx] = useState<number | null>(null); // burndown screen: which sprint (null = latest)
  const [reportTab, setReportTab] = useState<ReportTab>(0);
  // When you last looked at the open project, before this visit: the standup counts from there.
  const [seenSince, setSeenSince] = useState(0);
  // Tasks injected mid-build. Kept apart from `plan`: the build effect re-runs when `plan`
  // changes, which would restart the build. Merged in for the board and the add-prompt.
  const [extraTasks, setExtraTasks] = useState<Task[]>([]);
  const [buildResult, setBuildResult] = useState<{ halted: boolean; haltReason?: string; files: string[]; workspace: string; branch?: string } | null>(null);

  // Existing-project context (open/resume/make-changes).
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [selected, setSelected] = useState<ProjectInfo | null>(null);
  const [targetWorkspace, setTargetWorkspace] = useState<string | undefined>(undefined);
  const [seed, setSeed] = useState<TaskOutcome[] | undefined>(undefined);
  const [assetPath, setAssetPath] = useState("");
  const [assetMsg, setAssetMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [assetKey, setAssetKey] = useState(0); // bump to remount (clear) the add-asset input
  const [assetReturn, setAssetReturn] = useState<Phase>("projectActions");
  const [renameDraft, setRenameDraft] = useState("");
  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [epicFilter, setEpicFilter] = useState<string | null>(null);
  // Status messages: `flash` shows on the page that set it; every message also goes into the
  // log (L), and some show for a few seconds in the status bar (`toast`) wherever you are.
  const [flash, showFlash] = useState<string>("");
  const [log, setLog] = useState<LogEntry[]>([]);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const pushLog = (text: string, toastText?: string) => {
    setLog((l) => [...l.slice(-199), { at: Date.now(), text }]);
    if (toastText) {
      setToast(toastText);
      clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => setToast(""), 8000);
    }
  };
  const setFlash = (text: string) => {
    showFlash(text);
    if (text) pushLog(text);
  };
  // The last deleted project, until `u` brings it back (it stays in the trash for a week).
  const [trashed, setTrashed] = useState<{ path: string; dir: string; name: string } | null>(null);
  const undelete = () => {
    if (!trashed) return;
    const r = restoreProject(trashed.path, trashed.dir);
    setTrashed(null);
    if (!r.ok) return pushLog(r.error, r.error);
    pushLog(`Restored “${shortIdea(trashed.name)}”.`, `Restored “${shortIdea(trashed.name, 24)}”`);
    reselect(trashed.dir);
    setPhase("projectActions");
  };
  useEffect(() => { try { purgeTrash(); } catch { /* a locked trash folder never blocks the app */ } }, []);
  const [intakeQs, setIntakeQs] = useState<IntakeQuestion[]>([]);
  const [approvedEpics, setApprovedEpics] = useState<Epic[] | null>(null);
  const [council, setCouncil] = useState<{ loading: boolean; result: CouncilResult | null; error: string }>({ loading: false, result: null, error: "" });
  // Keep `idea` as the raw user input; derive the brief from these so re-entering
  // the stack/intake steps never double-appends (bug: back-nav re-appended text).
  const [stackChoice, setStackChoice] = useState<StackChoice | null>(null);
  const [intakeAnswers, setIntakeAnswers] = useState<Answer[] | null>(null);
  const [narr, setNarr] = useState<{ loading: boolean; text: string; error: string }>({ loading: false, text: "", error: "" });
  const [tplName, setTplName] = useState("");
  const [tplPath, setTplPath] = useState("");
  const [tplSel, setTplSel] = useState<Template | null>(null);
  const [projectCap, setProjectCap] = useState<number | null>(null); // per-build cap override
  const [capDraft, setCapDraft] = useState("");
  const [capReturn, setCapReturn] = useState<Phase>("plan");
  const [deployState, setDeployState] = useState<{
    target: DeployTarget;
    status: "running" | "done" | "error";
    url?: string;
    error?: string;
    log: string[];
  } | null>(null);
  const [preview, setPreview] = useState<{ server: StaticServer; error?: string } | { error: string } | null>(null);
  // Wall clock for the live board (elapsed per running task); ticks only while building.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (phase !== "building") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);
  const [transcript, setTranscript] = useState<{ ix: number; scroll: number } | null>(null);
  const [diffView, setDiffView] = useState<{ hash: string; msg: string; lines: string[]; scroll: number } | null>(null);

  const termRows = useTermRows();
  const termCols = useTermCols();

  // The page under a dialog (the last non-dialog phase) and the sidebar's focus.
  const [page, setPage] = useState<Phase>("setup");
  const [sidebarFocus, setSidebarFocus] = useState(false);
  const [sidebarHidden, setSidebarHidden] = useState(() => getSidebarHidden());
  const [navProjects, setNavProjects] = useState<ProjectInfo[]>(() => listProjects());
  useEffect(() => {
    if (DIALOG_PHASES[phase]) return;
    setPage(phase);
    setNavProjects(listProjects()); // a page change is when the list can have moved
  }, [phase]);
  const [helpOpen, setHelpOpen] = useState(false);
  const [quitOpen, setQuitOpen] = useState(false);
  const [settingsStart, setSettingsStart] = useState<"menu" | "theme">("menu");
  const [boardTyping, setBoardTyping] = useState(false); // a board prompt owns the keyboard
  const [reportTyping, setReportTyping] = useState(false); // a field of the export dialog does
  const [liveSel, setLiveSel] = useState<string | undefined>(undefined); // card picked on the live board
  // What each task's role is doing during this build. Text streams token by token, so the feed
  // lives in a ref and the screen redraws at most every 150 ms.
  const liveFeeds = useRef(new Map<string, LiveFeed>());
  const [, setLiveRev] = useState(0);
  const liveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onLive = (taskId: string, entry: LiveEntry) => {
    liveFeeds.current.set(taskId, appendLive(liveFeeds.current.get(taskId) ?? EMPTY_FEED, entry));
    liveTimer.current ??= setTimeout(() => { liveTimer.current = undefined; setLiveRev((r) => r + 1); }, 150);
  };
  useEffect(() => () => clearTimeout(liveTimer.current), []);
  // While building: the details pane shows the card's live work (v switches to its fields).
  const [liveView, setLiveView] = useState(true);

  // ---- "something newer is out": the app itself (npm) and the models the team runs ----
  const version = currentVersion(projectRoot());
  const [release, setRelease] = useState<Release | null>(null);
  const [upgrades, setUpgrades] = useState<ModelUpgrade[]>([]);
  const [bakePreset, setBakePreset] = useState<BakeOffPreset | undefined>(undefined); // M → b
  const refreshUpgrades = () => {
    // "Switch automatically": the following roles move on by themselves; say so once.
    const switched = autoUpgrade();
    if (switched.length) setFlash(switched.map((u) => `${u.roles.join(", ")} now on ${modelLabel(u.to.id)}`).join(" · ") + " (new models: switch automatically).");
    setUpgrades(availableUpgrades());
  };
  // Only in a real terminal: a test renderer (no TTY) never gets the question or the network.
  const isTTY = !!useStdout().stdout?.isTTY;
  useEffect(() => {
    void warmPiCatalog().then(refreshUpgrades);
    if (!isTTY) return;
    const u = getUpdateCheck();
    if (!u.asked) setPhase("updateAsk");
    else if (u.on) {
      if (takeDue()) void findRelease(version).then((rel) => { if (rel && !isSkipped(rel.version)) setRelease(rel); });
      // A week-old OpenRouter list misses models that came out since; fetch it again in the
      // background (Pi's built-in list fills the gap meanwhile).
      const age = openRouterCacheAge();
      if (age !== Infinity && age > 7 * 24 * 60 * 60 * 1000) {
        void refreshOpenRouterModels().then(refreshUpgrades);
      }
    }
  }, []);
  // A key added or a provider preferred changes the team, so re-check its models.
  useEffect(refreshUpgrades, [providers]);
  const isDialog = !!DIALOG_PHASES[phase];
  const pagePhase = isDialog ? page : phase;
  // The forecast replays the backlog a thousand times: compute once per project state, not per frame.
  const reports = useMemo(() => (pagePhase === "reports" && selected ? projectReports(selected.dir) : null), [pagePhase, selected]);
  const standup = useMemo(() => (pagePhase === "standup" && selected ? projectStandup(selected.dir, seenSince) : null), [pagePhase, selected, seenSince]);
  const overviewNews = useMemo(() => (selected ? standupLine(quickStandup(selected.state, seenSince), Date.now()) : null), [selected, seenSince]);
  // Opening a project: remember when you last looked (for the standup), then mark it seen now.
  const selectedDir = selected?.dir;
  useEffect(() => {
    if (!selectedDir) return;
    setSeenSince(lastSeen(selectedDir) ?? 0);
    try { markSeen(selectedDir, Date.now()); } catch { /* an unwritable data folder only loses "since you last looked" */ }
  }, [selectedDir]);
  const sidebarFits = termCols >= SIDEBAR_MIN_COLS;
  const showSidebar = sidebarFits && !sidebarHidden;
  const sidebarFocused = sidebarFocus && showSidebar && !!NAV_PHASES[phase];

  // Reload the projects list and re-point `selected` at the given dir (after a mutation).
  const reselect = (dir: string | null) => {
    const list = listProjects();
    setProjects(list);
    setSelected(dir ? list.find((p) => p.dir === dir) ?? null : null);
    return list;
  };

  const resetBuildContext = () => {
    setIdea("");
    setPlan(null);
    setTasks([]);
    setSpent(0);
    setBuildResult(null);
    setTargetWorkspace(undefined);
    setSeed(undefined);
    setSelected(null);
    setMode(getDefaultMode());
    setGate(null);
    setProjectCap(null);
    setApprovedEpics(null);
    setCouncil({ loading: false, result: null, error: "" });
    setStackChoice(null);
    setIntakeAnswers(null);
    setEpicFilter(null);
  };

  // The brief the planner sees: raw idea + stack instruction (+ intake answers).
  // Pure function of state, so it's idempotent no matter how the user navigates.
  const composeBrief = (withIntake: boolean): string => {
    const base = idea + (stackChoice ? stackInstruction(stackChoice) : "");
    return withIntake ? enrichBrief(base, intakeAnswers ?? []) : base;
  };

  // Esc goes back one screen. Phases with their own Esc handling (board editors,
  // settings) are left out so we don't double-fire.
  const goBack = () => {
    switch (phase) {
      case "idea": resetBuildContext(); return setPhase("home");
      case "stack": resetBuildContext(); return setPhase("home");
      case "assessing": resetBuildContext(); return setPhase("home");
      case "intake": return setPhase("idea");
      case "planMode": resetBuildContext(); return setPhase("home");
      case "approveEpics": return setPhase("planMode");
      case "setCap": return setPhase(capReturn);
      case "templates": return setPhase("home");
      case "saveTemplate": return setPhase("projectActions");
      case "importTemplate": setFlash(""); return setPhase("templates");
      case "importProject": return setPhase("home");
      case "publish": setFlash(""); return setPhase("projectActions");
      case "myTemplates": setFlash(""); return setPhase("templates");
      case "tplActions": return setPhase("myTemplates");
      case "change": return setPhase(selected ? "projectActions" : buildResult ? "done" : "home");
      case "rename": return setPhase("projectActions");
      case "addAsset": return setPhase(assetReturn);
      case "plan": return setPhase("idea");
      case "log": return setPhase(page);
      case "exportMenu": return setPhase("projectActions");
      case "deployMenu": return setPhase("projectActions");
      case "history": return setPhase("projectActions");
      case "diff": setDiffView(null); return setPhase("history");
      case "transcripts": return setPhase("projectActions");
      case "transcript": setTranscript(null); return setPhase("transcripts");
      case "retro": return setPhase("projectActions");
      case "burndown": return setPhase("projectActions");
      case "reports": return setPhase("projectActions");
      case "standup": return setPhase("projectActions");
      case "find": return setPhase(page);
      case "palette": return setPhase(page);
      case "models": return setPhase(page);
      case "update": return setPhase(page);
      case "updateAsk": return setPhase(page);
      case "preview": {
        if (preview && "server" in preview) void preview.server.close();
        setPreview(null);
        return setPhase("projectActions");
      }
      case "filterEpic": return setPhase("projectActions");
      case "projectActions": return setPhase("projects");
      case "projects": return setPhase("home");
      case "home": return setPhase("setup");
      case "done": resetBuildContext(); return setPhase("home");
      case "error": return setPhase("home");
    }
  };

  // global quit (not while typing an idea/change)
  // Any phase that hosts a text/number input must be here, or the App-level
  // useInput below quits on a "q" keystroke (both handlers see every key).
  const typing =
    phase === "idea" || phase === "change" || phase === "addAsset" || phase === "rename" || phase === "importProject" ||
    phase === "bakeoff" || phase === "intake" || phase === "setCap" || phase === "stack" ||
    phase === "saveTemplate" || phase === "importTemplate" || phase === "settings" ||
    phase === "find" || phase === "palette" || ((phase === "kanban" || phase === "board") && boardTyping) || (phase === "building" && steer !== null) ||
    (phase === "exportReport" && reportTyping);
  // Single-key jumps (N, /, P, H, t, S) work on pages — not mid-build, not in a dialog, not
  // while a text field has the keyboard.
  const jumps = !!NAV_PHASES[phase] && !typing;
  useInput((input, key) => {
    if (key.ctrl && input === "c") return exit();
    // q asks first, as in Musinator: y / Enter quits, n / Esc stays.
    if (quitOpen) {
      if (input === "y" || input === "Y" || key.return) exit();
      else if (input === "n" || key.escape) setQuitOpen(false);
      return;
    }
    if (helpOpen) {
      if (key.escape || input === "?" || key.return) setHelpOpen(false);
      else if (input === "q") { setHelpOpen(false); setQuitOpen(true); }
      return;
    }
    if (input === "?" && !typing && !isDialog) return setHelpOpen(true);
    // The command palette: Ctrl-K or ":" on any page.
    if (((key.ctrl && input === "k") || input === ":") && NAV_PHASES[phase] && !typing) {
      setSidebarFocus(false);
      return setPhase("palette");
    }
    if (key.tab && showSidebar && NAV_PHASES[phase] && !typing) return setSidebarFocus((f) => !f);
    // \ shows / hides the sidebar (remembered), like an editor's side panel.
    if (input === "\\" && sidebarFits && !typing && !isDialog) {
      const hidden = !sidebarHidden;
      saveSidebarHidden(hidden);
      setSidebarHidden(hidden);
      setSidebarFocus(false);
      return;
    }
    // Jumps work with the sidebar focused too; landing somewhere hands focus to the page.
    if (jumps) {
      const jump = (go: () => void) => { setSidebarFocus(false); go(); };
      if (input === "S" || input === "t") return jump(() => { setSettingsStart(input === "t" ? "theme" : "menu"); setPhase("settings"); });
      if (input === "N") return jump(() => navigate("new"));
      // On the board, / filters the cards instead.
      if (input === "/" && phase !== "kanban") return jump(() => setPhase("find"));
      if (input === "P") return jump(() => navigate("open"));
      if (input === "H") return jump(() => navigate("home"));
      if (input === "U") return jump(() => setPhase("update"));
      if (input === "M") return jump(() => setPhase("models"));
      if (input === "L") return jump(() => setPhase("log"));
      // u brings back the project you just deleted (on a board, u undoes the board's last change).
      if (input === "u" && trashed && phase !== "kanban") return jump(undelete);
    }
    if (sidebarFocused) {
      // The sidebar owns ↑↓/Enter; Esc hands focus back to the page.
      if (key.escape) setSidebarFocus(false);
      else if (input === "q") setQuitOpen(true);
      return;
    }
    if (input === "q" && !typing) return setQuitOpen(true);
    // Backspace is "back" too, like the other apps — except where it deletes typed text.
    if (key.escape || ((key.backspace || key.delete) && !typing)) {
      if (phase === "building" && steer) return setSteer(null);
      goBack();
    }
    if (phase === "reports") {
      const n = REPORT_TABS.length;
      if (key.leftArrow || input === "h") return setReportTab((t) => ((t + n - 1) % n) as ReportTab);
      if (key.rightArrow || input === "l") return setReportTab((t) => ((t + 1) % n) as ReportTab);
      if (/^[1-7]$/.test(input)) return setReportTab((Number(input) - 1) as ReportTab);
      if (input === "e" && reports) return setPhase("exportReport");
    }
    if (phase === "burndown" && selected && (key.leftArrow || key.rightArrow || input === "h" || input === "l")) {
      const n = projectSprints(selected.dir)?.sprints.length ?? 0;
      const dir = key.rightArrow || input === "l" ? 1 : -1;
      if (n > 1) setSprintIx((i) => Math.max(0, Math.min(n - 1, (i ?? n - 1) + dir)));
      return;
    }
    // Steering keys while a build runs (not while a steering prompt or the gate has the keyboard).
    if (phase === "building" && control && !steer && !gate) {
      if (input === "p") { paused ? control.resume() : control.pause(); return; }
      if (input === "a") return setSteer({ kind: "add", text: "" });
      if (input === "r") return setSteer({ kind: "remove" });
      if (input === "x") { control.stop(); return; }
      if (input === "v") return setLiveView((v) => !v);
      if (input === "o") {
        const shot = liveFeeds.current.get(liveSel ?? tasks.find((t) => t.status === "running")?.id ?? "")?.shot;
        if (shot) openInBrowser(shot);
        return;
      }
    }
    // Pagers share one key handler; the page size matches the viewer's (frame chrome + 1 slack).
    const pager = phase === "transcript" && transcript ? transcript : phase === "diff" && diffView ? diffView : null;
    if (pager) {
      if (phase === "transcript" && selected && /^[1-9]$/.test(input)) {
        const shot = selected.state.outcomes[transcript!.ix]?.screenshots?.[Number(input) - 1];
        if (shot) openInBrowser(join(selected.dir, shot));
        return;
      }
      // ←/→ walk the run list beside the text, so reading three transcripts is not three
      // round-trips through the picker. Scroll resets: the new text is a different document.
      if (phase === "transcript" && selected && (key.leftArrow || key.rightArrow)) {
        const last = selected.state.outcomes.length - 1;
        const ix = Math.min(last, Math.max(0, transcript!.ix + (key.rightArrow ? 1 : -1)));
        if (ix !== transcript!.ix) setTranscript({ ix, scroll: 0 });
        return;
      }
      const page = Math.max(4, termRows - 18);
      const up = key.upArrow || input === "k", down = key.downArrow || input === "j";
      const pgUp = key.pageUp || (key.ctrl && input === "u"), pgDown = key.pageDown || (key.ctrl && input === "d");
      const step = up ? -1 : down ? 1 : pgUp ? -page : pgDown ? page : 0;
      if (!step) return;
      const scroll = Math.max(0, pager.scroll + step);
      if (phase === "transcript") setTranscript({ ...transcript!, scroll });
      else setDiffView({ ...diffView!, scroll });
    }
  });

  // ---- stack effect: apply the default stack (skip the picker) when one is set ----
  useEffect(() => {
    if (phase !== "stack") return;
    const pref = getPreferredStack();
    if (pref !== "ask") {
      setStackChoice({ platform: "web", framework: pref });
      setPhase("assessing");
    }
  }, [phase]);

  // ---- intake effect: for a fresh build, ask the PM if it needs clarification ----
  useEffect(() => {
    if (phase !== "assessing") return;
    let alive = true;
    // Only interview for fresh full builds; targeted changes go straight to planning.
    if (scope !== "full" || targetWorkspace) {
      setPhase("planning");
      return;
    }
    assessBuild(composeBrief(false), providers) // intake not answered yet
      .then((qs) => {
        if (!alive) return;
        if (qs.length) {
          setIntakeQs(qs);
          setPhase("intake");
        } else {
          setPhase("planMode");
        }
      })
      .catch(() => { if (alive) setPhase("planMode"); }); // never block on intake
    return () => { alive = false; };
  }, [phase, idea, providers, scope, targetWorkspace]);

  // ---- council effect: run the deep plan when entering "council" ----
  useEffect(() => {
    if (phase !== "council") return;
    let alive = true;
    setCouncil({ loading: true, result: null, error: "" });
    councilBuild(composeBrief(true), providers)
      .then((result) => {
        if (!alive) return;
        if (result.epics.length) {
          setCouncil({ loading: false, result, error: "" });
          setPhase("approveEpics");
        } else {
          setApprovedEpics(null); // council came back empty — fall back to normal planning
          setPhase("planning");
        }
      })
      .catch(() => { if (alive) { setApprovedEpics(null); setPhase("planning"); } });
    return () => { alive = false; };
  }, [phase, idea, providers]);

  // ---- planning effect ----
  useEffect(() => {
    if (phase !== "planning") return;
    let alive = true;
    planBuild(composeBrief(true), providers, scope, targetWorkspace, approvedEpics ?? undefined)
      .then((p) => {
        if (!alive) return;
        setPlan(p);
        setTasks(p.tasks.map((t) => ({ id: t.id, capability: t.capability, status: "pending", title: t.title })));
        setPhase("plan");
      })
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase("error");
      });
    return () => {
      alive = false;
    };
  }, [phase, idea, providers, scope, targetWorkspace]);

  // ---- building effect ----
  useEffect(() => {
    if (phase !== "building" || !plan) return;
    const onEvent = (e: OrchestratorEvent) => {
      if (e.type === "task_start") {
        setTasks((ts) => ts.map((t) => (t.id === e.task.id ? { ...t, status: "running", model: e.modelId, startedAt: Date.now() } : t)));
      } else if (e.type === "task_done") {
        setSpent(e.runningTotal);
        setRunCosts((r) => [...r, e.outcome.cost]);
        setTasks((ts) =>
          ts.map((t) =>
            t.id === e.outcome.taskId
              ? {
                  ...t,
                  status: "done",
                  cost: (t.cost ?? 0) + e.outcome.cost,
                  verdict: e.outcome.verdict ? verdictLabel(e.outcome.verdict, e.outcome.capability) : t.verdict,
                }
              : t,
          ),
        );
      } else if (e.type === "task_failed") {
        setSpent(e.runningTotal);
        setRunCosts((r) => [...r, e.outcome.cost]);
        setTasks((ts) => ts.map((t) => (t.id === e.outcome.taskId ? { ...t, status: "failed", cost: (t.cost ?? 0) + e.outcome.cost } : t)));
      } else if (e.type === "task_skipped") {
        setTasks((ts) => ts.map((t) => (t.id === e.taskId ? { ...t, status: "skipped" } : t)));
      } else if (e.type === "paused") setPaused(true);
      else if (e.type === "resumed") setPaused(false);
      else if (e.type === "task_added") {
        setTasks((ts) => [...ts, { id: e.task.id, title: e.task.title, capability: e.task.capability, status: "pending" }]);
        setExtraTasks((x) => [...x, e.task]);
      } else if (e.type === "task_removed") {
        setTasks((ts) => ts.filter((t) => t.id !== e.taskId));
      } else if (e.type === "merge_conflict") {
        setTasks((ts) => ts.map((t) => (t.id === e.taskId ? { ...t, status: "running", startedAt: Date.now() } : t)));
      } else if (e.type === "test_failed") {
        setTasks((ts) => ts.map((t) => (t.id === e.taskId ? { ...t, status: "failed", verdict: "FAIL" } : t)));
      } else if (e.type === "retry_dev") {
        setTasks((ts) => ts.map((t) => (t.id === e.taskId ? { ...t, status: "running" } : t)));
      } else if (e.type === "escalate") {
        setTasks((ts) => ts.map((t) => (t.id === e.taskId ? { ...t, status: "running", startedAt: Date.now() } : t)));
      }
    };

    const prefs = getPrefs();
    // In approval mode, pause once before development starts (design → dev gate).
    const onGate =
      mode === "approval"
        ? () => new Promise<"continue" | "stop">((resolve) => setGate({ resolve }))
        : undefined;
    liveFeeds.current = new Map();
    setLiveSel(undefined);
    setRunCosts([]);
    const handle = startBuild(idea, plan, {
      onLive,
      concurrency: prefs.concurrency,
      budgetCapUSD: projectCap ?? prefs.budgetCapUSD,
      taskLimits: { timeoutMs: prefs.taskTimeoutMin * 60_000, costCapUSD: prefs.taskCostCapUSD },
      onEvent,
      workspace: targetWorkspace,
      seedOutcomes: seed,
      mode,
      onGate,
      changeIdea: scope === "change" ? idea : undefined,
      stack: profileFor(stackChoice).id,
      parallelCode: prefs.parallelCode,
    });
    setControl(handle.control);
    setPaused(false);
    setSteer(null);
    setExtraTasks([]);
    let alive = true;
    handle.promise
      .then((r) => {
        if (!alive) return;
        setControl(null);
        setSpent(r.totalCost);
        setBuildResult({ halted: r.halted, haltReason: r.haltReason, files: r.files, workspace: handle.workspace, branch: handle.branch });
        setPhase("done");
        if (getNotify()) {
          notifyBuildDone(
            "Projectinator",
            `Build ${r.halted ? "halted" : "complete"} · $${r.totalCost.toFixed(2)}${r.files.length ? ` · ${r.files.length} file${r.files.length === 1 ? "" : "s"}` : ""}`,
          );
        }
        const hook = getWebhookUrl();
        if (hook) void postWebhook(hook, { event: "build.finished", status: r.halted ? "halted" : "complete", haltReason: r.haltReason, idea, totalCost: r.totalCost, files: r.files, workspace: handle.workspace, at: new Date().toISOString() });
      })
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
        setPhase("error");
      });
    return () => {
      alive = false;
    };
  }, [phase, plan, idea]);

  // Home menu actions — also reached from the sidebar's top group.
  const homeAction = (i: MenuItem) => {
    if (i.value === "new") {
      resetBuildContext();
      setScope("full");
      setPhase("idea");
    } else if (i.value === "templates") {
      setPhase("templates");
    } else if (i.value === "import") {
      setAssetPath(""); setAssetMsg(null); setAssetKey((k) => k + 1);
      setPhase("importProject");
    } else if (i.value === "open") {
      setProjects(listProjects());
      setPhase("projects");
    } else if (i.value === "bakeoff") {
      setPhase("bakeoff");
    } else if (i.value === "settings") {
      setPhase("settings");
    } else exit();
  };

  // Project actions — the project menu and the sidebar's project pages both land here.
  const projectAction = (i: MenuItem) => {
    if (!selected) return;
    if (i.value !== "export") setFlash("");
    if (i.value === "kanban") { setFlash(""); setPhase("kanban"); }
    else if (i.value === "export") { setFlash(""); setPhase("exportMenu"); }
    else if (i.value === "deploy") { setFlash(""); setPhase("deployMenu"); }
    else if (i.value === "share") {
      const r = shareBuild(selected.dir);
      setFlash(r.ok ? `Archived → ${r.path}` : r.error);
    }
    else if (i.value === "publish") { setFlash(""); setPhase("publish"); }
    else if (i.value === "gh-push") {
      const r = publish(selected.dir, selected.idea, "private");
      setFlash(r.ok ? `Pushed → ${r.url}` : r.error);
    }
    else if (i.value === "gh-pr") {
      const r = openPullRequest(selected.dir, `Projectinator: ${selected.idea.slice(0, 60)}`, prBody(selected.state, selected.state.tasks.map((t) => t.id)));
      setFlash(r.ok ? `Pull request → ${r.url}` : r.error);
    }
    else if (i.value === "view") setViewMode((v) => (v === "board" ? "list" : "board"));
    else if (i.value === "filter") setPhase("filterEpic");
    else if (i.value === "open") openInBrowser(mainFileOf(selected.dir));
    else if (i.value === "history") { setFlash(""); setPhase("history"); }
    else if (i.value === "transcripts") { setFlash(""); setPhase("transcripts"); }
    else if (i.value === "retro") { setFlash(""); setNarr({ loading: false, text: getRetroNarrative(selected.dir) ?? "", error: "" }); setPhase("retro"); }
    else if (i.value === "burndown") { setFlash(""); setPhase("burndown"); }
    else if (i.value === "reports") { setFlash(""); setPhase("reports"); }
    else if (i.value === "critical") { setFlash(""); setReportTab(5); setPhase("reports"); }
    else if (i.value === "standup") { setFlash(""); setPhase("standup"); }
    else if (i.value === "exportReport") { setFlash(""); setPhase("exportReport"); }
    else if (i.value === "scripts") {
      setAllowInstallScripts(selected.dir, !selected.state.allowInstallScripts);
      reselect(selected.dir);
      setFlash(`Install scripts ${selected.state.allowInstallScripts ? "blocked" : "allowed"} for this project (npm ci ${selected.state.allowInstallScripts ? "--ignore-scripts" : "with scripts"}). Applies to the next build/test.`);
    }
    else if (i.value === "cap") { setCapReturn("projectActions"); setCapDraft(selected.state.budgetCapUSD != null ? String(selected.state.budgetCapUSD) : ""); setPhase("setCap"); }
    else if (i.value === "saveTpl") { setFlash(""); setTplName(selected.idea.slice(0, 40)); setPhase("saveTemplate"); }
    else if (i.value === "team") {
      adoptCurrentTeam(selected.dir);
      reselect(selected.dir);
      setFlash("This project now builds with today's team.");
    }
    else if (i.value === "preview") {
      const dir = selected.dir;
      setPreview(null);
      setPhase("preview");
      startStaticServer(dir, { liveReload: true })
        .then((server) => {
          setPreview({ server });
          const main = mainFileOf(dir).split("/").pop() || "index.html";
          openInBrowser(`${server.url}/${main}`);
        })
        .catch((e) => setPreview({ error: e instanceof Error ? e.message : String(e) }));
    }
    else if (i.value === "back") setPhase("projects");
    else if (i.value === "rename") {
      setRenameDraft(selected.idea);
      setPhase("rename");
    } else if (i.value === "duplicate") {
      const newDir = duplicateProject(selected.dir);
      reselect(newDir);
      setPhase("projectActions");
    } else if (i.value === "delete") {
      // No "are you sure": the folder goes to the trash, and u brings it back.
      const path = deleteProject(selected.dir);
      setTrashed({ path, dir: selected.dir, name: selected.idea });
      pushLog(`Deleted “${shortIdea(selected.idea)}”. It stays in the trash for ${TRASH_DAYS} days: ${path}`, `Deleted “${shortIdea(selected.idea, 24)}” · u to undo`);
      const list = reselect(null);
      setPhase(list.length ? "projects" : "home");
    } else if (i.value === "asset") {
      setTargetWorkspace(selected.dir);
      setAssetPath("");
      setAssetMsg(null);
      setAssetReturn("projectActions");
      setPhase("addAsset");
    } else if (i.value === "change") {
      setTargetWorkspace(selected.dir);
      setSeed(undefined);
      setIdea("");
      setScope("change");
      setPhase("change");
    } else if (i.value === "resume") {
      const { lock } = chooseRegistry(providers);
      const registry = projectRegistry(selected.state, providers);
      const done = completedIds(selected.state);
      setPlan({
        tasks: selected.state.tasks,
        provider: lock ?? providers[0]!,
        modelId: "",
        estCost: estimateTasks(selected.state.tasks, registry).total,
        registry,
        lock,
      });
      setTasks(
        selected.state.tasks.map((t) => ({
          id: t.id, capability: t.capability, title: t.title,
          status: done.has(t.id) ? "done" : "pending",
        })),
      );
      setSpent(selected.state.totalCost);
      setTargetWorkspace(selected.dir);
      setSeed(selected.state.outcomes);
      setIdea(selected.idea);
      setPhase("building");
    }
  };

  // Sidebar navigation: app pages reuse the home menu's actions, project pages the project
  // menu's, so every route has one implementation.
  const navigate = (value: string) => {
    setSidebarFocus(false);
    setFlash("");
    if (phase === "preview" && preview && "server" in preview) void preview.server.close();
    if (phase === "preview") setPreview(null);
    if (!providers.length && value !== "settings") return setPhase("setup");
    if (value.startsWith("project:")) {
      const proj = navProjects.find((p) => p.dir === value.slice("project:".length)) ?? null;
      setSelected(proj);
      setProjectCap(proj?.state.budgetCapUSD ?? null);
      setEpicFilter(null);
      return setPhase("projectActions");
    }
    if (value === "page:overview") return setPhase("projectActions");
    if (value.startsWith("page:")) return projectAction({ label: "", value: value.slice("page:".length) });
    if (value === "home") return setPhase("home");
    homeAction({ label: "", value });
  };

  const projectRows = Math.max(3, termRows - 31);
  const navGroups: NavGroup[] = [
    { title: "", items: [
      { label: "Home", value: "home", current: pagePhase === "home" || pagePhase === "setup" },
      { label: "New build", value: "new" },
      { label: "Templates", value: "templates", current: pagePhase === "templates" || pagePhase === "myTemplates" },
      { label: "Import a folder", value: "import" },
      { label: "Bake-off", value: "bakeoff", current: pagePhase === "bakeoff" },
      { label: "Settings", value: "settings", current: phase === "settings" },
    ] },
    { title: "Projects", items: [
      ...navProjects.slice(0, projectRows).map((p) => ({
        label: p.idea, value: `project:${p.dir}`, right: `$${p.totalCost.toFixed(2)}`, current: selected?.dir === p.dir,
      })),
      navProjects.length
        ? { label: "All projects", value: "open", right: String(navProjects.length), current: pagePhase === "projects" }
        : { label: "None yet: N new build", value: "new" },
    ] },
    ...(selected ? [{ title: "This project", items: [
      { label: "Overview", value: "page:overview", current: pagePhase === "projectActions" },
      { label: "Standup", value: "page:standup", current: pagePhase === "standup" },
      { label: "Board", value: "page:kanban", current: pagePhase === "kanban" },
      { label: "Sprints", value: "page:burndown", current: pagePhase === "burndown" },
      { label: "Reports", value: "page:reports", current: pagePhase === "reports" },
      { label: "Retro", value: "page:retro", current: pagePhase === "retro" },
      { label: "History", value: "page:history", current: pagePhase === "history" || pagePhase === "diff" },
      { label: "Transcripts", value: "page:transcripts", current: pagePhase === "transcripts" || pagePhase === "transcript" },
      { label: "Preview", value: "page:preview", current: pagePhase === "preview" },
    ] }] : []),
  ];

  // Everything the command palette can run: where to go, every project, and the open
  // project's whole menu.
  const paletteItems = (): PaletteItem[] => {
    const go: PaletteItem[] = [
      { group: "Go to", label: "Home", value: "go:home", keys: "H" },
      { group: "Go to", label: "New build", value: "go:new", keys: "N" },
      { group: "Go to", label: "Find a project", value: "go:find", keys: "/" },
      { group: "Go to", label: "All projects", value: "go:open", keys: "P" },
      { group: "Go to", label: "Templates", value: "go:templates" },
      { group: "Go to", label: "Import a folder", value: "go:import" },
      { group: "Go to", label: "Bake-off (compare models)", value: "go:bakeoff" },
      { group: "App", label: "Settings", value: "go:settings", keys: "S" },
      { group: "App", label: "Theme", value: "go:theme", keys: "t" },
      { group: "App", label: "Newer models", value: "go:models", keys: "M" },
      { group: "App", label: "Update Projectinator", value: "go:update", keys: "U" },
      ...(sidebarFits ? [{ group: "App", label: sidebarHidden ? "Show the sidebar" : "Hide the sidebar", value: "go:sidebar", keys: "\\" }] : []),
      { group: "App", label: "Messages (what the app told you)", value: "go:log", keys: "L" },
      ...(trashed ? [{ group: "App", label: `Undo delete of “${shortIdea(trashed.name)}”`, value: "go:undelete", keys: "u" }] : []),
      { group: "App", label: "Keys (help)", value: "go:help", keys: "?" },
      { group: "App", label: "Quit", value: "go:quit", keys: "q" },
    ];
    const projects = navProjects.map((p) => ({ group: "Open project", label: p.idea, value: `project:${p.dir}` }));
    const actions = selected
      ? projectMenu(selected).flatMap((g) => g.items.filter((i) => i.value !== "back").map((i) => ({ group: `Project · ${g.title}`, label: i.label, value: `act:${i.value}` })))
      : [];
    return [...actions, ...go, ...projects];
  };

  const runPalette = (value: string) => {
    if (value.startsWith("act:")) {
      // Actions that only report back (share, push…) show their message on the Overview.
      setPhase("projectActions");
      return projectAction({ label: "", value: value.slice(4) });
    }
    if (value.startsWith("project:")) return navigate(value);
    setPhase(page);
    switch (value.slice(3)) {
      case "find": return setPhase("find");
      case "settings": setSettingsStart("menu"); return setPhase("settings");
      case "theme": setSettingsStart("theme"); return setPhase("settings");
      case "models": return setPhase("models");
      case "update": return setPhase("update");
      case "help": return setHelpOpen(true);
      case "log": return setPhase("log");
      case "undelete": return undelete();
      case "quit": return setQuitOpen(true);
      case "sidebar": {
        const hidden = !sidebarHidden;
        saveSidebarHidden(hidden);
        return setSidebarHidden(hidden);
      }
      default: return navigate(value.slice(3));
    }
  };

  // The project menu: the Overview page shows it, the command palette searches it.
  const projectMenu = (sel: ProjectInfo): MenuGroup[] => {
    const doneIds = completedIds(sel.state);
    // Buildable if it was halted OR the backlog has tasks that were never built ("won't" ones aren't built).
    const parked = parkedIds(sel.state.tasks);
    const toDo = sel.state.tasks.filter((t) => !doneIds.has(t.id) && !parked.has(t.id)).length;
    const canResume = sel.status === "halted" || toDo > 0;
    const gh = githubInfo(sel.dir);
    const repo = gh?.url.replace(/^https:\/\/github\.com\//, "");
    // The project keeps the team it started with; offer today's when they differ.
    const changes = teamChanges(sel.state);
    return [
      { title: "Work", items: [
        { label: "Add to backlog (describe it, the PM plans it)", value: "change" },
        { label: "Board (view · add · reorder · edit)", value: "kanban" },
        { label: "Add a file / image", value: "asset" },
        ...(canResume ? [{ label: sel.status === "halted" ? "Resume build" : `Build the backlog (${toDo} to do)`, value: "resume" }] : []),
      ] },
      { title: "See it", items: [
        { label: "Preview in browser (live server, auto-reload)", value: "preview" },
      ] },
      { title: "Reports", items: [
        { label: "Standup (since you last looked: done, blockers, what's next)", value: "standup" },
        { label: "Forecast, burn-up & cost (when it's done, scope, where the money went)", value: "reports" },
        { label: "Critical path (which task holds up the finish)", value: "critical" },
        { label: "Export a status report (PDF, Word, PowerPoint)", value: "exportReport" },
        { label: "Retro (build summary)", value: "retro" },
        { label: "Sprints & burndown (velocity, progress, spend)", value: "burndown" },
        { label: "History (per-task commits)", value: "history" },
        { label: "Transcripts (what each role said)", value: "transcripts" },
      ] },
      { title: "Ship", items: [
        { label: "Deploy (Cloudflare, Vercel, Netlify)", value: "deploy" },
        { label: "Export (Markdown, CSV, Jira, Trello)", value: "export" },
        { label: "Share (zip the built files)", value: "share" },
        gh
          ? (gh.createdByProjectinator ? { label: `Push to GitHub (${repo})`, value: "gh-push" } : { label: `Open a pull request (${repo})`, value: "gh-pr" })
          : { label: "Publish to GitHub (create a repo & push)", value: "publish" },
      ] },
      { title: "Manage", items: [
        { label: `Budget cap: ${sel.state.budgetCapUSD != null ? `$${sel.state.budgetCapUSD}` : "global default"}`, value: "cap" },
        ...((sel.state.stack ?? "static") !== "static" ? [{ label: `Stack: ${PROFILES[sel.state.stack ?? "static"].label} · install scripts ${sel.state.allowInstallScripts ? "allowed" : "blocked"}`, value: "scripts" }] : []),
        ...(changes.length ? [{ label: `Use today's team (${changes.map((c) => `${c.label}: ${modelLabel(c.to)}`).join(", ")})`, value: "team" }] : []),
        { label: "Save as template", value: "saveTpl" },
        { label: "Rename", value: "rename" },
        { label: "Duplicate", value: "duplicate" },
        { label: "Delete", value: "delete" },
        { label: "Back", value: "back" },
      ] },
    ];
  };

  // ================= screens =================
  // Each phase renders its own content. AppFrame (below) places the page beside the sidebar,
  // floats dialog phases over the last page, and pins the status bar. `termRows`/`termCols`
  // are the space the screen gets, so a screen sizes itself the same in a dialog or a page.
  const renderScreen = (phase: Phase, termRows: number, termCols: number): React.ReactElement => {

  if (phase === "setup") {
    const ready = providers.length > 0;
    const mode = chooseRegistry(providers).lock
      ? `locked to ${PROVIDER_LABEL[providers[0]!]}`
      : "best model per role";
    return (
      <Box flexDirection="column">
        {ready ? (
          <Panel title="Ready to build">
            <Text color={C.textMuted}>Your team is connected.</Text>
            <Box marginTop={1} gap={1} flexWrap="wrap">
              {providers.map((p) => (
                <Chip key={p} label={PROVIDER_LABEL[p]} dotColor={C.good} />
              ))}
            </Box>
            <Text color={C.textSubtle}>{`\nRouting: ${mode}.`}</Text>
            <Box marginTop={1}>
              <SelectInput
                items={[
                  { label: "Start a build", value: "go" },
                  { label: "Settings", value: "settings" },
                  { label: "Quit", value: "quit" },
                ]}
                onSelect={(i) => (i.value === "go" ? setPhase("home") : i.value === "settings" ? setPhase("settings") : exit())}
              />
            </Box>
          </Panel>
        ) : (
          <Panel title="Connect a provider" borderColor={C.warn}>
            <Text color={C.textMuted}>No API key yet — add one in Settings (no file editing).</Text>
            <Box marginTop={1}>
              <SelectInput
                items={[{ label: "Settings — add a key", value: "settings" }, { label: "Quit", value: "quit" }]}
                onSelect={(i) => (i.value === "settings" ? setPhase("settings") : exit())}
              />
            </Box>
          </Panel>
        )}
      </Box>
    );
  }

  if (phase === "home") {
    const projs = listProjects();
    const items = [
      { label: "New build", value: "new" },
      { label: "Start from a template", value: "templates" },
      { label: "Import an existing folder", value: "import" },
      ...(projs.length ? [{ label: `Projects (${projs.length})`, value: "open" }] : []),
      { label: "Compare models (bake-off)", value: "bakeoff" },
      { label: "Settings", value: "settings" },
      { label: "Quit", value: "quit" },
    ];
    return (
      <Box flexDirection="column">
        <Panel title="What would you like to do?">
          {projs.length ? null : (
            <Text color={C.textMuted} wrap="truncate-end">No projects yet: New build turns an idea into a planned board you review before it builds.</Text>
          )}
          <SelectInput
            items={items}
            onSelect={homeAction}
          />
        </Panel>
      </Box>
    );
  }

  if (phase === "settings") {
    return (
      <Box flexDirection="column">
        <Settings
          start={settingsStart}
          onCheckUpdates={() => { setSettingsStart("menu"); setPhase("update"); }}
          onNewerModels={() => { setSettingsStart("menu"); setPhase("models"); }}
          onExit={() => {
            const next = availableProviders();
            setProviders(next);
            setSettingsStart("menu");
            refreshUpgrades(); // a role may have been reassigned
            setSidebarHidden(getSidebarHidden()); // Appearance → Sidebar
            // Back to the page you came from (from the first-run screen: on to Home).
            setPhase(!next.length ? "setup" : page === "setup" ? "home" : page);
          }}
        />
      </Box>
    );
  }

  if (phase === "find") {
    return (
      <Find
        projects={navProjects}
        maxRows={termRows - 10}
        onOpen={(dir) => navigate(`project:${dir}`)}
      />
    );
  }

  if (phase === "models") {
    return (
      <ModelUpdates
        upgrades={upgrades}
        onSwitch={(u) => {
          addModelUpgrade(u.from, u.to.id);
          setFlash(`${u.roles.join(", ")} now on ${modelLabel(u.to.id)}.`);
          const rest = availableUpgrades();
          setUpgrades(rest);
          if (!rest.length) setPhase(page);
        }}
        onSkip={(u) => {
          skipModel(u.to.id);
          const rest = availableUpgrades();
          setUpgrades(rest);
          if (!rest.length) setPhase(page);
        }}
        onTry={(u) => {
          // Review and ops have no bake-off of their own: they're judged like test and code.
          const c = u.capabilities[0]!;
          const capability = c === "review" ? "test" : c === "ops" ? "code" : c;
          setBakePreset({
            capability,
            candidates: [{ provider: u.to.provider, model: u.from }, { provider: u.to.provider, model: u.to.id }],
            // The winner decides: the newer one switches the roles, the older one skips it.
            use: (model) => {
              if (model === u.to.id) { addModelUpgrade(u.from, u.to.id); return `${u.roles.join(", ")} now on ${modelLabel(u.to.id)}.`; }
              skipModel(u.to.id);
              return `Kept ${modelLabel(u.from)}; ${modelLabel(u.to.id)} won't be offered again.`;
            },
          });
          setPhase("bakeoff");
        }}
      />
    );
  }

  if (phase === "update") {
    return (
      <UpdateDialog
        current={version}
        known={release}
        onFound={setRelease}
        onSkipped={() => { setRelease(null); setPhase(page); }}
        onRestart={() => { requestRestart(); exit(); }}
      />
    );
  }

  if (phase === "updateAsk") {
    return (
      <UpdateAsk
        onAnswer={(yes) => {
          setUpdateCheck(yes);
          setPhase(page);
          if (yes && takeDue()) void findRelease(version).then((rel) => { if (rel) setRelease(rel); });
        }}
      />
    );
  }

  if (phase === "bakeoff") {
    return (
      <Box flexDirection="column">
        <BakeOff
          preset={bakePreset}
          onExit={() => {
            // From the M dialog: back to it, to switch (or not) with the result in mind.
            setPhase(bakePreset ? "models" : "home");
            setBakePreset(undefined);
            refreshUpgrades();
          }}
        />
      </Box>
    );
  }

  if (phase === "projects") {
    const mark = (s: ProjectInfo["status"]) => (s === "complete" ? "✓" : s === "halted" ? "⚠" : "·");
    const items = [
      ...projects.map((p) => ({
        label: `${mark(p.status)}  ${p.idea.slice(0, 46)}${p.idea.length > 46 ? "…" : ""}   $${p.totalCost.toFixed(2)}`,
        value: p.slug,
      })),
      { label: "Back", value: "__back" },
    ];
    const total = projects.reduce((a, p) => a + p.totalCost, 0);
    const nComplete = projects.filter((p) => p.status === "complete").length;
    const nHalted = projects.filter((p) => p.status === "halted").length;
    const nRunning = projects.filter((p) => p.status === "running").length;
    return (
      <Box flexDirection="column">
        <Panel title="Your projects">
          <Box gap={1} flexWrap="wrap" marginBottom={1}>
            <Chip label={`${projects.length} projects`} />
            <Chip label={`$${total.toFixed(2)} spent`} dotColor={C.accent} />
            {nComplete ? <Chip label={`${nComplete} done`} dotColor={C.good} /> : null}
            {nHalted ? <Chip label={`${nHalted} halted`} dotColor={C.warn} active /> : null}
            {nRunning ? <Chip label={`${nRunning} running`} dotColor={C.info} /> : null}
          </Box>
          <SelectInput
            items={items}
            onSelect={(i) => {
              if (i.value === "__back") setPhase("home");
              else {
                const proj = projects.find((p) => p.slug === i.value) ?? null;
                setSelected(proj);
                setProjectCap(proj?.state.budgetCapUSD ?? null); // carry the saved cap into resume/change
                setEpicFilter(null); // don't carry a filter from a previously-opened project
                setPhase("projectActions");
              }
            }}
          />
        </Panel>
      </Box>
    );
  }

  if (phase === "projectActions" && selected) {
    const doneIds = completedIds(selected.state);
    const costById = new Map<string, number>();
    const modelById = new Map<string, string>();
    for (const o of selected.state.outcomes) {
      costById.set(o.taskId, (costById.get(o.taskId) ?? 0) + o.cost);
      modelById.set(o.taskId, o.modelId);
    }
    const allBoard: BoardTask[] = selected.state.tasks.map((t) => ({
      id: t.id,
      capability: t.capability,
      title: t.title,
      epic: t.epic,
      dependsOn: t.dependsOn,
      notes: t.notes,
      status: doneIds.has(t.id) ? "done" : "pending",
      cost: costById.get(t.id),
      assignee: modelById.has(t.id) ? modelLabel(modelById.get(t.id)!) : undefined,
    }));
    const statusChip = selected.status === "complete"
      ? { label: "complete", dot: C.good }
      : selected.status === "halted"
        ? { label: "halted", dot: C.warn }
        : { label: "running", dot: C.info };
    const menuGroups = projectMenu(selected);
    return (
      <Box flexDirection="column">
        <Box>
          {/* Beside the sidebar the pane's title bar already names the project. */}
          <Box flexGrow={1} marginRight={2}>{showSidebar ? null : <Text bold color={C.text} wrap="truncate-end">{selected.idea}</Text>}</Box>
          <Text color={statusChip.dot}>● </Text><Text color={C.textMuted}>{statusChip.label}</Text>
        </Box>
        {flash ? <Box marginTop={1}><StatusMessage variant="success">{flash}</StatusMessage></Box> : null}
        <Box marginTop={1}><Standup tasks={allBoard} spent={selected.totalCost} /></Box>
        {overviewNews ? <Text color={C.textMuted} wrap="truncate-end">{overviewNews}<Text color={C.dim}>  · Standup has the details</Text></Text> : null}
        {/* The roster panel is ~10 rows. On a short terminal it pushed the total past the
            viewport, and the clipped frame made Yoga overlap rows — so it only renders when
            there is room for it AND a usable menu. */}
        {termRows >= 32 && !showSidebar ? <Box marginTop={1}><Team /></Box> : null}
        <Box marginTop={1}>
          <GroupedMenu
            groups={menuGroups}
            maxRows={Math.max(6, termRows - (termRows >= 32 && !showSidebar ? 21 : 11) - (overviewNews ? 1 : 0))}
            onSelect={projectAction}
          />
        </Box>
      </Box>
    );
  }

  if (phase === "publish" && selected) {
    const gh = ghStatus();
    return (
      <Box flexDirection="column">
        <Panel title="Publish to GitHub">
          {gh.ok ? (
            <Text color={C.textMuted}>Creates a repository under <Text color={C.accent}>{gh.user}</Text> from this project and pushes it (one commit per task). Later changes push to main; nothing else on your account is touched.</Text>
          ) : (
            <StatusMessage variant="error">{gh.error}</StatusMessage>
          )}
          {flash ? <Box marginTop={1}><StatusMessage variant="error">{flash}</StatusMessage></Box> : null}
          <Box marginTop={1}>
            <SelectInput
              items={[
                ...(gh.ok ? [
                  { label: `Create private repo “${repoSlug(selected.idea)}” and push`, value: "private" },
                  { label: `Create public repo “${repoSlug(selected.idea)}” and push`, value: "public" },
                ] : []),
                { label: "Back", value: "back" },
              ]}
              onSelect={(i) => {
                if (i.value === "back") { setFlash(""); return setPhase("projectActions"); }
                const r = publish(selected.dir, selected.idea, i.value as "private" | "public");
                if (!r.ok) { setFlash(r.error); return; }
                reselect(selected.dir);
                setFlash(`Published → ${r.url}`);
                setPhase("projectActions");
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "exportMenu" && selected) {
    const dir = selected.dir;
    const run = (fn: () => string | string[], done: () => void) => {
      try {
        const out = fn();
        const paths = Array.isArray(out) ? out : [out];
        reselect(dir);
        setFlash(`Exported → ${paths.map((p) => p.split("/").pop()).join(", ")}  (in the project folder)`);
      } catch (e) {
        setFlash(e instanceof Error ? e.message : "Export failed.");
      }
      done();
    };
    return (
      <Box flexDirection="column">
        <Panel title="Export backlog">
          <Text color={C.textMuted}>Writes files into the project folder. Import them into your tool of choice.</Text>
          <Box marginTop={1}>
            <SelectInput
              items={[
                { label: "Markdown + CSV (readable + spreadsheet)", value: "md" },
                { label: "Jira CSV (Jira → External System Import → CSV)", value: "jira" },
                { label: "Trello CSV (Trello CSV-import Power-Up)", value: "trello" },
                { label: "All formats", value: "all" },
                ...(githubInfo(dir) ? [{ label: "GitHub Issues (one per task, epics as labels)", value: "issues" }] : []),
                { label: "Back", value: "back" },
              ]}
              onSelect={(i) => {
                const back = () => setPhase("projectActions");
                if (i.value === "back") return back();
                if (i.value === "issues") {
                  const r = exportIssues(dir);
                  reselect(dir);
                  setFlash(r.ok ? `GitHub Issues: ${r.created} created${r.skipped ? `, ${r.skipped} already existed` : ""}` : r.error);
                  return back();
                }
                if (i.value === "md") return run(() => { const { md, csv } = exportProject(dir); return [md, csv]; }, back);
                if (i.value === "jira") return run(() => exportJira(dir), back);
                if (i.value === "trello") return run(() => exportTrello(dir), back);
                if (i.value === "all") return run(() => {
                  const { md, csv } = exportProject(dir);
                  return [md, csv, exportJira(dir), exportTrello(dir)];
                }, back);
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "deployMenu" && selected) {
    const dir = selected.dir;
    const name = selected.idea || dir.split("/").pop() || "app";
    const start = (target: DeployTarget) => {
      setDeployState({ target, status: "running", log: [] });
      setPhase("deploying");
      deploy(target, dir, name, (line) =>
        setDeployState((prev) => (prev ? { ...prev, log: [...prev.log.slice(-60), line] } : prev)),
      PROFILES[selected.state.stack ?? "static"])
        .then((res) => setDeployState((prev) => (prev ? { ...prev, status: "done", url: res.url } : prev)))
        .catch((e) => setDeployState((prev) => (prev ? { ...prev, status: "error", error: e instanceof Error ? e.message : String(e) } : prev)));
    };
    const targets: DeployTarget[] = ["cloudflare", "vercel", "netlify"];
    return (
      <Box flexDirection="column">
        <Panel title="Deploy">
          <Text color={C.textMuted}>Publishes the built site publicly. Each target needs its CLI installed and signed in.</Text>
          <Box marginTop={1}>
            <SelectInput
              items={[
                ...targets.map((t) => ({ label: `${DEPLOY_META[t].label}   (${DEPLOY_META[t].cli})`, value: t })),
                { label: "Back", value: "back" },
              ]}
              onSelect={(i) => {
                if (i.value === "back") return setPhase("projectActions");
                start(i.value as DeployTarget);
              }}
            />
          </Box>
          <Box marginTop={1} flexDirection="column">
            <Text color={C.textSubtle}>Sign-in per target (one-time):</Text>
            {targets.map((t) => (
              <Text key={t} color={C.textSubtle}>  {DEPLOY_META[t].label}: {DEPLOY_META[t].auth}</Text>
            ))}
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "deploying" && deployState) {
    const ds = deployState;
    const meta = DEPLOY_META[ds.target];
    return (
      <Box flexDirection="column">
        <Panel title={`Deploy → ${meta.label}`}>
          {ds.status === "running" ? <Spinner label="Deploying… (first run can take a minute)" /> : null}
          {ds.log.length ? (
            <Box marginTop={1} flexDirection="column">
              {ds.log.slice(-8).map((l, idx) => (
                <Text key={idx} color={C.textSubtle} wrap="truncate-end">{l}</Text>
              ))}
            </Box>
          ) : null}
          {ds.status === "done" ? (
            <Box marginTop={1}>
              {ds.url
                ? <StatusMessage variant="success">Live at {ds.url}</StatusMessage>
                : <StatusMessage variant="success">Deployed. (No URL parsed — check the log above.)</StatusMessage>}
            </Box>
          ) : null}
          {ds.status === "error" ? (
            <Box marginTop={1}><StatusMessage variant="error">{ds.error}</StatusMessage></Box>
          ) : null}
          {ds.status !== "running" ? (
            <Box marginTop={1}>
              <SelectInput items={[{ label: "Back", value: "back" }]} onSelect={() => { setDeployState(null); setPhase("projectActions"); }} />
            </Box>
          ) : null}
        </Panel>
      </Box>
    );
  }

  if (phase === "burndown" && selected) {
    const summary = projectSprints(selected.dir);
    const sprints = summary?.sprints ?? [];
    const ix = sprints.length ? Math.min(sprintIx ?? sprints.length - 1, sprints.length - 1) : -1;
    const cur = ix >= 0 ? sprints[ix]! : undefined;
    const b = cur?.burndown;
    const W = 18;
    const money = (n: number) => `$${n.toFixed(2)}`;
    const dur = (ms?: number) => (ms === undefined ? "running" : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)}m`);
    const maxCost = b ? Math.max(0.0001, ...b.steps.map((s) => s.cumCost)) : 1;
    const remBar = (rem: number) => "█".repeat(Math.round((rem / (b?.taskCount || 1)) * W)).padEnd(W, "·");
    const costBar = (c: number) => "█".repeat(Math.max(0, Math.round((c / maxCost) * W))).padEnd(W, " ");
    // The frame clips at the terminal height: show the latest steps that fit (two charts
    // share the rows left under the sprint table and the panel chrome).
    const chartRows = Math.max(2, Math.floor((termRows - 12 - sprints.length - 2 - 8) / 2));
    const steps = b ? b.steps.slice(-chartRows) : [];
    const hidden = b ? b.steps.length - steps.length : 0;
    const stepNo = (i: number) => (hidden + i + 1).toString().padStart(2);
    return (
      <Box flexDirection="column">
        <Box flexShrink={0}>
        <Panel title={`Sprints — ${selected.idea}`}>
        {!summary || sprints.length === 0 ? (
          <Text color={C.textMuted}>{`No sprints yet: each build is a sprint. ${BUILD_HINT}`}</Text>
        ) : (
          <Box flexDirection="column">
            <Text color={C.dim}>{"     planned  done  retries    cost   time"}</Text>
            {sprints.map((s, i) => (
              <SelRow key={s.n} sel={i === ix}>
                {`S${s.n}`.padEnd(4)}{String(s.planned).padStart(5)}{String(s.done).padStart(6)}{String(s.retries).padStart(9)}{money(s.cost).padStart(8)}   {dur(s.durationMs)}{s.status === "halted" ? "  halted" : ""}
              </SelRow>
            ))}
            <Text color={C.textMuted}>
              {summary.velocity !== undefined ? `Velocity: ${summary.velocity} tasks per sprint` : "Velocity: after the first sprint ends"}
              {summary.costPerTask !== undefined ? ` · ${money(summary.costPerTask)} per finished task` : ""}
              {sprints.length > 1 ? "  (←/→ pick a sprint)" : ""}
            </Text>
          </Box>
        )}
        </Panel>
        </Box>
        {b && cur ? (
          <Box marginTop={1}>
            <Panel title={`Burndown — sprint ${cur.n}`}>
              {b.steps.length === 0 ? (
                <Text color={C.textMuted}>No steps yet.</Text>
              ) : (
                <Box flexDirection="column">
                  <Text color={C.textMuted}>Tasks remaining after each step (X = completion order, {b.taskCount} planned{hidden ? `, ${hidden} earlier steps not shown` : ""})</Text>
                  {steps.map((s, i) => (
                    <Text key={i} color={C.text} wrap="truncate-end">
                      {`${stepNo(i)} ${s.taskId}`.padEnd(9)} <Text color={C.accent}>{remBar(s.remaining)}</Text> {String(s.remaining).padStart(2)}{s.retry ? <Text color={C.warn}>  ↻ retry</Text> : null}
                    </Text>
                  ))}
                  <Box marginTop={1} flexDirection="column">
                    <Text color={C.dim}>Cumulative spend (sprint total {money(b.totalCost)})</Text>
                    {steps.map((s, i) => (
                      <Text key={i} color={C.text} wrap="truncate-end">
                        {`${stepNo(i)} ${s.taskId}`.padEnd(9)} <Text color={C.good}>{costBar(s.cumCost)}</Text> {money(s.cumCost)}
                      </Text>
                    ))}
                  </Box>
                </Box>
              )}
            </Panel>
          </Box>
        ) : null}
        <Box marginTop={1}>
          <SelectInput items={[{ label: "Back", value: "back" }]} onSelect={() => { setSprintIx(null); setPhase("projectActions"); }} />
        </Box>
      </Box>
    );
  }

  if (phase === "kanban" && selected) {
    const done = completedIds(selected.state);
    const parked = parkedIds(selected.state.tasks);
    const costBy = new Map<string, number>();
    const modelBy = new Map<string, string>();
    for (const o of selected.state.outcomes) {
      costBy.set(o.taskId, (costBy.get(o.taskId) ?? 0) + o.cost);
      modelBy.set(o.taskId, o.modelId);
    }
    const tasks: BoardTask[] = selected.state.tasks.map((t) => ({
      id: t.id,
      capability: t.capability,
      title: t.title,
      epic: t.epic,
      dependsOn: t.dependsOn,
      difficulty: t.difficulty,
      notes: t.notes,
      acceptance: t.acceptance,
      priority: t.priority,
      labels: t.labels,
      parked: parked.has(t.id),
      status: done.has(t.id) ? "done" : "pending",
      cost: costBy.get(t.id),
      assignee: modelBy.has(t.id) ? modelLabel(modelBy.get(t.id)!) : undefined,
    }));
    const canBuild = selected.status === "halted" || selected.state.tasks.some((t) => !done.has(t.id) && !parked.has(t.id));
    return (
      <Box flexDirection="column">
        {showSidebar ? null : <Text bold color={C.text} wrap="truncate-end">{selected.idea}</Text>}
        <Box marginTop={showSidebar ? 0 : 1}><Standup tasks={tasks} spent={selected.totalCost} /></Box>
        <Box marginTop={1} flexDirection="column">
          {/* Non-card rows: status bar 1, title 1, gap + standup 2, gap 1, board panes 3,
              details pane. */}
          <EditBoard
            tasks={selected.state.tasks}
            view={tasks}
            doneIds={done}
            maxPerCol={Math.max(3, termRows - 8 - DETAILS_ROWS)}
            onChange={(next) => {
              saveProjectTasks(selected.dir, next);
              reselect(selected.dir);
            }}
            footer="p priority · w done when · # labels · n note · E epic · D depends · c role · f difficulty · b build · ? all keys"
            onKey={(input) => {
              if (input !== "b") return false;
              if (!canBuild) return "Everything on this board is built. Add a task with a.";
              projectAction({ label: "", value: "resume" });
              return true;
            }}
            onBack={() => { setBoardTyping(false); setPhase("projectActions"); }}
            onTyping={setBoardTyping}
            onLog={(text) => pushLog(text)}
            wip={selected.state.wip}
            onWip={(col, limit) => {
              setProjectWip(selected.dir, col, limit);
              reselect(selected.dir);
            }}
          />
        </Box>
      </Box>
    );
  }

  if (phase === "log") {
    return <MessageLog entries={log} maxRows={termRows - 4} />;
  }

  if (phase === "palette") {
    return <Palette items={paletteItems()} maxRows={termRows - 4} onRun={runPalette} />;
  }

  if (phase === "exportReport" && selected) {
    return <ExportReport dir={selected.dir} maxRows={termRows} onTyping={setReportTyping} onExit={() => setPhase(page)} />;
  }

  if (phase === "reports" && selected) {
    return (
      <Panel title={`Reports — ${selected.idea}`}>
        {reports ? <Reports reports={reports} tab={reportTab} width={termCols - 4} rows={termRows - 4} /> : <Text color={C.textMuted}>No build data yet.</Text>}
      </Panel>
    );
  }

  if (phase === "standup" && selected) {
    return (
      <Panel title={`Standup — ${selected.idea}`}>
        {standup ? <StandupView s={standup.standup} rows={termRows - 4} /> : <Text color={C.textMuted}>No build data yet.</Text>}
      </Panel>
    );
  }

  if (phase === "retro" && selected) {
    const r = projectRetro(selected.dir);
    const money = (n: number) => `$${n.toFixed(2)}`;
    const maxEpic = r ? Math.max(1, ...r.byEpic.map((e) => e.cost)) : 1;
    const bar = (cost: number) => "█".repeat(Math.max(1, Math.round((cost / maxEpic) * 16)));
    return (
      <Box flexDirection="column">
        <Panel title={`Retro — ${selected.idea}`}>
        {!r ? (
          <Text color={C.textMuted}>No build data yet.</Text>
        ) : (
          <Box flexDirection="column">
            <Text>
              <Text color={C.textMuted}>Status </Text>{r.status}
              <Text color={C.dim}>   ·   Cost </Text><Text color={C.accent}>{money(r.totalCost)}</Text>
              <Text color={C.dim}>   ·   Tasks </Text>{r.doneCount}/{r.taskCount}
              <Text color={C.dim}>   ·   Tests </Text><Text color={C.good}>{r.tests.passed}✓</Text> <Text color={r.tests.failed ? (C.bad) : C.dim}>{r.tests.failed}✗</Text>
            </Text>
            {r.estCost > 0 ? (() => {
              const delta = r.estCost > 0 ? Math.round(((r.totalCost - r.estCost) / r.estCost) * 100) : 0;
              const under = r.totalCost <= r.estCost;
              return (
                <Text>
                  <Text color={C.dim}>Predicted </Text>{money(r.estCost)}
                  <Text color={C.dim}> → actual </Text><Text color={C.accent}>{money(r.totalCost)}</Text>
                  <Text color={under ? (C.good) : C.warn}>  {delta >= 0 ? "+" : ""}{delta}% {under ? "under" : "over"}</Text>
                </Text>
              );
            })() : null}

            {r.byEpic.length ? (
              <Box flexDirection="column" marginTop={1}>
                <Text color={C.dim}>Cost by epic</Text>
                {r.byEpic.map((e) => (
                  <Text key={e.epic} wrap="truncate-end">  <Text color={C.accent}>{bar(e.cost)}</Text> {money(e.cost).padEnd(7)} <Text color={C.dim}>{e.epic} ({e.tasks})</Text></Text>
                ))}
              </Box>
            ) : null}

            <Box flexDirection="column" marginTop={1}>
              <Text color={C.dim}>Cost by model</Text>
              {r.byModel.map((m) => (
                <Text key={m.model} wrap="truncate-end">  {money(m.cost).padEnd(7)} <Text color={C.dim}>{modelLabel(m.model)} ({m.tasks})</Text></Text>
              ))}
            </Box>

            {r.topCost.length ? (
              <Box flexDirection="column" marginTop={1}>
                <Text color={C.dim}>Priciest tasks</Text>
                {r.topCost.map((t) => (
                  <Text key={t.taskId} wrap="truncate-end">  {money(t.cost).padEnd(7)} <Text color={C.dim}>{t.taskId}</Text> {t.title}</Text>
                ))}
              </Box>
            ) : null}

            {r.retries.length ? (
              <Box marginTop={1}><Text color={C.warn}>Rebuilds: {r.retries.map((x) => `${x.taskId}×${x.rounds}`).join(", ")}</Text></Box>
            ) : null}

            {r.bugs.length ? (
              <Box flexDirection="column" marginTop={1}>
                <Text color={C.dim}>Tester flagged {r.bugs.length} issue{r.bugs.length === 1 ? "" : "s"}:</Text>
                {r.bugs.slice(0, 5).map((b, i) => (
                  <Text key={i} wrap="truncate-end">  <Text color={b.severity === "high" ? (C.bad) : C.warn}>[{b.severity}]</Text> {b.description}</Text>
                ))}
              </Box>
            ) : (
              <Box marginTop={1}><Text color={C.good}>No open issues flagged by the tester.</Text></Box>
            )}

            {narr.loading ? (
              <Box marginTop={1}><Spinner label="Writing the retro narrative…" /></Box>
            ) : narr.error ? (
              <Box marginTop={1}><StatusMessage variant="error">{narr.error}</StatusMessage></Box>
            ) : narr.text ? (
              <Box marginTop={1}>
                <Panel title="AI narrative" focused={false}>
                  {narr.text.split("\n").map((line, i) => <Text key={i} wrap="wrap">{line}</Text>)}
                </Panel>
              </Box>
            ) : null}
          </Box>
        )}
        <Box marginTop={1}>
          <SelectInput
            items={[
              ...(r && !narr.loading ? [{ label: narr.text ? "Regenerate AI narrative" : "Generate AI narrative", value: "narrate" }] : []),
              { label: "Back", value: "back" },
            ]}
            onSelect={(i) => {
              if (i.value === "narrate") {
                setNarr({ loading: true, text: "", error: "" });
                generateRetroNarrative(selected.dir, providers)
                  .then((text) => setNarr({ loading: false, text, error: "" }))
                  .catch((e) => setNarr({ loading: false, text: "", error: e instanceof Error ? e.message : String(e) }));
              } else {
                setPhase("projectActions");
              }
            }}
          />
        </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "history" && selected) {
    const dir = selected.dir;
    const commits = projectHistory(dir);
    const canUndo = commits.length > 1; // more than the initial commit
    return (
      <Box flexDirection="column">
        <Panel title={`History — ${selected.idea}`}>
          <Text color={C.textMuted}>One commit per finished task, newest first. Pick one to see its diff.</Text>
          {flash ? <Box marginTop={1}><StatusMessage variant="success">{flash}</StatusMessage></Box> : null}
          <Box marginTop={1}>
            <SelectInput
              items={[
                ...commits.slice(0, 20).map((c) => {
                  const taskId = c.msg.split(":")[0]?.trim();
                  const delta = [...selected.state.outcomes].reverse().find((o) => o.taskId === taskId && o.visualDelta !== undefined)?.visualDelta;
                  return { label: `${c.hash}  ${c.msg}${delta !== undefined ? `   ▲ ${delta}% visual` : ""}`, value: c.hash };
                }),
                ...(commits.length ? [] : [{ label: "No history yet (this project predates git-per-build, or git isn't installed).", value: "back" }]),
                ...(canUndo ? [{ label: "Undo last task (revert files + reopen it to rebuild)", value: "undo" }] : []),
                { label: "Back", value: "back" },
              ]}
              onSelect={(i) => {
                if (i.value === "undo") {
                  const r = undoLastTask(dir);
                  reselect(dir);
                  setFlash(r.ok ? `Undid ${r.taskId ?? "last task"}. Resume the build to rebuild it.` : (r.error ?? "Undo failed."));
                } else if (i.value === "back") {
                  setFlash("");
                  setPhase("projectActions");
                } else {
                  const c = commits.find((x) => x.hash === i.value)!;
                  const d = commitDiff(dir, c.hash);
                  const lines = d.stat.length ? [...d.stat, "", ...d.patch] : ["(empty commit — no file changes)"];
                  setFlash("");
                  setDiffView({ hash: c.hash, msg: c.msg, lines, scroll: 0 });
                  setPhase("diff");
                }
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "diff" && selected && diffView) {
    const page = Math.max(4, termRows - 18);
    const { lines } = diffView;
    const scroll = Math.min(diffView.scroll, Math.max(0, lines.length - page));
    const color = (l: string) =>
      l.startsWith("+++") || l.startsWith("---") ? C.textMuted
      : l.startsWith("+") ? C.good
      : l.startsWith("-") ? C.bad
      : l.startsWith("@@") ? C.accent
      : l.startsWith("diff ") ? C.textSubtle
      : C.text;
    return (
      <Box flexDirection="column">
        <Panel title={`${diffView.hash} · ${diffView.msg}`}>
          <Text bold color={C.text} wrap="truncate-end">{selected.idea}</Text>
          <Box marginTop={1} flexDirection="column">
            {lines.slice(scroll, scroll + page).map((l, i) => <Text key={scroll + i} color={color(l)} wrap="truncate-end">{l || " "}</Text>)}
          </Box>
          <Box marginTop={1}>
            <Text color={C.textSubtle}>{lines.length > page ? `lines ${scroll + 1}–${Math.min(scroll + page, lines.length)} of ${lines.length}   ` : ""}</Text>
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "transcripts" && selected) {
    const outcomes = selected.state.outcomes;
    const titleById = new Map(selected.state.tasks.map((t) => [t.id, t.title]));
    return (
      <Box flexDirection="column">
        <Panel title={`Transcripts — ${selected.idea}`}>
          <Text color={C.textMuted}>Every run, in order — retries included. Pick one to read what the role said.</Text>
          <Box marginTop={1}>
            {outcomes.length ? (
              <SelectInput
                items={[
                  ...outcomes.map((o, i) => ({
                    label: `${o.taskId.padEnd(6)} ${roleGlyph(o.capability)} ${o.capability.padEnd(7)}${o.round ? ` r${o.round}` : "   "}  $${o.cost.toFixed(2).padStart(5)}  ${o.error ? "ABORTED" : o.verdict ? verdictLabel(o.verdict, o.capability) : ""}${o.visualDelta !== undefined ? ` ▲${o.visualDelta}%` : ""}`.padEnd(40) + `  ${(titleById.get(o.taskId) ?? "").slice(0, 40)}`,
                    value: String(i),
                  })),
                  { label: "Back", value: "back" },
                ]}
                onSelect={(i) => {
                  if (i.value === "back") return setPhase("projectActions");
                  setTranscript({ ix: Number(i.value), scroll: 0 });
                  setPhase("transcript");
                }}
              />
            ) : (
              <Text color={C.textMuted}>{`Nothing has run yet: every run of a role shows up here. ${BUILD_HINT}`}</Text>
            )}
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "transcript" && selected && transcript) {
    const runs = selected.state.outcomes;
    const o = runs[transcript.ix];
    if (!o) return <Text color={C.bad}>That run is gone.</Text>;
    const title = selected.state.tasks.find((t) => t.id === o.taskId)?.title ?? o.taskId;
    const lines: string[] = [];
    if (o.error) lines.push(`⛔ Aborted: ${o.error}`, "");
    if (o.verdict) {
      lines.push(`Verdict: ${verdictLabel(o.verdict, o.capability)}${o.capability === "test" && !o.verdict.runtimeChecked ? " (app not executed — no Chromium)" : ""}`);
      for (const b of o.verdict.bugs) lines.push(`  • [${b.severity}] ${b.description}${b.file ? ` (${b.file})` : ""}`);
      lines.push("");
    }
    lines.push(...(o.finalText.trim() || "(the role produced no text — files only)").split("\n"));
    if (o.files.length) lines.push("", `Files after this run: ${o.files.join(", ")}`);
    const shots = o.screenshots ?? [];
    if (o.visualDelta !== undefined) lines.push("", `Visual change vs previous run: ${o.visualDelta}% of pixels`);
    if (shots.length) lines.push("", `Screenshots: ${shots.map((s, i) => `[${i + 1}] ${s.replace(/^\.checks\//, "")}`).join("  ")}  — press the number to open`);
    const page = Math.max(4, termRows - 18);
    const scroll = Math.min(transcript.scroll, Math.max(0, lines.length - page));
    // The run list stays beside the text on a wide terminal: reading three transcripts should
    // not be three round-trips through the picker. Narrow terminals keep the text full-width —
    // a squeezed side pane costs the column the transcript needs.
    const wide = termCols >= 100;
    const listWidth = 30;
    // Keep the focused run in view without scrolling the list off either end.
    const from = Math.max(0, Math.min(transcript.ix - Math.floor(page / 2), Math.max(0, runs.length - page)));
    return (
      <Box flexDirection="column">
        <Panel title={`${o.taskId} · ${ROLE_META[o.capability].label}${o.round ? ` · round ${o.round}` : ""} · ${modelLabel(o.modelId)} · $${o.cost.toFixed(2)}`}>
          <Text bold wrap="truncate-end">{title}</Text>
          <Box marginTop={1}>
            {wide ? (
              <Box flexDirection="column" width={listWidth} flexShrink={0} marginRight={2}>
                {runs.slice(from, from + page).map((r, i) => {
                  const ix = from + i;
                  const on = ix === transcript.ix;
                  return (
                    <SelRow key={ix} sel={on}>
                      {r.taskId.padEnd(6)} {r.capability.padEnd(7)} ${r.cost.toFixed(2)}
                    </SelRow>
                  );
                })}
              </Box>
            ) : null}
            <Box flexDirection="column" flexGrow={1}>
              {lines.slice(scroll, scroll + page).map((l, i) => <Text key={scroll + i} wrap="truncate-end">{l || " "}</Text>)}
            </Box>
          </Box>
          <Box marginTop={1}>
            <Text color={C.textSubtle}>
              {lines.length > page ? `lines ${scroll + 1}–${Math.min(scroll + page, lines.length)} of ${lines.length}   ` : ""}
              {runs.length > 1 ? `run ${transcript.ix + 1} of ${runs.length}` : ""}
            </Text>
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "preview") {
    const stop = () => {
      if (preview && "server" in preview) void preview.server.close();
      setPreview(null);
      setPhase("projectActions");
    };
    const url = preview && "server" in preview ? preview.server.url : null;
    const err = preview && "error" in preview ? preview.error : null;
    return (
      <Box flexDirection="column">
        <Panel title="Live preview">
          <Box flexDirection="column">
            {err ? <StatusMessage variant="error">{err}</StatusMessage> : null}
            {!err && !url ? <Spinner label="Starting local server…" /> : null}
            {url ? (
              <>
                <StatusMessage variant="success">Serving at {url}</StatusMessage>
                <Text color={C.textMuted}>Opened in your browser. It auto-reloads when the files change</Text>
                <Text color={C.textMuted}>(e.g. after a resume/change build). ES modules + fetch work here,</Text>
                <Text color={C.textMuted}>unlike opening the file directly.</Text>
              </>
            ) : null}
          </Box>
          <Box marginTop={1}>
            <SelectInput items={[{ label: "Stop preview & go back", value: "stop" }]} onSelect={stop} />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "filterEpic" && selected) {
    const epics = [...new Set(selected.state.tasks.map((t) => t.epic || "General"))];
    return (
      <Box flexDirection="column">
        <Panel title="Filter by epic">
          <SelectInput
            items={[
              { label: "All epics", value: "__all" },
              ...epics.map((e) => ({ label: e, value: e })),
            ]}
            onSelect={(i) => {
              setEpicFilter(i.value === "__all" ? null : i.value);
              setPhase("projectActions");
            }}
          />
        </Panel>
      </Box>
    );
  }

  if (phase === "rename" && selected) {
    return (
      <Box flexDirection="column">
        <Panel title="Rename project">
          <Box>
            <Text color={C.accent}>{"› "}</Text>
            <TextInput
              value={renameDraft}
              onChange={setRenameDraft}
              onSubmit={() => {
                if (renameDraft.trim()) renameProject(selected.dir, renameDraft.trim());
                reselect(selected.dir);
                setPhase("projectActions");
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "addAsset") {
    return (
      <Box flexDirection="column">
        <Panel title="Add a file to this project">
          <Text color={C.textMuted}>Paste the full path to an image or file. Tip: drag the file into the terminal to paste its path. ~ works.</Text>
          {assetMsg ? <Text color={assetMsg.ok ? C.good : C.bad}>{"\n"}{assetMsg.ok ? "✓ " : "✗ "}{assetMsg.text}</Text> : null}
          <Box marginTop={1}>
            <Text color={C.accent}>{"› "}</Text>
            <TextInput
              key={assetKey}
              value={assetPath}
              onChange={setAssetPath}
              placeholder="/Users/you/Pictures/avatar.png"
              onSubmit={() => {
                if (!assetPath.trim()) {
                  setPhase(assetReturn);
                  return;
                }
                const r = targetWorkspace
                  ? addAsset(targetWorkspace, assetPath)
                  : ({ ok: false, error: "No project selected." } as const);
                setAssetMsg(r.ok ? { ok: true, text: `Added ${r.name}. You can now ask to use it in “Make changes”.` } : { ok: false, text: r.error });
                if (r.ok) { setAssetPath(""); setAssetKey((k) => k + 1); }
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "importProject") {
    return (
      <Box flexDirection="column">
        <Panel title="Import an existing folder as a project">
          <Text color={C.textMuted}>Paste the path to a folder. Its files are copied into a new project (node_modules,</Text>
          <Text color={C.textMuted}>.git, dist skipped) and versioned; then “Add to backlog” plans changes against them.</Text>
          <Text color={C.textMuted}>Tip: drag the folder into the terminal to paste its path. ~ works.</Text>
          {assetMsg ? <Text color={assetMsg.ok ? C.good : C.bad}>{"\n"}{assetMsg.ok ? "✓ " : "✗ "}{assetMsg.text}</Text> : null}
          <Box marginTop={1}>
            <Text color={C.accent}>{"› "}</Text>
            <TextInput
              key={assetKey}
              value={assetPath}
              onChange={setAssetPath}
              placeholder="~/code/my-landing-page"
              onSubmit={() => {
                if (!assetPath.trim()) return setPhase("home");
                const r = importProject(assetPath);
                if (!r.ok) { setAssetMsg({ ok: false, text: r.error }); return; }
                reselect(r.dir);
                setFlash(`Imported ${r.files} file${r.files === 1 ? "" : "s"}. Use “Add to backlog” to plan a change.`);
                setPhase("projectActions");
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "change") {
    return (
      <Box flexDirection="column">
        <Panel title="Add to the backlog">
          <Text color={C.textMuted}>Describe what to add or change — the PM plans it into new tasks against this project's files.</Text>
          <Box marginTop={1}>
            <Text color={C.accent}>{"› "}</Text>
            <TextInput
              value={idea}
              onChange={setIdea}
              onSubmit={() => idea.trim() && setPhase("assessing")}
              placeholder="make the header dark blue and add a footer with a copyright line"
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "saveTemplate" && selected) {
    return (
      <Box flexDirection="column">
        <Panel title="Save as template">
          <Text color={C.textMuted}>Reuse this project's brief as a starting point for future builds.</Text>
          <Box marginTop={1}>
            <Text color={C.accent}>{"name › "}</Text>
            <TextInput
              value={tplName}
              onChange={setTplName}
              onSubmit={() => {
                const name = tplName.trim();
                if (!name) { setPhase("projectActions"); return; }
                saveUserTemplate({ name, blurb: selected.idea.slice(0, 48), idea: selected.state.idea ?? selected.idea });
                setFlash(`Saved template “${name}”.`);
                setPhase("projectActions");
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "importTemplate") {
    return (
      <Box flexDirection="column">
        <Panel title="Import a shared template">
          <Text color={C.textMuted}>Paste the path to a .pitemplate.json file someone shared.</Text>
          {flash ? <Box marginTop={1}><StatusMessage variant="error">{flash}</StatusMessage></Box> : null}
          <Box marginTop={1}>
            <Text color={C.accent}>{"› "}</Text>
            <TextInput
              value={tplPath}
              onChange={setTplPath}
              onSubmit={() => {
                if (!tplPath.trim()) { setPhase("templates"); return; }
                try {
                  const t = importTemplate(tplPath);
                  setFlash(`Imported “${t.name}”.`);
                  setPhase("templates");
                } catch (e) {
                  setFlash(e instanceof Error ? e.message : "Import failed.");
                }
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "myTemplates") {
    const mine = allTemplates().filter((t) => !t.builtin);
    return (
      <Box flexDirection="column">
        <Panel title="My templates">
          {flash ? <Box marginBottom={1}><StatusMessage variant="success">{flash}</StatusMessage></Box> : null}
          <SelectInput
            items={[
              ...mine.map((t) => ({ label: `${t.name}  —  ${t.blurb}`, value: t.name })),
              { label: "Back", value: "__back" },
            ]}
            onSelect={(i) => {
              if (i.value === "__back") { setFlash(""); setPhase("templates"); return; }
              setTplSel(mine.find((t) => t.name === i.value) ?? null);
              setPhase("tplActions");
            }}
          />
          </Panel>
      </Box>
    );
  }

  if (phase === "tplActions" && tplSel) {
    return (
      <Box flexDirection="column">
        <Panel title={tplSel.name}>
          {flash ? <Box marginBottom={1}><StatusMessage variant="success">{flash}</StatusMessage></Box> : null}
          <SelectInput
            items={[
              { label: "Share — export to a file", value: "export" },
              { label: "Delete", value: "delete" },
              { label: "Back", value: "back" },
            ]}
            onSelect={(i) => {
              if (i.value === "export") { const p = exportTemplate(tplSel); setFlash(`Shared → ${p}`); setPhase("myTemplates"); }
              else if (i.value === "delete") { deleteUserTemplate(tplSel.name); setFlash(`Deleted “${tplSel.name}”.`); setPhase("myTemplates"); }
              else setPhase("myTemplates");
            }}
          />
        </Panel>
      </Box>
    );
  }

  if (phase === "templates") {
    const tpls = allTemplates();
    const hasUser = tpls.some((t) => !t.builtin);
    return (
      <Box flexDirection="column">
        <Panel title="Start from a template">
          <Text color={C.textMuted}>Pick one — you can edit the tasks on the board after. ★ = yours.</Text>
          {flash ? <Box marginTop={1}><StatusMessage variant="success">{flash}</StatusMessage></Box> : null}
          <Box marginTop={1}>
            <SelectInput
              items={[
                ...tpls.map((t) => ({ label: `${t.builtin ? "  " : "★ "}${t.name}  —  ${t.blurb}`, value: `t:${t.name}` })),
                { label: "Import a shared template…", value: "__import" },
                ...(hasUser ? [{ label: "Manage my templates", value: "__manage" }] : []),
                { label: "Back", value: "__back" },
              ]}
              onSelect={(i) => {
                if (i.value === "__back") { setFlash(""); setPhase("home"); return; }
                if (i.value === "__import") { setFlash(""); setTplPath(""); setPhase("importTemplate"); return; }
                if (i.value === "__manage") { setFlash(""); setPhase("myTemplates"); return; }
                const name = i.value.slice(2);
                const tpl = tpls.find((t) => t.name === name)!;
                resetBuildContext();
                setScope("full");
                setIdea(tpl.idea);
                setPhase("stack");
              }}
            />
          </Box>
          </Panel>
      </Box>
    );
  }

  if (phase === "idea") {
    return (
      <Box flexDirection="column">
        <Panel title="What do you want to build?">
          <Box>
            <Text color={C.accent}>{"› "}</Text>
            <TextInput value={idea} onChange={setIdea} onSubmit={() => idea.trim() && setPhase("stack")} placeholder="a landing page for a coffee shop with a menu and contact form" />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "stack") {
    // When a default stack is set, the effect above skips straight to assessing.
    if (getPreferredStack() !== "ask") {
      return (
        <Box flexDirection="column">
          <Spinner label="Preparing…" />
        </Box>
      );
    }
    return (
      <Box flexDirection="column">
        <Text bold>What should I build it with?</Text>
        <Box marginTop={1}>
          <StackPick
            onDone={(choice: StackChoice) => {
              setStackChoice(choice);
              setPhase("assessing");
            }}
          />
        </Box>
      </Box>
    );
  }

  if (phase === "assessing") {
    return (
      <Box flexDirection="column">
        <Spinner label="Reading your request…" />
        <Text color={C.dim}>{"\n"}“{idea}”</Text>
      </Box>
    );
  }

  if (phase === "intake") {
    return (
      <Box flexDirection="column">
        <Text bold>A few quick questions</Text>
        <Text color={C.dim}>The PM needs a little more to build the right thing.</Text>
        <Box marginTop={1}>
          <Intake
            questions={intakeQs}
            onDone={(answers: Answer[]) => {
              setIntakeAnswers(answers);
              setPhase("planMode");
            }}
            onCancel={() => setPhase("idea")}
          />
        </Box>
      </Box>
    );
  }

  if (phase === "planMode") {
    return (
      <Box flexDirection="column">
        <Panel title="How should the team plan this?">
          <SelectInput
            items={[
              { label: "Quick plan — one PM breaks it into tasks", value: "quick" },
              { label: "Deep plan — a council debates epics first, you approve (costs more)", value: "deep" },
            ]}
            onSelect={(i) => {
              if (i.value === "deep") setPhase("council");
              else { setApprovedEpics(null); setPhase("planning"); }
            }}
          />
          <Box flexDirection="column" marginTop={1}>
            <Text color={C.textSubtle}>Deep plan is worth it for bigger/complex builds.</Text>
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "council") {
    return (
      <Box flexDirection="column">
        <Text bold>Planning council in session…</Text>
        <Box marginTop={1}><Spinner label="Architect, product, and risk leads are proposing epics, then synthesizing…" /></Box>
      </Box>
    );
  }

  if (phase === "approveEpics" && council.result) {
    const epics = council.result.epics;
    // The menu below is the only actionable element: budget the list so it can never be pushed
    // off a short terminal. Two rows per epic (name + one-line rationale), and the rationale is
    // truncated rather than wrapped — a wrapped one costs an unpredictable number of rows.
    const room = Math.max(1, Math.floor((termRows - 14) / 2));
    const shown = epics.slice(0, room);
    return (
      <Box flexDirection="column">
        <Panel title={`Proposed epics (${epics.length})`}>
          <Text color={C.textMuted}>The council merged the architect / product / risk views. Approve to expand into tasks.</Text>
          <Box marginTop={1} flexDirection="column">
            {shown.map((e, i) => (
              <Box key={i} flexDirection="column">
                <Text><Text color={C.accent}>{i + 1}. {e.name}</Text></Text>
                <Text color={C.textSubtle} wrap="truncate-end">   {e.rationale}</Text>
              </Box>
            ))}
            {epics.length > shown.length ? (
              <Text color={C.dim}>   … {epics.length - shown.length} more epic{epics.length - shown.length === 1 ? "" : "s"} (approve to see them as tasks)</Text>
            ) : null}
          </Box>
          <SelectInput
            items={[
              { label: "Approve — expand these epics into tasks", value: "approve" },
              { label: "Skip epics — quick plan instead", value: "quick" },
              { label: "Back", value: "back" },
            ]}
            onSelect={(i) => {
              if (i.value === "approve") { setApprovedEpics(epics); setPhase("planning"); }
              else if (i.value === "quick") { setApprovedEpics(null); setPhase("planning"); }
              else setPhase("planMode");
            }}
          />
        </Panel>
      </Box>
    );
  }

  if (phase === "planning") {
    return (
      <Box flexDirection="column">
        <Spinner label={approvedEpics ? "Expanding the approved epics into tasks…" : "Breaking your idea into a plan…"} />
        <Text color={C.dim}>{"\n"}“{idea}”</Text>
      </Box>
    );
  }

  if (phase === "setCap") {
    const globalCap = getPrefs().budgetCapUSD;
    return (
      <Box flexDirection="column">
        <Panel title="Budget cap for this project">
          <Text color={C.textMuted}>The build halts if spend passes this. Leave blank to use the global default (${globalCap}).</Text>
          <Box marginTop={1}>
            <Text color={C.accent}>{"$ "}</Text>
            <TextInput
              value={capDraft}
              onChange={setCapDraft}
              onSubmit={() => {
                const v = capDraft.trim();
                const parsed = v === "" ? null : parseFloat(v);
                const cap = parsed != null && parsed > 0 ? parsed : null;
                if (capReturn === "projectActions" && selected) {
                  setProjectBudget(selected.dir, cap ?? undefined);
                  setProjectCap(cap);
                  reselect(selected.dir);
                  setPhase("projectActions");
                } else {
                  setProjectCap(cap);
                  setPhase("plan");
                }
              }}
            />
          </Box>
        </Panel>
      </Box>
    );
  }

  if (phase === "plan" && plan) {
    const prefs = getPrefs();
    const effCap = projectCap ?? prefs.budgetCapUSD;
    const overCap = plan.estCost > effCap;
    return (
      <Box flexDirection="column">
        <Text bold color={C.good}>✓ Plan ready</Text>
        {/* Roster (~10 rows) and the alternate-roster table are the first things to go: the
            decision menu below must stay whole. Overflowing the clipped frame makes Yoga
            render rows on top of each other. */}
        {termRows >= 32 && !showSidebar ? <Box marginTop={1}><Team /></Box> : null}
        <Box marginTop={1} gap={1} flexWrap="wrap">
          <Chip label={`${plan.tasks.length} tasks`} dotColor={C.accent} />
          <Chip label={`est $${plan.estCost.toFixed(2)}`} dotColor={overCap ? C.bad : C.good} active={overCap} />
          <Chip label={`cap $${effCap}${projectCap != null ? " · project" : ""}`} />
        </Box>
        <Text color={C.textSubtle}>
          {"  "}Runs {prefs.concurrency} at once · {targetWorkspace ? "edits this project's files" : "output to a fresh folder"} · {mode === "approval" ? "approval-gated" : "auto-run"}
        </Text>
        {overCap && <Text color={C.bad}>{"\n"}Estimate exceeds the ${effCap} cap — it may halt partway.</Text>}
        {(() => {
          const guessed = unconfirmedPrices(plan.registry);
          return guessed.length ? <Text color={C.warn}>Price unconfirmed for {guessed.join(", ")}: the estimate guesses it, the budget cap still counts what is really spent.</Text> : null;
        })()}
        {(() => {
          if (termRows < 30) return null;
          const rows = costMatrix(plan.tasks, plan.registry, providers, plan.lock);
          if (rows.length < 2) return null;
          return (
            <Box marginTop={1} flexDirection="column">
              <Text color={C.textMuted}>Same backlog, other rosters (change under Settings → Preferred provider):</Text>
              {rows.map((r) => (
                <Text key={r.label}>
                  {"  "}<Text color={r.current ? C.accent : C.text}>{r.current ? "▶ " : "  "}{r.label.padEnd(24)}</Text>
                  <Text color={r.current ? C.accent : C.dim}>${r.total.toFixed(2)}</Text>
                </Text>
              ))}
            </Box>
          );
        })()}
        <Box marginTop={1}>
          <Panel title="Ready?">
          <SelectInput
            items={[
              // When adding to an existing project, let the user just queue the
              // new tasks without building them right now.
              ...(scope === "change" && selected
                ? [{ label: `Add ${plan.tasks.length} task${plan.tasks.length === 1 ? "" : "s"} to the backlog (don't build yet)`, value: "backlog" }]
                : []),
              ...(mode === "approval"
                ? [
                    { label: `Open the board & approve (${plan.tasks.length}) →`, value: "board" },
                    { label: `Budget cap: $${effCap}`, value: "cap" },
                    { label: "Change idea", value: "idea" },
                    { label: "Switch to auto-run", value: "auto" },
                    { label: "Quit", value: "quit" },
                  ]
                : [
                    { label: `Plan the sprint on the board (${plan.tasks.length} in backlog) →`, value: "board" },
                    { label: `Build everything now  ($${plan.estCost.toFixed(2)})`, value: "build" },
                    { label: `Budget cap: $${effCap}`, value: "cap" },
                    { label: "Change idea", value: "idea" },
                    { label: "Switch to approval-gated", value: "approval" },
                    { label: "Quit", value: "quit" },
                  ]),
            ]}
            onSelect={(i) => {
              if (i.value === "backlog" && selected) {
                // Merge the new tasks into the project's backlog without building.
                // Give them clean sequential ids (T-03, T-04, …) so they read well.
                const existing = selected.state.tasks;
                const used = new Set(existing.map((t) => t.id));
                let n = 0;
                const nextId = () => {
                  let id: string;
                  do { id = `T-${String(++n).padStart(2, "0")}`; } while (used.has(id));
                  used.add(id);
                  return id;
                };
                const idMap = new Map<string, string>();
                const reided = plan.tasks.map((t) => {
                  const nid = nextId();
                  idMap.set(t.id, nid);
                  return { ...t, id: nid };
                });
                const merged = [
                  ...existing,
                  ...reided.map((t) => ({ ...t, dependsOn: (t.dependsOn ?? []).map((d) => idMap.get(d) ?? d) })),
                ];
                saveProjectTasks(selected.dir, merged);
                reselect(selected.dir);
                setFlash(`Added ${plan.tasks.length} task${plan.tasks.length === 1 ? "" : "s"} to the backlog.`);
                setPhase("kanban");
              }
              else if (i.value === "build") setPhase("building");
              else if (i.value === "board") setPhase("board");
              else if (i.value === "cap") { setCapReturn("plan"); setCapDraft(String(effCap)); setPhase("setCap"); }
              else if (i.value === "auto") setMode("auto");
              else if (i.value === "approval") setMode("approval");
              else if (i.value === "idea") {
                setIdea("");
                // A change build must go back to the change screen (keeps its
                // targetWorkspace + scope), not the fresh-build idea/stack path.
                setPhase(scope === "change" ? "change" : "idea");
              } else exit();
            }}
          />
          </Panel>
        </Box>
      </Box>
    );
  }

  if (phase === "board" && plan) {
    const commit = (newTasks: Task[]) => {
      const safe = newTasks.length ? newTasks : plan.tasks; // never build an empty board
      const { total } = estimateTasks(safe, plan.registry);
      setPlan({ ...plan, tasks: safe, estCost: total });
      setTasks(safe.map((t) => ({ id: t.id, capability: t.capability, status: "pending", title: t.title })));
      // In approval mode, approving on the board IS the go-ahead → build now.
      setPhase(mode === "approval" ? "building" : "plan");
    };
    return (
      <Box flexDirection="column" flexGrow={1}>
        {/* Non-card rows: status bar 1, header 1 + gap 1, board panes 3, details pane. */}
        <PlanBoard
          tasks={plan.tasks}
          maxPerCol={Math.max(3, termRows - 6 - DETAILS_ROWS)}
          onDone={(t) => { setBoardTyping(false); commit(t); }}
          onCancel={() => { setBoardTyping(false); setPhase("plan"); }}
          onBreakdown={(epic, current) => breakdownEpic(epic, current, providers, targetWorkspace)}
          onTyping={setBoardTyping}
        />
      </Box>
    );
  }

  if (phase === "building") {
    const running = tasks.filter((t) => t.status === "running").length;
    const allTasks = [...(plan?.tasks ?? []), ...extraTasks];
    const metaById = new Map(allTasks.map((t) => [t.id, { deps: t.dependsOn ?? [], epic: t.epic, notes: t.notes, difficulty: t.difficulty, acceptance: t.acceptance, priority: t.priority, labels: t.labels }]));
    const timeoutMs = getPrefs().taskTimeoutMin * 60_000;
    const board: BoardTask[] = tasks.map((t) => {
      const meta = metaById.get(t.id);
      const elapsedMs = t.status === "running" && t.startedAt ? now - t.startedAt : undefined;
      return {
        id: t.id,
        capability: t.capability,
        title: t.title,
        epic: meta?.epic,
        dependsOn: meta?.deps,
        notes: meta?.notes,
        acceptance: meta?.acceptance,
        priority: meta?.priority,
        labels: meta?.labels,
        difficulty: meta?.difficulty,
        status: t.status,
        cost: t.cost,
        verdict: t.verdict,
        assignee: t.model ? modelLabel(t.model) : undefined,
        elapsedSec: elapsedMs !== undefined ? Math.floor(elapsedMs / 1000) : undefined,
        stuck: elapsedMs !== undefined && isStuck(elapsedMs, t.capability, meta?.difficulty ?? "medium", t.model, timeoutMs),
      };
    });
    const slow = board.filter((b) => b.stuck).length;
    // The details pane needs ~10 rows: only on a tall terminal, and not while a prompt is open.
    const showDetails = termRows >= 30 && !gate && !steer;
    // The live pane takes the details pane's place and grows into half of what's left.
    const showLive = showDetails && liveView;
    const liveRows = Math.max(DETAILS_ROWS, Math.floor((termRows - 12) / 2));
    // Until you pick a card, the board follows the task that's running.
    const liveId = liveSel ?? board.find((b) => b.status === "running")?.id;
    return (
      <Box flexDirection="column">
        <Box>
          <Text color={C.info}><InkSpinner type="dots" /></Text>
          <Text bold>{"  "}{paused ? "Paused" : "Building"}</Text>
          <Text color={C.textSubtle}>{`     ${running} running`}</Text>
          {paused ? <Text color={C.warn}>{"  · running tasks finish, nothing new starts"}</Text> : null}
          {slow ? <Text color={C.warn}>{`  · ${slow} slow (over the usual time — the per-task timeout still applies)`}</Text> : null}
        </Box>
        {steer?.kind === "add" ? (
          <Box marginTop={1}>
            <Panel title="Add to the running build" borderColor={C.accent}>
              <Text>What should be added? The PM turns it into tasks (one PM call) that join the backlog.</Text>
              {steer.busy ? (
                <Text color={C.dim}><InkSpinner type="dots" /> Planning…</Text>
              ) : (
                <Box>
                  <Text color={C.accent}>{"› "}</Text>
                  <TextInput
                    value={steer.text}
                    onChange={(text) => setSteer({ kind: "add", text })}
                    onSubmit={() => {
                      const text = steer.text;
                      const request = text.trim();
                      if (!request || !control) return;
                      setSteer({ kind: "add", text, busy: true });
                      planExtraTasks(request, allTasks, providers, targetWorkspace)
                        .then((extra) => {
                          if (!extra.length) return setSteer({ kind: "add", text, error: "The PM found nothing new to add." });
                          control.inject(extra);
                          setSteer(null);
                        })
                        .catch((e) => setSteer({ kind: "add", text, error: e instanceof Error ? e.message : String(e) }));
                    }}
                  />
                </Box>
              )}
              {steer.error ? <Text color={C.bad}>{steer.error}</Text> : null}
              <Text color={C.dim}>Enter to add · Esc to cancel</Text>
            </Panel>
          </Box>
        ) : null}
        {steer?.kind === "remove" ? (
          <Box marginTop={1}>
            <Panel title="Remove a task that has not started" borderColor={C.accent}>
              {tasks.some((t) => t.status === "pending") ? (
                <SelectInput
                  items={[
                    ...tasks.filter((t) => t.status === "pending").map((t) => ({ label: `${t.id}  ${t.title}`, value: t.id })),
                    { label: "Cancel", value: "" },
                  ]}
                  onSelect={(i) => {
                    if (i.value && control) control.remove(i.value);
                    setSteer(null);
                  }}
                />
              ) : (
                <Text color={C.dim}>Nothing is waiting to start. Esc to close.</Text>
              )}
            </Panel>
          </Box>
        ) : null}
        {gate ? (
          <Box marginTop={1}>
            <Panel title="Review gate — design done" borderColor={C.accent}>
              <Text>Design is complete. Approve to start development, or stop here.</Text>
              <Text color={C.dim}>Spent so far: ${spent.toFixed(2)}. Open the files to review before deciding.</Text>
              <Box marginTop={1}>
                <SelectInput
                  items={[
                    { label: "Approve — start development", value: "continue" },
                    { label: "Stop here", value: "stop" },
                  ]}
                  onSelect={(i) => {
                    gate.resolve(i.value as "continue" | "stop");
                    setGate(null);
                  }}
                />
              </Box>
            </Panel>
          </Box>
        ) : null}
        <Box marginTop={1} flexDirection="column">
          {/* Reserve every row the screen actually spends, or the board asks for more cards
              than fit, the clipped frame squeezes them and two cards land on one line (a
              card's tail survived as "…pagerm"). Non-card rows: status bar 1, header 1 +
              gap 1, board pane border + title bar 3, gap + budget bar 2 = 8; plus the
              standup line and any open prompt. */}
          <TaskBoard
            tasks={board}
            selectedId={liveId}
            onSelect={setLiveSel}
            showDetails={showDetails && !showLive}
            wip={targetWorkspace && selected?.dir === targetWorkspace ? selected.state.wip : undefined}
            hints="v live · p pause · a add · r remove · x stop"
            navDisabled={!!(gate || steer)}
            maxPerCol={Math.max(1, termRows - 8 - (termRows >= 30 ? 2 : 0) - (gate || steer ? 9 : 0) - (showLive ? liveRows : showDetails ? DETAILS_ROWS : 0))}
          />
          {showLive ? (
            <LivePane
              task={board.find((b) => b.id === liveId)}
              feed={liveId ? liveFeeds.current.get(liveId) : undefined}
              height={liveRows}
              width={termCols}
              images={inlineImagesSupported()}
            />
          ) : null}
        </Box>
        {termRows >= 30 ? (
          <Box marginTop={1}>
            <Standup tasks={board} spent={spent} />
          </Box>
        ) : null}
        {(() => {
          const prefs = getPrefs();
          const cap = projectCap ?? prefs.budgetCapUSD;
          const pct = prefs.budgetAlertPct;
          const alerting = spent >= cap * (pct / 100) && spent < cap;
          return (
            <Box marginTop={1} flexDirection="column">
              <BudgetBar spent={spent} cap={cap} />
              {alerting ? (
                <Text color={C.warn}>⚠ {Math.round((spent / cap) * 100)}% of the ${cap} cap spent — nearing the limit.</Text>
              ) : null}
              {board.some((t) => t.verdict === "PASS*") ? (
                <Text color={C.warn}>⚠ Tester could not run the app (no headless Chromium) — PASS* verdicts are code-reading only. {CHROMIUM_INSTALL_HINT}.</Text>
              ) : null}
            </Box>
          );
        })()}
      </Box>
    );
  }

  if (phase === "done" && buildResult) {
    return (
      <Box flexDirection="column">
        <Text bold color={buildResult.halted ? C.warn : C.good}>
          {buildResult.halted ? `⚠ Build halted (${buildResult.haltReason ?? "budget cap"})` : "✓ Build complete"}
        </Text>
        {tasks.some((t) => t.verdict === "PASS*") ? (
          <Text color={C.warn}>⚠ Tests marked PASS* were never executed in a browser — {CHROMIUM_INSTALL_HINT}.</Text>
        ) : null}
        {/* The standup chips repeat what the Result panel says; drop them rather than let the
            screen overflow and have Yoga merge the action rows. */}
        {termRows >= 30 ? (
          <Box marginTop={1}>
            <Standup
              tasks={tasks.map((t) => ({ id: t.id, capability: t.capability, title: t.title, status: t.status, cost: t.cost, verdict: t.verdict }))}
              spent={spent}
            />
          </Box>
        ) : null}
        <Box marginTop={1}>
          <Panel title="Result" focused={false}>
            <Box columnGap={3} flexWrap="wrap" marginBottom={1}>
              <Chip label={`$${spent.toFixed(2)} total`} dotColor={C.accent} />
              <Chip label={`${buildResult.files.length} file${buildResult.files.length === 1 ? "" : "s"}`} dotColor={C.good} />
            </Box>
            <Text color={C.textSubtle} wrap="truncate-end">Location: {buildResult.workspace}</Text>
            {buildResult.halted && <Text color={C.textMuted}>Choose “Resume build” from your projects to continue.</Text>}
            {buildResult.branch && <Text color={C.textMuted}>Built on branch {buildResult.branch} — open a pull request below.</Text>}
            {flash ? <Text color={flash.startsWith("Pull request") ? C.good : C.bad}>{flash}</Text> : null}
          </Panel>
        </Box>
        <Box marginTop={1}>
          <SelectInput
            items={[
              ...(buildResult.files.some((f) => f.endsWith(".html")) ? [{ label: "Open in browser", value: "open" }] : []),
              ...(buildResult.branch ? [{ label: `Open a pull request (${buildResult.branch})`, value: "pr" }] : []),
              { label: "Add to backlog (describe it, the PM plans it)", value: "change" },
              { label: "Add a file / image", value: "asset" },
              { label: "New build", value: "new" },
              { label: "Home", value: "home" },
              { label: "Quit", value: "quit" },
            ]}
            onSelect={(i) => {
              if (i.value === "open") openInBrowser(mainFileOf(buildResult.workspace));
              else if (i.value === "pr") {
                const st = loadState(join(buildResult.workspace, "build-state.json"));
                const r = st ? openPullRequest(buildResult.workspace, `Projectinator: ${idea.slice(0, 60)}`, prBody(st, plan?.tasks.map((t) => t.id) ?? [])) : { ok: false as const, error: "No project data." };
                setFlash(r.ok ? `Pull request → ${r.url}` : r.error);
              }
              else if (i.value === "asset") {
                setTargetWorkspace(buildResult.workspace);
                setAssetPath("");
                setAssetMsg(null);
                setAssetReturn("done");
                setPhase("addAsset");
              } else if (i.value === "change") {
                setTargetWorkspace(buildResult.workspace);
                setSeed(undefined);
                setIdea("");
                setScope("change");
                setPhase("change");
              } else if (i.value === "new") {
                resetBuildContext();
                setScope("full");
                setPhase("idea");
              } else if (i.value === "home") {
                resetBuildContext();
                setPhase("home");
              } else exit();
            }}
          />
        </Box>
      </Box>
    );
  }

  if (phase === "error") {
    return (
      <Box flexDirection="column">
        <Text color={C.bad}>Something went wrong:</Text>
        <Text color={C.dim}>{"  "}{error}</Text>
        <Box marginTop={1}>
          <SelectInput
            items={[
              { label: "Try again", value: "retry" },
              { label: "Home", value: "home" },
              { label: "Quit", value: "quit" },
            ]}
            onSelect={(i) => {
              if (i.value === "retry") setPhase(scope === "change" ? "change" : "idea");
              else if (i.value === "home") {
                resetBuildContext();
                setScope("full");
                setPhase("home");
              } else exit();
            }}
          />
        </Box>
      </Box>
    );
  }

  return (
    <Box>
      <Spinner label="Loading…" />
    </Box>
  );

  };

  const dialogCols = Math.min(termCols - 6, 104) - 6; // dialog border + padding
  return (
    <AppFrame
      projectName={selected?.idea}
      phase={phase}
      pagePhase={pagePhase}
      pageProject={PROJECT_PAGES[pagePhase] ? selected?.idea : undefined}
      notices={[
        ...(toast ? [toast] : []),
        ...(release ? [`v${release.version} available: U`] : []),
        ...(upgrades.length === 1 ? [`${modelLabel(upgrades[0]!.to.id)} available: M`] : upgrades.length > 1 ? [`${upgrades.length} newer models: M`] : []),
      ]}
      sidebar={showSidebar ? <Sidebar groups={navGroups} focused={sidebarFocused} onSelect={navigate} upgradable={upgrades.map((u) => u.from)} /> : undefined}
      sidebarFocused={sidebarFocused}
      sidebarHidden={sidebarFits && sidebarHidden}
      live={phase === "building" ? { spent, cap: projectCap ?? getPrefs().budgetCapUSD, runs: runCosts } : undefined}
      dialog={quitOpen ? <Quit building={phase === "building"} /> : helpOpen ? <Help /> : isDialog ? renderScreen(phase, termRows - 6, dialogCols) : undefined}
    >
      {/* Beside the sidebar the page sits in a pane: 3 rows of border + title bar, and the
          sidebar, gaps, pane border and padding off the width. */}
      {showSidebar
        ? renderScreen(pagePhase, termRows - 3, termCols - SIDEBAR_WIDTH - 7)
        : renderScreen(pagePhase, termRows, termCols)}
    </AppFrame>
  );
}
