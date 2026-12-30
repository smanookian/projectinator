import { describe, expect, it } from "vitest";
import { modelLabel, prettyModelId } from "../src/tui/engine.js";

describe("model labels", () => {
  it("tidies ids Pi doesn't know (or hasn't loaded yet) instead of showing the raw id", () => {
    expect(prettyModelId("anthropic/claude-opus-5.5")).toBe("Claude Opus 5.5");
    expect(prettyModelId("claude-opus-4-8")).toBe("Claude Opus 4.8");
    expect(prettyModelId("openai/gpt-5.6-sol")).toBe("GPT-5.6 Sol");
    expect(prettyModelId("meta-llama/llama-3.1-70b-instruct")).toBe("Llama 3.1 70B Instruct");
    expect(prettyModelId("deepseek/deepseek-r1:free")).toBe("Deepseek R1");
  });

  it("keeps the provider in the full label and drops it in the short one", () => {
    expect(modelLabel("anthropic/claude-opus-5.5")).toBe("Claude Opus 5.5 (OpenRouter)");
    expect(modelLabel("anthropic/claude-opus-5.5", { short: true })).toBe("Claude Opus 5.5");
    expect(modelLabel("google/gemini-3.8-flash", { short: true })).toBe("Gemini 3.8 Flash");
  });
});
