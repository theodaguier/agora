import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { CodeAccount, CodeApprovalAnswer, CodeCommand, CodeEngine, CodeEngineInfo, CodeMachineChoice, CodePermissionMode, CodePriority, CodeRepo, CodeSession, CodeSessionDetail, CodeStep } from "@agora/core";
import { api, conversationPath } from "./api";

/** Claude Code sessions of a conversation (apps/api/src/code-sessions.ts): list for the cards, detail with steps for the panel. */

const path = (conversationId: string, rest = "") => conversationPath(conversationId, `/code-sessions${rest}`);

export const codeSessionsQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["code-sessions", conversationId],
    queryFn: () => api<CodeSession[]>(path(conversationId)),
  });

export const codeSessionQuery = (conversationId: string, id: string) =>
  queryOptions({
    queryKey: ["code-session", conversationId, id],
    queryFn: () => api<CodeSessionDetail>(path(conversationId, `/${encodeURIComponent(id)}`)),
  });

/** Every session of the user's conversations, the last changed first (the Sessions page). */
export const allCodeSessionsQuery = queryOptions({
  queryKey: ["code-sessions-all"],
  queryFn: () => api<CodeSession[]>("/code-sessions"),
});

const upsert = <T extends { id: string }>(list: T[], item: T) => {
  const i = list.findIndex((x) => x.id === item.id);
  if (i === -1) return [...list, item];
  const next = list.slice();
  next[i] = item;
  return next;
};

/** A session's state from the stream (`code.session`), or from a mutation's answer. */
export function applyCodeSession(qc: QueryClient, session: CodeSession) {
  const cid = session.conversationId;
  qc.setQueryData<CodeSessionDetail>(codeSessionQuery(cid, session.id).queryKey, (old) => old && { ...old, ...session });
  qc.setQueryData<CodeSession[]>(codeSessionsQuery(cid).queryKey, (old) => (old ? upsert(old, session) : old));
  // The Sessions page: moved to the top, its last change.
  qc.setQueryData<CodeSession[]>(allCodeSessionsQuery.queryKey, (old) => old && [{ ...old.find((s) => s.id === session.id), ...session }, ...old.filter((s) => s.id !== session.id)]);
  // A new session (its card) or one this client never loaded.
  if (!qc.getQueryData(codeSessionsQuery(cid).queryKey)?.some((s) => s.id === session.id)) void qc.invalidateQueries({ queryKey: codeSessionsQuery(cid).queryKey });
}

/** Deleted by its owner (`code.removed`, or its answer): gone from the list and from its panel's cache. */
export function dropCodeSession(qc: QueryClient, conversationId: string, id: string) {
  qc.setQueryData<CodeSession[]>(codeSessionsQuery(conversationId).queryKey, (old) => old?.filter((s) => s.id !== id));
  qc.removeQueries({ queryKey: codeSessionQuery(conversationId, id).queryKey });
  qc.setQueryData<CodeSession[]>(allCodeSessionsQuery.queryKey, (old) => old?.filter((s) => s.id !== id));
}

/** One step added or changed (`code.step`): only the open panels hold steps. */
export function applyCodeStep(qc: QueryClient, conversationId: string, sessionId: string, step: CodeStep) {
  qc.setQueryData<CodeSessionDetail>(codeSessionQuery(conversationId, sessionId).queryKey, (old) => old && { ...old, steps: upsert(old.steps, step) });
}

/** A session the owner starts without a bot: Claude Code names it from its first instruction. */
export const startCodeSession = (
  conversationId: string,
  req: { task: string; attachmentIds?: string[]; repo?: string; engine?: CodeEngine; model?: string; effort?: string | null; fast?: boolean; mode?: CodePermissionMode; hostId?: string | null },
) =>
  api<CodeSession>(path(conversationId), { method: "POST", body: JSON.stringify(req) });

/** GitHub repositories a new session can clone (the instance's token reaches them), the latest pushed first. */
export const codeReposQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["code-repos", conversationId],
    queryFn: () => api<CodeRepo[]>(path(conversationId, "/repos")),
    staleTime: 5 * 60_000,
  });

/** An instruction, with files uploaded to the conversation (uploadAttachment): Claude Code gets their paths and sees the images. */
export const sendToCodeSession = (conversationId: string, id: string, text: string, attachmentIds: string[] = []) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/messages`), { method: "POST", body: JSON.stringify({ text, attachmentIds }) });

/** A message waiting for the end of the run: sent now (read at its next step), reworded, or taken out. */
export const sendQueuedNow = (conversationId: string, id: string, queuedId: string) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/queue/${encodeURIComponent(queuedId)}/send`), { method: "POST" });
export const editQueued = (conversationId: string, id: string, queuedId: string, text: string) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/queue/${encodeURIComponent(queuedId)}`), { method: "PATCH", body: JSON.stringify({ text }) });
export const removeQueued = (conversationId: string, id: string, queuedId: string) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/queue/${encodeURIComponent(queuedId)}`), { method: "DELETE" });

/** An action allowed or denied, questions answered, a plan approved or sent back with what to change. */
export const answerCodeApproval = (conversationId: string, id: string, approvalId: string, answer: CodeApprovalAnswer) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/approval`), { method: "POST", body: JSON.stringify({ approvalId, ...answer }) });

/** Its permission mode: right away if it works, for the next run otherwise. */
export const setCodeSessionMode = (conversationId: string, id: string, mode: CodePermissionMode) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/mode`), { method: "PUT", body: JSON.stringify({ mode }) });

/** Its priority, as in Linear: Urgent to None. */
export const setCodeSessionPriority = (conversationId: string, id: string, priority: CodePriority) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/priority`), { method: "PUT", body: JSON.stringify({ priority }) });

/** Set aside (« Mettre de côté ») or brought back. */
export const setCodeSessionParked = (conversationId: string, id: string, parked: boolean) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/parked`), { method: "PUT", body: JSON.stringify({ parked }) });

/** Its issue detached: the session linked one that is not its task. */
export const detachCodeSessionIssue = (conversationId: string, id: string) => api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/issue`), { method: "DELETE" });

export type CodeGitRequest =
  /** An empty message: Claude Code writes it from the diff. */
  | { action: "commit"; message: string }
  | { action: "push" }
  | { action: "pull" }
  | { action: "pr"; title: string; body: string; draft: boolean }
  | { action: "merge"; method: "squash" | "merge" | "rebase" };

/** Commit, push, pull, pull request, merge in the session's clone (between two runs). */
export const runCodeGit = (conversationId: string, id: string, req: CodeGitRequest) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/git`), { method: "POST", body: JSON.stringify(req) });

/** A commit message for the clone's changes, written by Claude Code from the diff. */
export const writeCommitMessage = (conversationId: string, id: string) =>
  api<{ message: string }>(path(conversationId, `/${encodeURIComponent(id)}/git/message`), { method: "POST" }).then((r) => r.message);

/** Its branch and pull request read again by the server (throttled there): a PR merged on GitHub shows up. */
export const refreshCodeSessionGit = (conversationId: string, id: string) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/git/refresh`), { method: "POST" });

export const stopCodeSession = (conversationId: string, id: string) => api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/stop`), { method: "POST" });

/** Models the owner may give a session (the Claude Code engine's list, minus blocked ones). */
export const codeModelsQuery = (conversationId: string, engine: CodeEngine = "claude") =>
  queryOptions({
    queryKey: ["code-models", conversationId, engine],
    queryFn: () => api<{ id: string; label?: string; description?: string; reasoning?: boolean; efforts?: string[]; fast?: boolean; default?: boolean }[]>(path(conversationId, `/models?engine=${engine}`)),
    staleTime: 10 * 60_000,
  });

/** What "/" offers before a session runs: Claude Code's own commands, and the skills it inherits from the team's bots. */
export const codeCommandsQuery = (conversationId: string, engine: CodeEngine) =>
  queryOptions({
    queryKey: ["code-commands", conversationId, engine],
    queryFn: () => api<CodeCommand[]>(path(conversationId, `/commands?engine=${engine}`)),
    staleTime: 60_000,
  });

/** The agent CLIs a new session can run on (installed on the server, the person's own): none, they cannot start one. */
export const codeEnginesQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["code-engines", conversationId],
    queryFn: () => api<CodeEngineInfo[]>(path(conversationId, "/engines")),
    staleTime: 5 * 60_000,
  });

/** The machines a new session can run on (Settings › Machines), with the engines each one has. */
export const codeMachinesQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["code-machines", conversationId],
    queryFn: () => api<CodeMachineChoice[]>(path(conversationId, "/machines")),
    staleTime: 5 * 60_000,
  });

export const setCodeSessionModel = (conversationId: string, id: string, model: string) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/model`), { method: "PUT", body: JSON.stringify({ model }) });

/** Its effort and fast mode, among the ones its model has (the run under way takes them too, on Claude Code). */
export const setCodeSessionReasoning = (conversationId: string, id: string, reasoning: { effort: string | null; fast: boolean }) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/reasoning`), { method: "PUT", body: JSON.stringify(reasoning) });

/** The owner's Claude accounts signed in, the active one first (Settings › Models). */
export const codeAccountsQuery = (conversationId: string) =>
  queryOptions({
    queryKey: ["code-accounts", conversationId],
    queryFn: () => api<(CodeAccount & { active: boolean })[]>(path(conversationId, "/accounts")),
    staleTime: 60_000,
  });

/** Moves Claude Code to another account; a session stopped by the limit picks up where it was. */
export const switchCodeSessionAccount = (conversationId: string, id: string, accountId: string | null) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/account`), { method: "PUT", body: JSON.stringify({ id: accountId }) });

/** Moves it to another machine (null: Agora's server): its branch pushed, its conversation copied, it goes on there. */
export const moveCodeSession = (conversationId: string, id: string, hostId: string | null) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/move`), { method: "POST", body: JSON.stringify({ hostId }) });

/** Its owner is done with it: its worktree is deleted (the branch stays in the clone). */
export const removeCodeSessionWorktree = (conversationId: string, id: string) =>
  api<CodeSession>(path(conversationId, `/${encodeURIComponent(id)}/worktree`), { method: "DELETE" });

/** A repository's credentials: the .env written into the worktree of every session started on it. */
export const repoEnvQuery = (conversationId: string, repo: string) =>
  queryOptions({
    queryKey: ["code-repo-env", repo],
    queryFn: () => api<{ repo: string; env: string }>(path(conversationId, `/repo-env?repo=${encodeURIComponent(repo)}`)),
    staleTime: 0,
    gcTime: 0,
  });

export const saveRepoEnv = (conversationId: string, repo: string, env: string) =>
  api<{ repo: string; env: string }>(path(conversationId, "/repo-env"), { method: "PUT", body: JSON.stringify({ repo, env }) });

/** Its owner deletes it: its run stops, its worktree and its steps go; its cards stay in the conversation. */
export const deleteCodeSession = (conversationId: string, id: string) => api<void>(path(conversationId, `/${encodeURIComponent(id)}`), { method: "DELETE" });
