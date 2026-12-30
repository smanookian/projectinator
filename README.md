<p align="center">
  <img src="https://raw.githubusercontent.com/smanookian/projectinator/main/docs/logo.svg" alt="Projectinator" width="112" />
</p>

# Projectinator

[![npm](https://img.shields.io/npm/v/projectinator.svg?color=e0a72d&label=npm)](https://www.npmjs.com/package/projectinator)
![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![node](https://img.shields.io/badge/node-%E2%89%A522.19-brightgreen.svg)
![tests: 351 passing](https://img.shields.io/badge/tests-351%20passing-brightgreen.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6.svg)
![built on Pi](https://img.shields.io/badge/built%20on-Pi%20agent%20harness-e0a72d.svg)

**You're the PM. Your dev team is a roster of AI models.** Hand Projectinator an idea; a
project-manager model breaks it into a Scrum backlog, and each task is dispatched to the
model that's best — and cheapest — for that exact job (planning, design, code, test). You
watch it happen from a terminal cockpit: a live board, budget bar, and a standup.

<p align="center">
  <img src="https://raw.githubusercontent.com/smanookian/projectinator/main/docs/cockpit.svg" alt="Projectinator — a project's board with the selected card's details, the sidebar with your projects and team" width="860" />
</p>

Built on the [Pi](https://pi.dev) agent harness (Node/TypeScript). Bring your own API key.

**Install & run** (Node ≥ 22.19):

```bash
npx projectinator                 # run without installing
# or
npm install -g projectinator      # then just: projectinator
```

`projectinator --help` / `--version` work without opening the app; `projectinator doctor` checks your setup.

**Updates:** at the first start Projectinator asks whether it may check npm once a day. When a new
version is out, press `U`: it shows what's new, installs it and restarts. Or run
`projectinator update`. When a newer version of a model your team runs comes out (say Claude Opus
5 → 5.5), the status bar says so; `M` switches the roles over, or `b` tries both on one task
first. Settings → "When a newer model is out" can switch by itself or stay quiet instead, and a
role can be kept on its exact model (Settings → Model assignments). A project keeps the team it
started with; its menu offers "Use today's team" when that differs.

> **It's a CLI, not a library.** `npm install projectinator` (without `-g`) only drops it into a
> project's `node_modules` — it won't create a runnable command. Use `npx projectinator` or
> `npm install -g projectinator`. (If `-g` installs but the command isn't found, npm's global
> bin dir isn't on your `PATH` — run `npm prefix -g` to locate it, or just use `npx`.)

Then, inside the app: **Settings → API keys** and paste an Anthropic, OpenAI, Gemini, or OpenRouter key
(stored under `~/.projectinator`, never in the repo). Or point **Settings → Local models** at an
Ollama / LM Studio server for free, private runs. That's it — pick **New build** and go.

<details>
<summary>Docker instead</summary>

```sh
# Docker — Chromium + git included; keys/prefs/builds on the /data volume
docker build -t projectinator https://github.com/smanookian/projectinator.git
docker run -it --rm -e OPENROUTER_API_KEY -v projectinator-home:/data projectinator
```

There's no Homebrew formula. Projectinator's dependency tree contains prebuilt, code-signed
native binaries (the coding agent's clipboard addon, Playwright), and Homebrew rewrites the
dylib ID of every Mach-O file it installs — which invalidates the signature and fails on Apple
Silicon. `npm install -g` handles them correctly.
</details>

<details>
<summary>Run from source instead</summary>

```bash
git clone https://github.com/smanookian/projectinator && cd projectinator
npm install
npm start
```
</details>

> **Optional:** [GitHub CLI](https://cli.github.com) (`gh auth login`) enables Publish / pull requests / issues.
> `npx playwright install chromium` lets the tester actually run web apps in a
> headless browser and enables live preview. Without it the tester can only read the code —
> such passes show as **PASS\*** with a warning. Everything else works without it.

> Projectinator spends **your** API money. Every screen shows the running cost; you set a
> budget cap and it halts before crossing it. A tiny landing page is cents; a full app is
> usually a dollar or two.

---

## A quick tour

<p align="center">
  <img src="https://raw.githubusercontent.com/smanookian/projectinator/main/docs/tour.svg" alt="Projectinator — home, a project's board, Settings as a dialog, and the key list" width="860" />
</p>

Four real screens, captured from the running app: home with the sidebar, a project's board with
the selected card's details underneath, Settings floating over it, and `?` — every key in one place.

## What it does

Type an idea → it plans → you approve → it builds, tests, and hands you working files.

- **Best model per role.** Roles bind to a *capability + tier*, never a model name. A
  swappable registry maps capabilities to models — new frontier model next month, edit one
  place, every route updates. Run a **bake-off** to pick empirically.
- **A real pipeline.** PM decomposes → Designer specs → Developer writes files → **Reviewer**
  (cheap, read-only) checks the wiring → Tester **runs the app headless and catches real
  bugs** → feedback loop re-runs the dev **one model tier up** on failure.
- **Multi-file apps.** Vanilla HTML/CSS/JS, **React (CDN, no build)**, **Vite + React/TypeScript**
  (the tester builds it and tests `dist/`), or a **Node server** (started on a free port and tested live).
- **The cockpit.** A polished terminal UI: editable board, Kanban, standup, per-task cost,
  live budget bar, desktop notification and optional webhook when done.
- **Honest cost.** Live spend tracking (while a build runs, the status bar shows its spend, the
  share of the cap and a sparkline of what each run cost), per-project budget cap + an alert before the cap,
  **per-task timeout and cost ceiling**, and predicted-vs-actual reporting that sharpens
  itself over real runs.

### What that produces, concretely

Two real builds, unedited, committed in [`examples/`](examples/) — same command, no hand-fixing:

| build | tasks | cost | result |
|---|---|---|---|
| [Markdown scratchpad](examples/markdown-scratchpad/) | 11 | **$2.46** | live preview, localStorage persistence, selection-wrapping toolbar, word/char count, copy button |
| [Multi-page site](examples/multi-page-site/) | 10 | **$1.77** | 4 linked pages, per-page CSS, a form and a pricing table — built in **parallel git worktrees**, 3 merge conflicts auto-recovered |

Both finished with the Tester's `runtimeChecked: true` — it opened the app in headless Chromium
rather than just reading the code — and both were then driven by hand in a browser to confirm
every feature the idea asked for. Each opens by double-clicking `index.html`; no server, no build.

## Highlights

| | |
|---|---|
| 🧠 **PM intake** | Vague request? The PM asks 2–4 clarifying questions (with pickable options) before planning. Specific requests skip straight through. |
| 🏛 **Deep plan (council)** | Opt-in: architect + product + risk leads propose epics in parallel, a synthesizer merges them, you approve, then they expand into the backlog. |
| 🆚 **Model bake-off** | Run one task across models, an LLM judge scores the outputs, compare cost/latency/quality — save the winner to the registry. |
| 🔍 **Reviewer** | A cheap read-only model checks each code task's wiring (missing files, unresolved script/link tags, undefined functions, ES modules on a static site) before the Tester spends a browser run. Fails feed the same Developer fix loop. |
| 🧪 **Real test execution** | The tester loads the built app in headless Chromium and fails on JS/console errors — not just by reading the code. Without Chromium, passes are marked **PASS\*** so you know the app was never run. |
| 👁 **Live preview** | Local server + auto-reload; ES modules and fetch resolve like production. |
| 🚀 **Deploy** | One click to Cloudflare Pages, Vercel, or Netlify (their CLI + your login). |
| 📤 **Export** | Backlog → Markdown, CSV, **Jira** CSV, **Trello** CSV. |
| 📜 **Git per build** | The workspace is a git repo; one commit per task. History view with **per-commit diffs** + **undo a task**. **Transcripts**: read what every role said on every run. |
| 📊 **Analytics** | Retro (with optional AI narrative), burndown, cost by epic/model, and estimate accuracy that self-calibrates from real runs. |
| 💾 **Templates** | Save a project's brief as a reusable template; import/share as a file. |
| ⛔ **Task limits** | Per-task timeout and cost ceiling (Settings → Preferences). A runaway task is aborted, billed for what it spent, and the build halts — resumable. |
| ✎ **Task notes** | Annotate any task on the board (`n`). Yours only — never sent to a model; included in exports. |
| ✅ **Done when, priority, labels** | Each card can carry acceptance criteria (`w`), a MoSCoW priority (`p`) and labels (`#`). The PM writes criteria and a priority for the tasks it plans. A task's role builds to its criteria, and the Tester and Reviewer check every criterion of the work they cover; an unmet one is a bug. Must-haves build first among tasks that are ready; a "won't" task, and anything that waits on it, stays on the board unbuilt. All three go into the exports (Markdown, CSV, Jira, Trello, GitHub issues), and the board filter finds them. |
| 📺 **Work behind a card** | While a build runs, the pane under the board shows what the selected card's role is saying and doing, as it happens: its text, each file it writes, each command it runs. For the Tester, the newest screenshot of the app is drawn right there in kitty and Ghostty (elsewhere `o` opens it). `v` switches to the card's details. |
| 📥 **Import a folder** | Bring an existing site or prototype in as a project; the PM plans changes against its real files. |
| 🔌 **MCP server** | `projectinator mcp` — other agents plan, build, watch and steer through six tools. |
| ⚔️ **Bake-off** | One task across your whole roster (cross-provider + local). Code bake-offs are scored by the real Tester; ★ quality/$ frontier. |
| 🔭 **Auto-scout** | `projectinator scout`: live price drift, new models from routed vendors, proposed registry diff — human applies. |
| 🎨 **Themes & layout** | Same look as [Musinator](https://github.com/smanookian/musinator): a sidebar with your projects and pages (`tab` to focus it, on terminals ≥110 columns), bordered panes with title bars, `→` selection, floating dialogs for Settings and the new-build wizard, one status bar. 22 themes (Catppuccin, Tokyo Night, Rosé Pine, Gruvbox, Nord…) plus **Match Omarchy**, which follows your Omarchy theme live. Every theme passes a contrast check. Nerd Font role icons with an ASCII fallback. Settings → Appearance. |
| 🏃 **Sprints** | Each run is a sprint: planned/done/retries/cost/time per sprint, velocity, per-sprint burndown. |
| 🔮 **Reports** | Forecast (time left, finish time, cost to come, each with an 80% range learned from the project, and the chance of crossing the cap), burn-up with a scope line, cost by epic, role and model with rework, quality (failed tests and reviews, bugs, fix rounds, escalations, which model's code was right first time), cycle time (median and 85th percentile per task), the critical path (the dependency chain that sets the finish, which task holds it up, and how long every other task can slip) and cumulative flow (how many tasks sat in Backlog, Ready, In progress and Done over the build, and where work piled up). |
| 🚦 **WIP limits & epic colours** | `W` on a board sets a limit for the selected card's column; a column over its limit turns warning-coloured, and the In progress limit also caps how many of the project's tasks run at once. Each epic gets a colour, shown as a strip on its cards and in the details pane. |
| ☕ **Standup** | What happened since you last looked at a project (tasks done, failed runs, spend, what each role did), what's blocking it (a stopped build, failed tasks and what waits on them, many fix rounds, the budget cap) and what can start next, the task that holds up the finish first. The Overview shows a one-line summary when something ran since your last visit. |
| ⌨️ **Command palette** | `Ctrl-K` or `:` searches everything you can do (go somewhere, open a project, any project action). `/` on a board filters the cards. |
| ↩️ **Undo & messages** | No "are you sure?": deleting a card or a project happens at once, and `u` brings it back. A deleted project stays in the trash for 7 days. `L` shows every message the app gave you this session. |
| 📑 **Status reports** | Export a status report to present or send: PDF, Word or PowerPoint, with your logo, the sections you pick and your own notes. |
| 🪜 **Escalation ladder** | Fix rounds (tier-bumped) → Designer re-spec → PM splits the task. Each rung once; caps apply. |
| 🎛 **Steer mid-build** | `p` pause/resume · `a` add work (PM plans it into the backlog) · `r` remove an unstarted task · `x` stop after running tasks. |
| ⚡ **Parallel code** | Opt-in: independent code tasks build at once in git worktrees, merged back per task; a conflict costs one serial re-run. |
| 🖥 **Local models** | Ollama, LM Studio or vLLM as a provider — $0, no key. Best on the Reviewer/Tester slots; the PM's structured tool calls need a strong model. |
| 📦 **Share** | Zip a build's files (tar.gz where `zip` is absent) from the project menu. |
| 🛡 **Safe by default** | Builds run real shell commands on your machine. Safe mode refuses what a build never needs — deleting outside its own folder, reading `~/.ssh` or your API keys, `sudo`, `curl \| sh`, `git push` — and explains the refusal so the model routes around it. Switch to `Auto` to lift the guard. It is a guard, not a sandbox. |
| 🐙 **GitHub** | Publish a build as a repo, open a pull request for each change, export the backlog as issues — through your own `gh` login. Imported repos only ever get a branch + PR, never a push to main. |

## How it works

```
idea
 └─ stack?      pick platform + framework (or a saved default)
 └─ intake?     PM asks clarifying questions if the request is vague
 └─ plan mode?  Quick (one PM) or Deep (planning council → approve epics)
 └─ decompose   → a routed, epic-tagged backlog with a cost estimate
 └─ build       toposort deps · design → code → review → test · Reviewer/Tester→Dev feedback loop (dev retries one tier up)
 └─ done        working files + retro + deploy/export/preview
```

Each task runs on a real Pi session; Pi reports its own token usage and dollar cost, so
"actual" cost is authoritative. Estimates live in code (models are bad at guessing their own
token use) and **self-calibrate** from measured runs.

## Examples

Real, unedited output from full builds, kept in [`examples/`](examples/). Each was produced by
one sentence and shipped exactly as the roles wrote it:

- **[Markdown scratchpad](examples/markdown-scratchpad/)** — 11 tasks, **$2.46**. Live preview,
  `localStorage` persistence across a reload, a toolbar that wraps the selected text, live
  word/char count, copy-as-markdown. Hand-written markdown parser, because a `static` build has
  to run from `file://`.
- **[Multi-page site](examples/multi-page-site/)** — 10 tasks, **$1.77**, built with
  **parallel code tasks** in git worktrees. Three merges conflicted and all three recovered with
  a serial rebuild — the artifact for what happens when parallel work collides.
- **[Tip calculator](examples/tip-calculator/)** — PM → design → 3× code → test, $0.46,
  tester PASS. Three separate files (`index.html`, `styles.css`, `app.js`) that run on
  double-click (`file://`) *and* over http — the regression artifact for the
  ["runs on double-click" guarantee](#good-to-know).

## CLI (same engine, for scripting/CI)

Everything below uses the same workspace as the cockpit, so headless builds show up in the app.

```bash
projectinator doctor                                  # Node, keys, Chromium, Pi catalog, git
projectinator build "a tip calculator" --dry-run      # plan + estimate only (one PM call)
projectinator build "a tip calculator" --yes          # build without the confirmation prompt
projectinator build "…" --json --budget 2 --provider anthropic   # NDJSON events; cap; lock provider
projectinator build "…" --task-cap 0.5 --task-timeout 5           # per-task limits (USD / minutes)
projectinator build "…" --stack vite                             # Vite + React + TS instead of static
projectinator build "…" --stack python                           # FastAPI/Flask server in its own venv
projectinator build "…" --parallel-code --concurrency 4          # code tasks in parallel worktrees
projectinator projects                                # past builds, status, cost
projectinator scout                                             # price drift + new models + proposed diff
projectinator mcp                                               # MCP server on stdio (plan/build/status/steer)
projectinator models                                  # the roster as it will run, with prices
projectinator update      # upgrade to the latest published version
```

Exit codes: `0` ok · `1` environment problem · `2` bad usage · `3` build halted (resume it in the app).

<details>
<summary>Developer scripts (from a clone)</summary>

```bash
npm start                                         # the cockpit
npm run build -- --live --mini                    # fixed 4-task build, cheap end-to-end proof (~$0.10)
npm run build -- --live --mini --resume           # resume a halted run
npm run bakeoff -- --capability design "Design a pricing page"   # model bake-off
npm test                                          # 351 tests
npm run typecheck
```
</details>

## Configuration & data

- **Keys** are stored at `~/.projectinator/config.json` (chmod 0600) — never in the repo.
- **Settings** (in the app): API keys, preferred provider, default workflow, default stack,
  model assignments (incl. the Reviewer), budget cap + alert %, per-task timeout + cost cap,
  estimate accuracy.
- **User data** lives under `~/.projectinator/` (config, calibration, templates, exports).
  Each build gets its own git-versioned workspace folder (one commit per finished task).

## Good to know

- **It spends your API money.** The cost tracking is honest; keep it visible.
- **Web-login is experimental and parked.** Driving your paid ChatGPT/Claude/Gemini *web*
  subscriptions violates those providers' ToS and risks your account — vendors actively
  enforce this. It is hidden behind `PROJECTINATOR_WEB=1` and should stay that way. Use the
  API-key path.
- **Static is the default** (runs by opening `index.html`). Vite builds run `npm ci` on your
  machine with package scripts blocked (opt-in per project). Node servers are started on a free
  port and tested live; deploy for them isn't wired (they need a server host). Mobile/desktop toolchains are future work.

## License

MIT — see [LICENSE](LICENSE). © 2026 Stepan Manookian.

## Roadmap

See [`ROADMAP.md`](./ROADMAP.md) — what is next and where help is welcome. Internal architecture + how-to: [`docs/INTERNAL.md`](./docs/INTERNAL.md).
