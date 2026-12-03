import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { CODE_TOOL_NAMES, CODE_TOOLS, codeToolCall } from "./code-tools";

const plugin = readFileSync(new URL("../../../infra/hermes-plugins/agora_code/__init__.py", import.meta.url), "utf8");

describe("code tools on Claude Code and Codex", () => {
  test("the same tools and parameters as the agora_code Hermes plugin", () => {
    expect(CODE_TOOLS.map((t) => t.name)).toEqual(CODE_TOOL_NAMES);
    for (const tool of CODE_TOOLS) {
      expect(plugin).toContain(`"name": "${tool.name}"`);
      for (const key of Object.keys(tool.inputSchema.properties)) expect(plugin).toContain(`"${key}"`);
    }
    expect(plugin.match(/ctx\.register_tool\(name="([a-z_]+)"/g)!.map((m) => m.split('"')[1])).toEqual(CODE_TOOL_NAMES);
  });

  test("refuses an unknown tool and a call without its arguments", async () => {
    await expect(codeToolCall("agora-x", "rm_rf", {})).rejects.toThrow();
    await expect(codeToolCall("agora-x", "claude_code_start", {})).rejects.toThrow();
  });
});
