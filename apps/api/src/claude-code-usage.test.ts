import { describe, expect, test } from "bun:test";
import { resultUsage } from "./claude-code";

// Two runs of one Claude Code session (same process or `--resume`), as the CLI reports them:
// `usage` is the run's, `modelUsage` and `total_cost_usd` add up the session so far.
const second = {
  usage: { input_tokens: 2, output_tokens: 3, cache_read_input_tokens: 16_490, cache_creation_input_tokens: 28_371 },
  total_cost_usd: 0.0125,
  modelUsage: {
    "claude-haiku-5-5": { inputTokens: 1_177, outputTokens: 20, cacheReadInputTokens: 27_874, cacheCreationInputTokens: 60_305, costUSD: 0.0125 },
  },
};

describe("resultUsage", () => {
  test("counts the run's tokens, not the session's running totals", () => {
    const [u] = resultUsage(second, "haiku");
    expect(u).toMatchObject({ model: "claude-haiku-5-5", inputTokens: 2, outputTokens: 3, cacheReadTokens: 16_490, cacheWriteTokens: 28_371 });
    // The session's cost, prorated to the run's share of its tokens.
    expect(u!.costUsd).toBeCloseTo((0.0125 * 44_866) / 89_376, 6);
  });

  test("the run goes to the model that did most of the session", () => {
    const [u] = resultUsage(
      {
        usage: { output_tokens: 10, cache_read_input_tokens: 1_000 },
        total_cost_usd: 1,
        modelUsage: {
          "claude-haiku-5-5": { inputTokens: 500, outputTokens: 20 },
          "claude-opus-5-5[1m]": { outputTokens: 5_000, cacheReadInputTokens: 900_000 },
        },
      },
      "opus",
    );
    expect(u!.model).toBe("claude-opus-5-5[1m]");
    expect(u!.cacheReadTokens).toBe(1_000);
  });

  test("without modelUsage: the requested model and the reported cost", () => {
    expect(resultUsage({ usage: { input_tokens: 5, output_tokens: 7 }, total_cost_usd: 0.01 }, "sonnet")).toEqual([
      { model: "sonnet", inputTokens: 5, outputTokens: 7, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0.01 },
    ]);
  });
});
