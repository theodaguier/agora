import { describe, expect, test } from "bun:test";
import { newestOf, readTier } from "./claude-code-router";

describe("readTier", () => {
  test("reads the one word, whatever the case or punctuation", () => {
    expect(readTier("Opus")).toBe("opus");
    expect(readTier(" haiku.\n")).toBe("haiku");
    expect(readTier("same")).toBe("same");
  });

  test("anything else is unknown, Fable included", () => {
    expect(readTier("fable")).toBeNull();
    expect(readTier("I think sonnet")).toBeNull();
    expect(readTier("")).toBeNull();
  });
});

describe("newestOf", () => {
  // claudeCodeModels() lists the newest first.
  const models = [
    { id: "claude-fable-5-2" },
    { id: "claude-opus-5-5[1m]" },
    { id: "claude-opus-5-5" },
    { id: "claude-sonnet-5-5" },
    { id: "claude-haiku-5-5" },
    { id: "claude-opus-4-7" },
    { id: "claude-sonnet-4-6" },
  ];

  test("the newest of the family, the plain one before its 1M variant", () => {
    expect(newestOf(models, "opus")).toBe("claude-opus-5-5");
    expect(newestOf(models, "sonnet")).toBe("claude-sonnet-5-5");
    expect(newestOf(models, "haiku")).toBe("claude-haiku-5-5");
  });

  test("no list: Claude Code's alias", () => {
    expect(newestOf([], "sonnet")).toBe("sonnet");
  });
});
