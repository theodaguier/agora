import { describe, expect, test } from "bun:test";
import { whenBranchFree } from "./code-branch-wait";
import { BranchBusyError, GitError } from "./code-git";

const holder = "/worktrees/etouch-cleanup";
const opts = (o: Partial<Parameters<typeof whenBranchFree>[1]> = {}) => ({
  owner: async () => "Nettoyage nocturne",
  working: async () => false,
  onWait: () => {},
  stopped: () => false,
  pollMs: 1,
  maxMs: 60_000,
  sleep: async () => {},
  ...o,
});

describe("a session whose branch another session has", () => {
  test("waits for that session to be done, says so once, then takes the branch", async () => {
    // The session that opened the PR still works for three looks, then is done.
    let looks = 0;
    let tries = 0;
    const said: string[] = [];
    const made = await whenBranchFree(
      async () => {
        tries += 1;
        if (looks < 3) throw new BranchBusyError("claude/nightly-cleanup", holder);
        return "worktree";
      },
      opts({ working: async () => ++looks <= 3, onWait: (branch, title) => said.push(`${branch} ${title}`) }),
    );
    expect(made).toBe("worktree");
    expect(tries).toBe(2);
    expect(said).toEqual(["claude/nightly-cleanup Nettoyage nocturne"]);
  });

  test("a worktree no session has is not waited for", async () => {
    const make = async () => {
      throw new BranchBusyError("review", "/orca/by-hand");
    };
    await expect(whenBranchFree(make, opts({ owner: async () => null }))).rejects.toBeInstanceOf(BranchBusyError);
  });

  test("other git errors fail at once", async () => {
    const make = async () => {
      throw new GitError("no access");
    };
    await expect(whenBranchFree(make, opts())).rejects.toThrow("no access");
  });

  test("stopped while it waits: nothing is made", async () => {
    let stopped = false;
    let tries = 0;
    const made = await whenBranchFree(
      async () => {
        tries += 1;
        throw new BranchBusyError("review", holder);
      },
      opts({ working: async () => true, sleep: async () => (stopped = true), stopped: () => stopped }),
    );
    expect(made).toBeNull();
    expect(tries).toBe(1);
  });

  test("gives up after the longest wait", async () => {
    const make = async () => {
      throw new BranchBusyError("review", holder);
    };
    await expect(whenBranchFree(make, opts({ working: async () => true, maxMs: -1 }))).rejects.toBeInstanceOf(BranchBusyError);
  });
});
