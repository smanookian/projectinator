// The export dialog: ticks and typed fields are saved on the project as they change (the dialog
// unmounts under the quit and help overlays and comes back from disk), and a field owns the
// keyboard while it's being typed in.

import React from "react";
import { render } from "ink-testing-library";
import { describe, it, expect, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ExportReport } from "../src/tui/ExportReport.js";
import { reportSettings } from "../src/report/export.js";

const DOWN = "\u001b[B", ENTER = "\r", ESC = "\u001b";
const tick = (ms = 60) => new Promise((r) => setTimeout(r, ms));

const tmp = mkdtempSync(join(tmpdir(), "export-dialog-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("export dialog", () => {
  it("saves each change on the project, and a field holds the keys while typing", async () => {
    const dir = join(tmp, "p");
    mkdirSync(dir);
    writeFileSync(join(dir, "build-state.json"), JSON.stringify({
      id: "p", idea: "A recipe box", status: "running", totalCost: 0, outcomes: [],
      tasks: [{ id: "T-01", title: "Store", capability: "code", difficulty: "low", estTokens: { input: 1, output: 1 } }],
    }));
    const typing: boolean[] = [];
    let closed = false;
    const r = render(<ExportReport dir={dir} maxRows={40} onTyping={(v) => typing.push(v)} onExit={() => { closed = true; }} />);
    await tick(150);
    const key = async (s: string) => { r.stdin.write(s); await tick(); };

    await key(DOWN); // PDF → Word
    await key(" ");
    expect(reportSettings(dir).formats).toEqual(["pdf", "docx"]);

    // Down to "Prepared for": PowerPoint, the 9 sections, status, title, project name, prepared by, prepared for.
    for (let i = 0; i < 15; i++) await key(DOWN);
    expect(r.lastFrame()).toMatch(/→ Prepared for/);
    await key(ENTER);
    expect(typing.at(-1)).toBe(true);
    await key("Acme");
    await key(ENTER);
    expect(typing.at(-1)).toBe(false);
    expect(reportSettings(dir).fields.preparedFor).toBe("Acme");

    // Esc while typing cancels the edit, not the dialog.
    await key(ENTER);
    await key(" Co");
    await key(ESC);
    expect(closed).toBe(false);
    expect(reportSettings(dir).fields.preparedFor).toBe("Acme");

    await key(ESC);
    expect(closed).toBe(true);
    r.unmount();
  });
});
