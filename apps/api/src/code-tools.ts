import type { Hono } from "hono";
import { internalToken } from "./code-plugin";
import { pluginRoute } from "./plugin-bridge";

/**
 * The code session and pull request tools of a bot on Claude Code or Codex: the same as the agora_code
 * Hermes plugin's (infra/hermes-plugins/agora_code), served by the `agora` MCP server (engine-tools.ts).
 *
 * They go through the plugin's own routes (routes/code-sessions.ts internalCode, routes/github.ts
 * internalGithub), in process, with the run's session key in place of a Hermes session: the turn that
 * key is running (bot-runner.ts turnOfHermesSession) decides who acts, with the same checks, cards and
 * wake-ups as on Hermes. Keep these schemas in step with the plugin's (code-tools.test.ts compares them).
 */

export const CODE_TOOL_NAMES = ["claude_code_start", "claude_code_wait", "claude_code_send", "claude_code_stop", "github_pull_request", "github_merge"];

const DEFAULT_WAIT_MINUTES = 10;
const MAX_WAIT_MINUTES = 30;
const POLL_MS = 3_000;
const MERGE_POLL_MS = 2_000;
const MERGE_WAIT_MS = 10 * 60_000;

const WAIT = {
  type: "number",
  description: `How long to wait for Claude Code before this call returns (default ${DEFAULT_WAIT_MINUTES}, max ${MAX_WAIT_MINUTES}). It keeps working after.`,
  minimum: 0,
  maximum: MAX_WAIT_MINUTES,
};

const TARGET = {
  session_id: { type: "string", description: "A Claude Code session of this conversation: its pull request." },
  url: { type: "string", description: "A pull request link: https://github.com/owner/repo/pull/123." },
};

export const CODE_TOOLS = [
  {
    name: "claude_code_start",
    description:
      "Delegate a coding task to a Claude Code agent running on the server, on its owner's Claude subscription. Every step it takes (files read and edited, commands, results) is shown live to the conversation's members, and its owner can talk to it and stop it. It runs without permission prompts (files, commands, network): write its brief accordingly. For work on a GitHub repository, pass `repo`: Agora gives the session a git worktree of its own, from a clone of the repository shared by its sessions, on a working branch, with the project's credentials (.env) already in place, using the organization's GitHub access; Claude Code can then commit, push and use `gh`, and the owner can commit, push, open and merge the pull request from the session's panel. Once started, the session does the work: do not do it yourself in parallel. One session per task: a new issue or feature gets its own session, with a title naming it, even on the same repository; claude_code_send is only for following up on the task a session was started for. Write a complete brief: goal, constraints, how to check the result. Returns right away: say in one sentence what you launched and end your reply. You are woken up automatically, with its report, when it finishes, fails or asks you a question. Only available in replies to the subscription's owner.",
    inputSchema: {
      type: "object",
      properties: {
        task: { type: "string", description: "The full brief for Claude Code." },
        title: { type: "string", description: "Short title shown in the conversation (a few words)." },
        repo: { type: "string", description: "GitHub repository to work on: owner/name or its URL. The session works in a worktree of its own, made before Claude Code starts." },
        branch: { type: "string", description: "Branch of `repo` to work on: checked out when it exists on GitHub, created from the default branch otherwise. Default: a new branch named after the session." },
        project: {
          type: "string",
          description:
            "Name of a directory on the server (letters, digits, . _ -). When it holds a clone of a GitHub repository, the session gets a worktree of that clone of its own, as with `repo`; otherwise the sessions with the same project share the directory. Default: a new directory.",
        },
        machine: {
          type: "string",
          description:
            "Where the session runs: `server` (Agora's server), `local` (the owner's own Mac, while their Agora desktop app is open), or the name of a machine of Settings › Machines that takes code sessions. On a machine it works in a worktree its Orca makes, on its own agent logins. Default: the organization's default machine for sessions, else the server. Only when the owner asked where.",
        },
        engine: {
          type: "string",
          enum: ["claude", "codex", "cursor"],
          description:
            "Agent CLI that does the work: claude (Claude Code, default), codex (OpenAI Codex) or cursor (Cursor CLI), when installed on the server and the owner's. Only ask for another than claude when the owner asked for it.",
        },
        model: { type: "string", description: "Model for the engine (Claude: an alias like opus or sonnet, or a full id; Codex/Cursor: their model id). Default: the engine's own." },
        effort: { type: "string", description: "Reasoning effort of the model, among the ones it has (Claude: low, medium, high, xhigh, max). Default: the model's own." },
        wait: { type: "boolean", description: "Hold this reply until it finishes (default false). Only for a short task whose result you need in this very reply." },
        timeout_minutes: WAIT,
      },
      required: ["task"],
      additionalProperties: false,
    },
  },
  {
    name: "claude_code_wait",
    description:
      "Wait for a Claude Code session to finish its current work (or to need an approval, or to ask you a question), then return its status, answer and recent actions. Rarely needed: you are woken up with its report anyway. Use it only for a short task whose result you need in this reply.",
    inputSchema: { type: "object", properties: { session_id: { type: "string" }, timeout_minutes: WAIT }, required: ["session_id"], additionalProperties: false },
  },
  {
    name: "claude_code_send",
    description:
      "Send another instruction to a Claude Code session (it keeps its context): a follow-up or a correction of the task it was started for. Never a new task (another issue, another feature): start a new session for it with claude_code_start. Refused once its pull request is merged or closed. If it is working, it reads it at its next step; if it waits on its question to you, the message is your answer. Returns right away; you are woken up with its report when it needs you.",
    inputSchema: {
      type: "object",
      properties: {
        session_id: { type: "string" },
        message: { type: "string" },
        wait: { type: "boolean", description: "Hold this reply until it finishes (default false)." },
        timeout_minutes: WAIT,
      },
      required: ["session_id", "message"],
      additionalProperties: false,
    },
  },
  {
    name: "claude_code_stop",
    description: "Stop a Claude Code session's current work (the command in progress is interrupted).",
    inputSchema: { type: "object", properties: { session_id: { type: "string" } }, required: ["session_id"], additionalProperties: false },
  },
  {
    name: "github_pull_request",
    description:
      "Read a GitHub pull request: state (open, draft, merged, closed), base and head, size, CI checks of its head commit (`checks`), reviews (`review`), whether GitHub can merge it (`mergeable`, `mergeableState`) and the merge methods the repository allows. Give a Claude Code session's id (its pull request) or a pull request link.",
    inputSchema: { type: "object", properties: { ...TARGET }, additionalProperties: false },
  },
  {
    name: "github_merge",
    description:
      "Ask the user to merge a GitHub pull request: they get a card in the conversation and approve or refuse it; on approval Agora merges it. Never merge any other way (gh, git, the GitHub connector). Check it first with github_pull_request (CI, review, conflicts) and say in `reason` why it is ready, or what is still failing. Only the person who started this reply can approve. This call waits for their answer (up to 10 minutes): merged, refused, expired or failed (GitHub's reason).",
    inputSchema: {
      type: "object",
      properties: {
        ...TARGET,
        method: { type: "string", enum: ["squash", "merge", "rebase"], description: "Merge method (default: squash, or the first the repository allows)." },
        reason: { type: "string", description: "One or two sentences for the user: why this pull request can be merged now." },
      },
      required: ["reason"],
      additionalProperties: false,
    },
  },
];

type Json = Record<string, any>;

/** One of the plugin's routes, in process, as the plugin calls it. */
const call = (app: Hono<any>, method: "GET" | "POST", path: string, body?: Json) => pluginRoute(app, internalToken(), method, path, body);

const routes = async () => ({ code: (await import("./routes/code-sessions")).internalCode, github: (await import("./routes/github")).internalGithub });

const NOTES: Record<string, string> = {
  running:
    "Claude Code is working. The members follow it live in the conversation. Tell them in one sentence what you launched and end your reply: you will be woken up with its report when it finishes, fails or asks you a question.",
  waiting:
    "Claude Code is waiting for its owner, in the conversation's Claude Code card: to approve an action, answer its questions or approve its plan (`approval.kind`: tool, question or plan). Tell them what it asks, then call claude_code_wait.",
  idle: "Claude Code finished what it was asked: `result` is its answer. Check it before reporting; send a follow-up with claude_code_send if something is missing. `history` lists every instruction and git action; `git` is where its branch stands.",
  done: "The session's pull request is merged: its task is over. Report its result; any further work goes into a new session with claude_code_start.",
  stopped: "The session was stopped. Do not restart it unless the user asks.",
  failed: "The session failed: say so plainly, with the error from its last steps.",
};

function report(r: Json) {
  const note = r.question
    ? "Claude Code is asking you a question (`question.text`) and waits for your answer before it goes on. Answer it with claude_code_send: your message is the answer it gets. If the decision belongs to the user, ask them first, then answer."
    : NOTES[r.status];
  return JSON.stringify(note ? { ...r, note } : r);
}

const minutes = (args: Json) => {
  const value = Number(args.timeout_minutes ?? DEFAULT_WAIT_MINUTES);
  return Math.max(0, Math.min(Number.isFinite(value) ? value : DEFAULT_WAIT_MINUTES, MAX_WAIT_MINUTES));
};

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Runs one code tool for the run whose session key is `session`; `alive` turns false once the run ended. */
export async function codeToolCall(session: string, name: string, args: Json, alive: () => boolean = () => true): Promise<string> {
  const { code, github } = await routes();
  const enc = encodeURIComponent;

  async function wait(id: string, mins: number, first?: Json) {
    const until = Date.now() + mins * 60_000;
    let r = first;
    for (;;) {
      if (!r || r.status === "running") r = await call(code, "GET", `/sessions/${enc(id)}?hermes_session=${enc(session)}`);
      if (r.status !== "running" || r.question || Date.now() >= until || !alive()) return report(r);
      await Bun.sleep(POLL_MS);
      r = undefined;
    }
  }

  switch (name) {
    case "claude_code_start": {
      const task = str(args.task);
      if (!task) throw new Error("task is required");
      const body: Json = { hermes_session: session, task };
      for (const key of ["title", "repo", "branch", "project", "engine", "model", "effort", "machine"]) if (str(args[key])) body[key] = str(args[key]);
      const r = await call(code, "POST", "/sessions", body);
      return args.wait ? wait(r.session_id, minutes(args), r) : report(r);
    }
    case "claude_code_wait": {
      if (!str(args.session_id)) throw new Error("session_id is required");
      return wait(str(args.session_id), minutes(args));
    }
    case "claude_code_send": {
      const id = str(args.session_id);
      const message = str(args.message);
      if (!id || !message) throw new Error("session_id and message are required");
      const r = await call(code, "POST", `/sessions/${enc(id)}/messages`, { hermes_session: session, text: message });
      return args.wait ? wait(id, minutes(args)) : report(r);
    }
    case "claude_code_stop": {
      if (!str(args.session_id)) throw new Error("session_id is required");
      return report(await call(code, "POST", `/sessions/${enc(str(args.session_id))}/stop`, { hermes_session: session }));
    }
    case "github_pull_request": {
      const target = { ...(str(args.session_id) && { session_id: str(args.session_id) }), ...(str(args.url) && { url: str(args.url) }) };
      if (!Object.keys(target).length) throw new Error("session_id or url is required");
      return JSON.stringify(await call(github, "POST", "/pull", { hermes_session: session, ...target }));
    }
    case "github_merge": {
      const target = { ...(str(args.session_id) && { session_id: str(args.session_id) }), ...(str(args.url) && { url: str(args.url) }) };
      const reason = str(args.reason);
      if (!Object.keys(target).length || !reason) throw new Error("reason, and session_id or url, are required");
      const created = await call(github, "POST", "/merge-requests", { hermes_session: session, reason, ...target, ...(str(args.method) && { method: str(args.method) }) });
      const until = Date.now() + MERGE_WAIT_MS;
      let status = created;
      while (status.status === "pending") {
        if (Date.now() >= until || !alive())
          return JSON.stringify({ success: false, status: "pending", request_id: created.request_id, note: "The user has not answered yet. Do not merge another way; tell them the card is waiting in the conversation." });
        await Bun.sleep(MERGE_POLL_MS);
        status = await call(github, "GET", `/merge-requests/${enc(created.request_id)}?hermes_session=${enc(session)}`);
      }
      if (status.status === "approved") return JSON.stringify({ success: true, status: "merged", pull_request: status.pull_request });
      const notes: Record<string, string> = {
        denied: "The user refused the merge. Do not merge it another way; ask them what to change.",
        expired: "The user did not answer in time: the request expired. Ask again only if they want it.",
        failed: "The user approved, but GitHub refused the merge (`error`). Tell them why; fix the cause (conflicts, CI) before asking again.",
      };
      return JSON.stringify({ success: false, status: status.status, ...(status.error && { error: status.error }), note: notes[status.status] ?? "" });
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
