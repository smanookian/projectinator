// Live build cost in the status bar, and empty states that point at the next step.

import React from "react";
import { render } from "ink-testing-library";
import { describe, it, expect } from "vitest";
import { sparkline } from "../src/tui/sparkline.js";
import { StatusBar } from "../src/tui/Frame.js";
import { TaskBoard } from "../src/tui/TaskBoard.js";

describe("sparkline", () => {
  it("scales to the largest run and keeps the latest ones", () => {
    expect(sparkline([0.1, 0.2, 0.4], 12)).toBe("▃▅█");
    expect(sparkline([9, 0.1, 0.2, 0.4], 3)).toBe("▃▅█"); // the old expensive run scrolled off
  });

  it("free runs still show as the lowest step", () => {
    expect(sparkline([0, 0], 5)).toBe("▁▁");
    expect(sparkline([], 5)).toBe("");
  });
});

describe("status bar while building", () => {
  it("shows the build's spend, its share of the cap and the per-run sparkline", () => {
    const { lastFrame } = render(<StatusBar phase="building" live={{ spent: 1.25, cap: 5, runs: [0.25, 0.5, 0.5] }} />);
    expect(lastFrame()).toContain("$1.25 of $5 · 25% ▅██");
  });

  it("without a build it keeps the session cost and no share", () => {
    const { lastFrame } = render(<StatusBar phase="home" />);
    expect(lastFrame()).not.toContain("%");
  });
});

describe("empty board", () => {
  it("the details pane says how to add the first card", () => {
    const { lastFrame } = render(
      <TaskBoard tasks={[]} selectedId={undefined} onSelect={() => {}} maxPerCol={3} empty="No tasks yet. a adds a card here." />,
    );
    expect(lastFrame()).toContain("No tasks yet. a adds a card here.");
  });
});
