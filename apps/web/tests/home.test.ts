import { expect, test } from "bun:test";
import { homeSessions, type CodeSession } from "@agora/core";

const now = Date.parse("2026-12-03T22:00:00Z");
const base = {
  conversationId: "c", engine: "claude", agentId: null, requestedBy: "me", priority: "none", parked: false, issue: null, cwd: "/w", repo: null,
  git: null, worktree: null, model: null, effort: null, fast: false, mode: "default", todos: [], commands: [], account: null, activity: null,
  limit: null, approval: null, question: null, result: null, usage: null, stepCount: 0, instruction: null, createdAt: "2026-12-03T08:00:00Z",
} as unknown as CodeSession;
const pr = (state: "open" | "merged") => ({ repo: "o/r", branch: "b", base: "main", changes: 0, ahead: 0, behind: 0, pushed: true, lastCommit: null, github: true, pr: { number: 1, url: "u", title: "t", state, draft: false, base: "main" } });
const s = (id: string, over: Partial<CodeSession>): CodeSession => ({ ...base, id, title: id, status: "idle", updatedAt: "2026-12-03T21:00:00Z", ...over }) as CodeSession;

test("sorts the owner's sessions into waiting, running, done and pull requests", () => {
  const h = homeSessions(
    [
      s("question", { status: "waiting" }),
      s("merge", { git: pr("open") as never }),
      s("failed", { status: "failed" }),
      s("old-failed", { status: "failed", updatedAt: "2026-11-01T00:00:00Z" }),
      s("running", { status: "running" }),
      s("merged", { git: pr("merged") as never }),
      s("answered", {}),
      s("old", { updatedAt: "2026-11-30T00:00:00Z" }),
      s("parked", { parked: true }),
      s("theirs", { status: "waiting", requestedBy: "other" }),
    ],
    "me",
    now,
  );
  expect(h.waiting.map((w) => [w.session.id, w.why])).toEqual([["question", "question"], ["merge", "merge"], ["failed", "failed"]]);
  expect(h.running.map((x) => x.id)).toEqual(["running"]);
  expect(h.done.map((x) => x.id)).toEqual(["merged", "answered"]);
  expect(h.pulls.map((x) => x.id)).toEqual(["merge"]);
});

test("an approval is told apart from a question", () => {
  const h = homeSessions([s("a", { status: "waiting", approval: { id: "x" } as never })], "me", now);
  expect(h.waiting[0]!.why).toBe("approval");
});
