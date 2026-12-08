import { BranchBusyError } from "./code-git";

/**
 * A session's worktree, made by `make`. While its branch is checked out by another session at work (a
 * bot's review started as soon as the session that opened the PR pushed it, that session still writing
 * its report), it waits for that one to be done instead of failing, said once (`onWait`), then takes
 * the branch. A worktree no session has (one opened by hand in Orca) is never waited for: the error
 * stands. Null when `stopped` turned true meanwhile.
 */
export async function whenBranchFree<T>(
  make: () => Promise<T>,
  o: {
    /** The title of the session whose worktree is `dir`, null when none. */
    owner: (dir: string) => Promise<string | null>;
    /** The session in `dir` is in the middle of a run. */
    working: (dir: string) => Promise<boolean>;
    onWait: (branch: string, holder: string) => void;
    stopped: () => boolean;
    pollMs: number;
    maxMs: number;
    sleep?: (ms: number) => Promise<unknown>;
  },
): Promise<T | null> {
  const sleep = o.sleep ?? Bun.sleep;
  const since = Date.now();
  let said = false;
  for (;;) {
    try {
      return await make();
    } catch (err) {
      if (!(err instanceof BranchBusyError) || Date.now() - since > o.maxMs) throw err;
      const holder = await o.owner(err.holder);
      if (holder === null) throw err;
      if (!said) {
        said = true;
        o.onWait(err.branch, holder);
      }
      while ((await o.working(err.holder)) && Date.now() - since <= o.maxMs) {
        await sleep(o.pollMs);
        if (o.stopped()) return null;
      }
    }
    if (o.stopped()) return null;
  }
}
