"""agora_code — Claude Code sessions an agent starts from a conversation.

The agent does not run the `claude` CLI itself: it asks the Agora API, which
runs it (apps/api/src/code-sessions.ts). Every step Claude Code takes shows up
live in the conversation; its owner can write to it while it works, approve
or deny the actions it asks about, and stop it.

    claude_code_start(task, title, repo, branch, project, engine, model, machine)   start, return right away
    claude_code_wait(session_id)                     wait for it (short tasks only)
    claude_code_send(session_id, message)            another instruction, return right away
    claude_code_stop(session_id)
    github_pull_request(session_id | url)            a pull request: state, checks, review, mergeability
    github_merge(session_id | url, reason, method)   ask the user to merge it, wait for their answer

The agent does not hold its reply open while a session works: the API wakes it
(a turn of its own, with the session's report) when the session finishes,
fails or asks it a question (its ask_bot tool); claude_code_send answers it.

The API listens on 127.0.0.1 (same network as the gateway) and wrote its URL
and a token to `<root HERMES_HOME>/agora-code/api.json` when it started. Each
call names the Hermes session it comes from: the API only starts or drives a
session during a turn the subscription's owner started.
"""

from __future__ import annotations

import json
import logging
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

TOOLSET = "agora_code"
POLL_SECONDS = 3
DEFAULT_WAIT_MINUTES = 10
MAX_WAIT_MINUTES = 30
MERGE_POLL_SECONDS = 2
MERGE_WAIT_SECONDS = 10 * 60


def _root_home() -> Path:
    from hermes_constants import get_hermes_home

    home = get_hermes_home()
    return home.parent.parent if home.parent.name == "profiles" else home


def _api() -> Dict[str, str]:
    return json.loads((_root_home() / "agora-code" / "api.json").read_text())


def _call(method: str, path: str, body: Optional[dict] = None, query: Optional[dict] = None) -> dict:
    api = _api()
    url = api["url"] + path + (("?" + urllib.parse.urlencode(query)) if query else "")
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method, headers={
        "Authorization": f"Bearer {api['token']}",
        "Content-Type": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as err:
        try:
            payload = json.loads(err.read() or b"{}")
        except ValueError:
            payload = {}
        raise RuntimeError(payload.get("message") or payload.get("detail") or payload.get("error") or f"HTTP {err.code}") from None


def _interrupted() -> bool:
    try:
        from tools.interrupt import is_interrupted

        return is_interrupted()
    except Exception:
        return False


def _minutes(args: dict) -> float:
    try:
        value = float(args.get("timeout_minutes", DEFAULT_WAIT_MINUTES))
    except (TypeError, ValueError):
        value = DEFAULT_WAIT_MINUTES
    return max(0.0, min(value, MAX_WAIT_MINUTES))


def _report(report: dict) -> str:
    status = report.get("status")
    if report.get("question"):
        report["note"] = ("Claude Code is asking you a question (`question.text`) and waits for your answer before it "
                          "goes on. Answer it with claude_code_send: your message is the answer it gets. If the decision "
                          "belongs to the user, ask them first, then answer.")
    elif status == "running":
        report["note"] = ("Claude Code is working. The members follow it live in the conversation. Tell them in one "
                          "sentence what you launched and end your reply: you will be woken up with its report when it "
                          "finishes, fails or asks you a question.")
    elif status == "waiting":
        report["note"] = ("Claude Code is waiting for its owner, in the conversation's Claude Code card: to approve an "
                          "action, answer its questions or approve its plan (`approval.kind`: tool, question or plan). "
                          "Tell them what it asks, then call claude_code_wait.")
    elif status == "idle":
        report["note"] = ("Claude Code finished what it was asked: `result` is its answer. Check it before reporting; "
                          "send a follow-up with claude_code_send if something is missing. `history` lists every "
                          "instruction (the owner's from the panel too) and git action; `git` is where its branch stands.")
    elif status == "done":
        report["note"] = ("The session's pull request is merged: its task is over. Report its result; any further "
                          "work goes into a new session with claude_code_start.")
    elif status == "stopped":
        report["note"] = "The session was stopped. Do not restart it unless the user asks."
    elif status == "failed":
        report["note"] = "The session failed: say so plainly, with the error from its last steps."
    return json.dumps(report, ensure_ascii=False)


def _wait(session_id: str, hermes_session: str, minutes: float, report: Optional[dict] = None) -> str:
    deadline = time.monotonic() + minutes * 60
    while True:
        if report is None or report.get("status") == "running":
            report = _call("GET", f"/sessions/{urllib.parse.quote(session_id)}", query={"hermes_session": hermes_session})
        if report.get("status") != "running" or report.get("question") or time.monotonic() >= deadline or _interrupted():
            return _report(report)
        time.sleep(POLL_SECONDS)
        report = None


def _error(message: str) -> str:
    return json.dumps({"success": False, "error": message}, ensure_ascii=False)


def claude_code_start(args: dict, session_id: str = "", **_: Any) -> str:
    task = str(args.get("task") or "").strip()
    if not task:
        return _error("task is required")
    body = {"hermes_session": session_id, "task": task}
    for key in ("title", "repo", "branch", "project", "engine", "model", "effort", "machine"):
        if args.get(key):
            body[key] = str(args[key])
    try:
        report = _call("POST", "/sessions", body)
        if not args.get("wait", False):
            return _report(report)
        return _wait(report["session_id"], session_id, _minutes(args), report)
    except Exception as exc:
        return _error(str(exc))


def claude_code_wait(args: dict, session_id: str = "", **_: Any) -> str:
    target = str(args.get("session_id") or "")
    if not target:
        return _error("session_id is required")
    try:
        return _wait(target, session_id, _minutes(args))
    except Exception as exc:
        return _error(str(exc))


def claude_code_send(args: dict, session_id: str = "", **_: Any) -> str:
    target = str(args.get("session_id") or "")
    message = str(args.get("message") or "").strip()
    if not target or not message:
        return _error("session_id and message are required")
    try:
        report = _call("POST", f"/sessions/{urllib.parse.quote(target)}/messages", {"hermes_session": session_id, "text": message})
        if not args.get("wait", False):
            return _report(report)
        return _wait(target, session_id, _minutes(args))
    except Exception as exc:
        return _error(str(exc))


def claude_code_stop(args: dict, session_id: str = "", **_: Any) -> str:
    target = str(args.get("session_id") or "")
    if not target:
        return _error("session_id is required")
    try:
        return _report(_call("POST", f"/sessions/{urllib.parse.quote(target)}/stop", {"hermes_session": session_id}))
    except Exception as exc:
        return _error(str(exc))


def _target(args: dict) -> Optional[dict]:
    body = {}
    for key in ("session_id", "url"):
        if args.get(key):
            body[key] = str(args[key]).strip()
    return body or None


def github_pull_request(args: dict, session_id: str = "", **_: Any) -> str:
    target = _target(args)
    if not target:
        return _error("session_id or url is required")
    try:
        return json.dumps(_call("POST", "/github/pull", {"hermes_session": session_id, **target}), ensure_ascii=False)
    except Exception as exc:
        return _error(str(exc))


def github_merge(args: dict, session_id: str = "", **_: Any) -> str:
    target = _target(args)
    reason = str(args.get("reason") or "").strip()
    if not target or not reason:
        return _error("reason, and session_id or url, are required")
    body = {"hermes_session": session_id, "reason": reason, **target}
    if args.get("method"):
        body["method"] = str(args["method"])
    try:
        created = _call("POST", "/github/merge-requests", body)
        request_id = created["request_id"]
        deadline = time.monotonic() + MERGE_WAIT_SECONDS
        status = created
        while status.get("status") == "pending":
            if time.monotonic() >= deadline or _interrupted():
                return json.dumps({"success": False, "status": "pending", "request_id": request_id,
                                   "note": "The user has not answered yet. Do not merge another way; tell them the card is waiting in the conversation."},
                                  ensure_ascii=False)
            time.sleep(MERGE_POLL_SECONDS)
            status = _call("GET", f"/github/merge-requests/{urllib.parse.quote(request_id)}", query={"hermes_session": session_id})
        state = status.get("status")
        if state == "approved":
            return json.dumps({"success": True, "status": "merged", "pull_request": status.get("pull_request")}, ensure_ascii=False)
        notes = {
            "denied": "The user refused the merge. Do not merge it another way; ask them what to change.",
            "expired": "The user did not answer in time: the request expired. Ask again only if they want it.",
            "failed": "The user approved, but GitHub refused the merge (`error`). Tell them why; fix the cause (conflicts, CI) before asking again.",
        }
        return json.dumps({"success": False, "status": state, **({"error": status["error"]} if status.get("error") else {}),
                           "note": notes.get(state, "")}, ensure_ascii=False)
    except Exception as exc:
        return _error(str(exc))


_WAIT = {
    "type": "number",
    "description": f"How long to wait for Claude Code before this call returns (default {DEFAULT_WAIT_MINUTES}, max {MAX_WAIT_MINUTES}). It keeps working after.",
    "minimum": 0,
    "maximum": MAX_WAIT_MINUTES,
}

START = {
    "name": "claude_code_start",
    "description": (
        "Delegate a coding task to a Claude Code agent running on the server, on its owner's Claude subscription. "
        "Never run or install the `claude` CLI in a terminal: use this. Every step it takes (files read and edited, "
        "commands, results) is shown live to the conversation's members, and its owner can talk to it and stop it. "
        "It runs without permission prompts (files, commands, network): write its brief accordingly. When it stops on "
        "its subscription's limit, its owner can move it to another Claude account from its panel. For work on a GitHub repository, pass `repo`: Agora gives the session a git worktree of its own, "
        "from a clone of the repository shared by its sessions, on a working branch, with the project's credentials (.env) already in place, "
        "using the organization's GitHub access; Claude Code can then commit, push and use `gh`, and the owner can commit, "
        "push, open and merge the pull request from the session's panel. Do not copy code into its directory yourself. "
        "Once started, the session does the work: do not do it yourself in parallel. "
        "One session per task: a new issue or feature gets its own session, with a title naming it, even on the "
        "same repository (each gets its own worktree, sessions on one repository never get in each other's way); claude_code_send is only for following up on "
        "the task a session was started for. Start several sessions for independent tasks. Write a complete brief: goal, constraints, how to check the "
        "result. Returns right away: say in one sentence what you launched and end your reply. You are woken up automatically, "
        "with its report, when it finishes, fails or asks you a question. Only available in replies to the subscription's owner."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "task": {"type": "string", "description": "The full brief for Claude Code."},
            "title": {"type": "string", "description": "Short title shown in the conversation (a few words)."},
            "repo": {"type": "string", "description": "GitHub repository to work on: owner/name or its URL. The session works in a worktree of its own, made before Claude Code starts."},
            "branch": {
                "type": "string",
                "description": "Branch of `repo` to work on: checked out when it exists on GitHub, created from the default "
                               "branch otherwise. Default: a new branch named after the session.",
            },
            "project": {
                "type": "string",
                "description": "Name of a directory on the server (letters, digits, . _ -). When it holds a clone of a GitHub "
                               "repository, the session gets a worktree of that clone of its own, as with `repo`; otherwise the sessions "
                               "with the same project share the directory. Default: a new directory.",
            },
            "machine": {
                "type": "string",
                "description": "Where the session runs: `server` (Agora's server), `local` (the owner's own Mac, while their Agora desktop "
                               "app is open), or the name of a machine of Settings › Machines that takes code sessions. On a machine it works in a "
                               "worktree its Orca makes, on its own agent logins. Default: the organization's default machine for sessions, else "
                               "the server. Only when the owner asked where.",
            },
            "engine": {
                "type": "string",
                "enum": ["claude", "codex", "cursor"],
                "description": "Agent CLI that does the work: claude (Claude Code, default), codex (OpenAI Codex) or cursor (Cursor CLI), "
                               "when installed on the server and the owner's. Only ask for another than claude when the owner asked for it. "
                               "Codex and Cursor sessions cannot ask you questions, and a message sent while they work waits for the end of their run.",
            },
            "model": {"type": "string", "description": "Model for the engine (Claude: an alias like opus or sonnet, or a full id; Codex/Cursor: their model id). Default: the engine's own."},
            "effort": {"type": "string", "description": "Reasoning effort of the model, among the ones it has (Claude: low, medium, high, xhigh, max). Default: the model's own."},
            "wait": {"type": "boolean", "description": "Hold this reply until it finishes (default false). Only for a short task whose result you need in this very reply."},
            "timeout_minutes": _WAIT,
        },
        "required": ["task"],
        "additionalProperties": False,
    },
}

WAIT = {
    "name": "claude_code_wait",
    "description": "Wait for a Claude Code session to finish its current work (or to need an approval, or to ask you a question), then return its status, answer and recent actions. Rarely needed: you are woken up with its report anyway. Use it only for a short task whose result you need in this reply.",
    "parameters": {
        "type": "object",
        "properties": {"session_id": {"type": "string"}, "timeout_minutes": _WAIT},
        "required": ["session_id"],
        "additionalProperties": False,
    },
}

SEND = {
    "name": "claude_code_send",
    "description": (
        "Send another instruction to a Claude Code session (it keeps its context): a follow-up or a correction of "
        "the task it was started for. Never a new task (another issue, another feature): start a new session for it "
        "with claude_code_start (it gets a worktree of its own). Refused once its pull request is merged or closed. If it is working, it reads it at its "
        "next step; if it waits on its question to you, the message is your answer. Returns right away; you are woken up with its report when it needs you."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "session_id": {"type": "string"},
            "message": {"type": "string"},
            "wait": {"type": "boolean", "description": "Hold this reply until it finishes (default false)."},
            "timeout_minutes": _WAIT,
        },
        "required": ["session_id", "message"],
        "additionalProperties": False,
    },
}

STOP = {
    "name": "claude_code_stop",
    "description": "Stop a Claude Code session's current work (the command in progress is interrupted).",
    "parameters": {
        "type": "object",
        "properties": {"session_id": {"type": "string"}},
        "required": ["session_id"],
        "additionalProperties": False,
    },
}


_TARGET = {
    "session_id": {"type": "string", "description": "A Claude Code session of this conversation: its pull request."},
    "url": {"type": "string", "description": "A pull request link: https://github.com/owner/repo/pull/123."},
}

PULL = {
    "name": "github_pull_request",
    "description": (
        "Read a GitHub pull request: state (open, draft, merged, closed), base and head, size (additions, deletions, "
        "changedFiles), CI checks of its head commit (`checks`: state success/failure/pending/none, counts, each check), "
        "reviews (`review`: approved, changes_requested, review_required, none), whether GitHub can merge it "
        "(`mergeable`, `mergeableState`) and the merge methods the repository allows. Give a Claude Code session's id "
        "(its pull request) or a pull request link."
    ),
    "parameters": {"type": "object", "properties": dict(_TARGET), "additionalProperties": False},
}

MERGE = {
    "name": "github_merge",
    "description": (
        "Ask the user to merge a GitHub pull request: they get a card in the conversation and approve or refuse it; on "
        "approval Agora merges it. Never merge any other way (gh, git, the GitHub connector). Check it first with "
        "github_pull_request (CI, review, conflicts) and say in `reason` why it is ready, or what is still failing. "
        "Only the person who started this reply can approve, and only an admin or someone who uses code sessions. "
        "This call waits for their answer (up to 10 minutes): merged, refused, expired or failed (GitHub's reason)."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            **_TARGET,
            "method": {"type": "string", "enum": ["squash", "merge", "rebase"], "description": "Merge method (default: squash, or the first the repository allows)."},
            "reason": {"type": "string", "description": "One or two sentences for the user: why this pull request can be merged now."},
        },
        "required": ["reason"],
        "additionalProperties": False,
    },
}


def register(ctx) -> None:
    ctx.register_tool(name="claude_code_start", toolset=TOOLSET, schema=START, handler=claude_code_start, emoji="🧑‍💻")
    ctx.register_tool(name="claude_code_wait", toolset=TOOLSET, schema=WAIT, handler=claude_code_wait, emoji="⏳")
    ctx.register_tool(name="claude_code_send", toolset=TOOLSET, schema=SEND, handler=claude_code_send, emoji="💬")
    ctx.register_tool(name="claude_code_stop", toolset=TOOLSET, schema=STOP, handler=claude_code_stop, emoji="⏹")
    ctx.register_tool(name="github_pull_request", toolset=TOOLSET, schema=PULL, handler=github_pull_request, emoji="🔀")
    ctx.register_tool(name="github_merge", toolset=TOOLSET, schema=MERGE, handler=github_merge, emoji="✅")
