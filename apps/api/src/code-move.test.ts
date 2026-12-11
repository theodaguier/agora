import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectSlug } from "./claude-code";
import { fetchFileFrom, sendFileTo, serverTarget } from "./code-machine";

describe("moving a session's conversation", () => {
  test("a large file goes there and back whole, in a folder made on the way", async () => {
    const dir = await mkdtemp(join(tmpdir(), "agora-move-"));
    try {
      const lines = Array.from({ length: 40_000 }, (_, i) => JSON.stringify({ i, text: `ligne ${i} — é ü 🙂`, pad: "x".repeat(i % 300) }));
      const source = join(dir, "source.jsonl");
      await writeFile(source, lines.join("\n") + "\n");
      const there = join(dir, "machine", "moves", "s.jsonl");
      await sendFileTo(serverTarget, source, there);
      expect(await readFile(there, "utf8")).toBe(await readFile(source, "utf8"));
      const back = join(dir, "server", "moves", "s.jsonl");
      await fetchFileFrom(serverTarget, there, back);
      expect(await readFile(back, "utf8")).toBe(await readFile(source, "utf8"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a missing file fails, nothing written", async () => {
    const dir = await mkdtemp(join(tmpdir(), "agora-move-"));
    try {
      const dest = join(dir, "out.jsonl");
      await expect(sendFileTo(serverTarget, join(dir, "none.jsonl"), dest)).rejects.toThrow();
      await expect(fetchFileFrom(serverTarget, join(dir, "none.jsonl"), dest)).rejects.toThrow();
      expect(await Bun.file(dest).exists()).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("the folder Claude Code keeps a directory's conversations in", () => {
    expect(projectSlug("/Users/theo/.agora/worktrees/etouch-4da58113")).toBe("-Users-theo--agora-worktrees-etouch-4da58113");
    expect(projectSlug("/opt/data/orca/workspaces/etouch/claude_refonte")).toBe("-opt-data-orca-workspaces-etouch-claude-refonte");
  });
});
