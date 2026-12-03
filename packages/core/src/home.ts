import { codeSessionState, type CodeSession } from "./code-sessions";

/**
 * Accueil (Figma « Agora v3 · Accueil (validé) »): what someone's code sessions mean to them right now.
 * A session waits for their decision when it asks something, fails or has a pull request to merge;
 * it runs; or it ended lately (merged, or answered without a pull request). Only their own sessions:
 * the owner is the only one who can drive one.
 */

/** Why a session waits for its owner. */
export type HomeWait = "approval" | "question" | "failed" | "merge";

export type HomeSessions = {
  waiting: { session: CodeSession; why: HomeWait }[];
  running: CodeSession[];
  done: CodeSession[];
  /** Open pull requests of their sessions, the latest first. */
  pulls: CodeSession[];
};

/** How far back an ended session still shows as « Terminé ». */
export const HOME_DONE_MS = 24 * 60 * 60 * 1000;

const latest = (a: CodeSession, b: CodeSession) => b.updatedAt.localeCompare(a.updatedAt);

export function homeSessions(sessions: CodeSession[], me: string, now = Date.now()): HomeSessions {
  const out: HomeSessions = { waiting: [], running: [], done: [], pulls: [] };
  for (const s of [...sessions].sort(latest)) {
    if (s.requestedBy !== me) continue;
    const state = codeSessionState(s);
    const pr = s.git?.pr;
    if (pr?.state === "open" && state !== "parked") out.pulls.push(s);
    if (state === "waiting") out.waiting.push({ session: s, why: s.approval ? "approval" : "question" });
    // An old failure was dealt with elsewhere, or let go: only a recent one still asks for something.
    else if (state === "failed") {
      if (now - Date.parse(s.updatedAt) < HOME_DONE_MS) out.waiting.push({ session: s, why: "failed" });
    }
    else if (state === "finished" && pr?.state === "open") out.waiting.push({ session: s, why: "merge" });
    else if (state === "running") out.running.push(s);
    else if ((state === "merged" || state === "finished" || state === "idle") && now - Date.parse(s.updatedAt) < HOME_DONE_MS) out.done.push(s);
  }
  return out;
}
