import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { SSH_TOOL_NAMES, SSH_TOOLS } from "./ssh-tools";

test("SSH tools on Claude Code and Codex: the same tools and parameters as the agora_ssh Hermes plugin", () => {
  const plugin = readFileSync(new URL("../../../infra/hermes-plugins/agora_ssh/__init__.py", import.meta.url), "utf8");
  expect(SSH_TOOLS.map((t) => t.name)).toEqual(SSH_TOOL_NAMES);
  for (const tool of SSH_TOOLS) {
    expect(plugin).toContain(`"name": "${tool.name}"`);
    for (const key of Object.keys(tool.inputSchema.properties)) expect(plugin).toContain(`"${key}"`);
  }
  expect(plugin.match(/ctx\.register_tool\(name="([a-z_]+)"/g)!.map((m) => m.split('"')[1])).toEqual(SSH_TOOL_NAMES);
});
