import { describe, expect, test } from "bun:test";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { orcaBranchHolder, runOn, serverTarget } from "./code-machine";

const sh = async (script: string) => {
  const out = await runOn(serverTarget, script);
  if (out.code !== 0) throw new Error(out.stderr);
  return out.stdout.trim();
};

describe("a branch held by another worktree of a machine's clone", () => {
  test("its holder is found, and once detached the branch is free for a new worktree", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "orca-branch-")));
    const clone = join(root, "clone"), holder = join(root, "holder"), next = join(root, "next");
    await sh(`git init -q -b main ${clone} && cd ${clone} && git -c user.name=t -c user.email=t@t commit -q --allow-empty -m init && git branch review`);
    expect(await orcaBranchHolder(serverTarget, clone, "review")).toBeNull();
    await sh(`git -C ${clone} worktree add -q ${holder} review`);
    expect(await orcaBranchHolder(serverTarget, clone, "review")).toBe(holder);
    // What orcaWorktree does when the holder gave it up: detached on the same commit, the branch is free.
    await sh(`git -C ${holder} switch --quiet --detach`);
    expect(await orcaBranchHolder(serverTarget, clone, "review")).toBeNull();
    await sh(`git -C ${clone} worktree add -q ${next} review`);
    expect(await sh(`git -C ${next} branch --show-current`)).toBe("review");
    await sh(`rm -rf ${root}`);
  });
});
