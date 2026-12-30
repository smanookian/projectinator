// What happens when a newer model is out: ask / switch automatically / never, roles kept on their
// exact model, projects keeping the team they started with, and unconfirmed prices.
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Model } from "../src/types.js";

const priced = (id: string, input: number): Model => ({ id, provider: "anthropic", name: id, contextWindow: 1, cost: { input, output: input * 5, cacheRead: 0, cacheWrite: 0 } });
// Opus 5.5 is out and priced; Sonnet 5.5 is listed without a price (Pi has none yet).
const CATALOG = [priced("claude-opus-5-5", 4), { ...priced("claude-sonnet-5-5", 0), priceUnconfirmed: true }];
vi.mock("../src/pi-catalog.js", () => ({
  piCatalog: (p: string) => (p === "anthropic" ? CATALOG : []),
  findPiModel: (id: string) => CATALOG.find((m) => m.id === id),
  warmPiCatalog: async () => CATALOG,
}));

const { availableUpgrades, autoUpgrade, effectiveRoster, setRoleModel, projectRegistry, teamChanges, unconfirmedPrices, chooseRegistry } = await import("../src/tui/engine.js");
const { loadConfig, saveConfig, setNewModelsMode, setRolePinned } = await import("../src/tui/config.js");

const modelOf = (label: string) => effectiveRoster().find((r) => r.label === label)?.model;

beforeEach(() => {
  process.env.ANTHROPIC_API_KEY = "sk-test"; // one provider: the Anthropic team
  delete process.env.OPENROUTER_API_KEY;
  saveConfig({ keys: {} });
});

describe("newer models", () => {
  it("asks by default: offers the priced newer version for every role that follows it", () => {
    const ups = availableUpgrades();
    expect(ups.map((u) => [u.from, u.to.id])).toEqual([["claude-opus-5", "claude-opus-5-5"]]);
    expect(ups[0]!.roles).toEqual(["Designer", "Developer", "Runner / ops"]);
    expect(autoUpgrade()).toEqual([]); // asking never switches by itself
    expect(modelOf("Developer")).toBe("claude-opus-5");
  });

  it("never offers a model whose price is unconfirmed", () => {
    expect(availableUpgrades().some((u) => u.to.id === "claude-sonnet-5-5")).toBe(false);
  });

  it("'never' stays quiet", () => {
    setNewModelsMode("never");
    expect(availableUpgrades()).toEqual([]);
    expect(autoUpgrade()).toEqual([]);
  });

  it("'switch automatically' moves the following roles and leaves kept ones alone", () => {
    setNewModelsMode("auto");
    setRolePinned("code", true);
    const switched = autoUpgrade();
    expect(switched.map((u) => u.roles)).toEqual([["Designer", "Runner / ops"]]);
    expect(modelOf("Designer")).toBe("claude-opus-5-5");
    expect(modelOf("Developer")).toBe("claude-opus-5"); // kept
    expect(availableUpgrades()).toEqual([]); // nothing left to offer, and the kept role isn't nagged
  });

  it("a model picked by hand keeps its role on it, even after a switch of the same model", () => {
    setRoleModel("code", "high", "claude-opus-5");
    expect(loadConfig().pinnedRoles).toEqual(["code"]);
    setNewModelsMode("auto");
    autoUpgrade();
    expect(modelOf("Developer")).toBe("claude-opus-5");
    expect(modelOf("Designer")).toBe("claude-opus-5-5");
  });
});

describe("a project keeps its team", () => {
  it("builds with the saved team and lists what today's team changes", () => {
    const saved = chooseRegistry(["anthropic"]).registry; // the team at its first build
    setNewModelsMode("auto");
    autoUpgrade();
    const state = { id: "p", tasks: [], outcomes: [], totalCost: 0, status: "halted" as const, registry: saved };
    expect(projectRegistry(state, ["anthropic"])).toBe(saved);
    expect(teamChanges(state).map((c) => [c.label, c.from, c.to])).toEqual([
      ["Designer", "claude-opus-5", "claude-opus-5-5"],
      ["Developer", "claude-opus-5", "claude-opus-5-5"],
      ["Runner / ops", "claude-opus-5", "claude-opus-5-5"],
    ]);
  });

  it("falls back to today's team when a provider it needs is no longer connected", () => {
    const saved = chooseRegistry(["anthropic"]).registry;
    delete process.env.ANTHROPIC_API_KEY;
    process.env.OPENROUTER_API_KEY = "sk-or-test";
    const state = { id: "p", tasks: [], outcomes: [], totalCost: 0, status: "halted" as const, registry: saved };
    const used = projectRegistry(state, ["openrouter"]);
    expect(used).not.toBe(saved);
    expect(used.every((e) => e.byBackend.api.provider === "openrouter")).toBe(true);
  });

  it("projects from before teams were saved build with today's team", () => {
    const state = { id: "p", tasks: [], outcomes: [], totalCost: 0, status: "halted" as const };
    expect(projectRegistry(state, ["anthropic"])).toEqual(chooseRegistry(["anthropic"]).registry);
    expect(teamChanges(state)).toEqual([]);
  });
});

describe("unconfirmed prices", () => {
  it("flags models no catalog prices", () => {
    const reg = chooseRegistry(["anthropic"]).registry;
    expect(unconfirmedPrices(reg)).toEqual([]);
    const guessed = reg.map((e) => ({ ...e, byBackend: { web: e.byBackend.web, api: { provider: "openrouter" as const, model: "someone/unknown-model-9" } } }));
    expect(unconfirmedPrices(guessed)).toEqual(["Unknown Model 9 (OpenRouter)"]);
    expect(unconfirmedPrices(reg.map((e) => ({ ...e, byBackend: { web: e.byBackend.web, api: { provider: "anthropic" as const, model: "claude-sonnet-5-5" } } })))).toEqual(["claude-sonnet-5-5"]);
  });
});
