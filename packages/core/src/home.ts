import { codeSessionState, type CodeSession } from "./code-sessions";

/**
 * Accueil (Figma « Agora v3 · Accueil (validé) »): what someone's code sessions mean to them right now.
 * A session waits for their decision when it asks something, fails or has a pull request to merge, or it
 * runs. What ended isn't listed (Théo, 2026-12-04: « trop de terminé, ça ne sert à rien »). Only their own
 * sessions: the owner is the only one who can drive one.
 */

/** Why a session waits for its owner. */
export type HomeWait = "approval" | "question" | "failed" | "merge";

export type HomeSessions = {
  waiting: { session: CodeSession; why: HomeWait }[];
  running: CodeSession[];
  /** Open pull requests of their sessions, the latest first. */
  pulls: CodeSession[];
};

/** How long a failure still asks for something. */
export const HOME_FAILED_MS = 24 * 60 * 60 * 1000;

const latest = (a: CodeSession, b: CodeSession) => b.updatedAt.localeCompare(a.updatedAt);

export function homeSessions(sessions: CodeSession[], me: string, now = Date.now()): HomeSessions {
  const out: HomeSessions = { waiting: [], running: [], pulls: [] };
  for (const s of [...sessions].sort(latest)) {
    if (s.requestedBy !== me) continue;
    const state = codeSessionState(s);
    const pr = s.git?.pr;
    if (pr?.state === "open" && state !== "parked") out.pulls.push(s);
    if (state === "waiting") out.waiting.push({ session: s, why: s.approval ? "approval" : "question" });
    // An old failure was dealt with elsewhere, or let go: only a recent one still asks for something.
    else if (state === "failed") {
      if (now - Date.parse(s.updatedAt) < HOME_FAILED_MS) out.waiting.push({ session: s, why: "failed" });
    }
    else if (state === "finished" && pr?.state === "open") out.waiting.push({ session: s, why: "merge" });
    else if (state === "running") out.running.push(s);
  }
  return out;
}
