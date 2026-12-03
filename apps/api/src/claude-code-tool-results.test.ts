import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isEngineMedia } from "./bot-files";
import { claudeToolResultDirs } from "./claude-code";

const config = mkdtempSync(join(tmpdir(), "claude-config-"));
const previous = process.env.CLAUDE_CONFIG_DIR;
process.env.CLAUDE_CONFIG_DIR = config;
afterAll(() => {
  if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR;
  else process.env.CLAUDE_CONFIG_DIR = previous;
  rmSync(config, { recursive: true, force: true });
});

describe("claudeToolResultDirs", () => {
  test("is the tool-results folder of this conversation's session only", async () => {
    const project = join(config, "projects", "-opt-data--agora-claude-code");
    mkdirSync(project, { recursive: true });
    // Its log tells which session folder is this conversation's (the uuid is derived from the key).
    const [none] = await claudeToolResultDirs("session-a");
    expect(none).toBeUndefined();
    const { createHash } = await import("node:crypto");
    const h = createHash("sha256").update("agora-claude-code:session-a").digest("hex");
    const uuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
    writeFileSync(join(project, `${uuid}.jsonl`), "");
    writeFileSync(join(project, "00000000-0000-4000-8000-000000000000.jsonl"), "");
    expect(await claudeToolResultDirs("session-a")).toEqual([join(project, uuid, "tool-results")]);
    expect(await claudeToolResultDirs("session-b")).toEqual([]);
  });
});

describe("isEngineMedia", () => {
  test("a connector's file, not another tool's saved output", () => {
    expect(isEngineMedia("/x/tool-results/mcp-dropbox-blob-1796292447006-oew12s.jpg")).toBe(true);
    expect(isEngineMedia("/x/tool-results/mcp-browser-blob-1796290156152-p7or3u.jpg")).toBe(true);
    expect(isEngineMedia("/x/tool-results/toolu_01ABC.txt")).toBe(false);
    expect(isEngineMedia("/x/tool-results/mcp-dropbox-blob-../../config.yaml")).toBe(false);
  });
});
