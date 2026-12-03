"""agora_triggers — the triggers an agent sets up to wake itself up.

The triggers live in the Agora API (apps/api/src/trigger-tools.ts). A bot creates,
changes and deletes its own, for the person it is replying to, during a turn that
person started: on a schedule (Agora starts it at those times) or with an address
an outside service calls.

The API listens on 127.0.0.1 (same network as the gateway) and wrote, when it
started, its URL and a token to `<root HERMES_HOME>/agora-triggers/api.json`, and
the tools' schemas to `tools.json` next to it: this plugin declares exactly what
the API serves. Each call names the Hermes session it comes from.
"""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict

logger = logging.getLogger(__name__)

TOOLSET = "agora_triggers"


def _dir() -> Path:
    from hermes_constants import get_hermes_home

    home = get_hermes_home()
    root = home.parent.parent if home.parent.name == "profiles" else home
    return root / "agora-triggers"


def _error(message: str) -> str:
    return json.dumps({"success": False, "error": message}, ensure_ascii=False)


def _call(name: str, args: dict, session_id: str) -> str:
    api = json.loads((_dir() / "api.json").read_text())
    body = json.dumps({"hermes_session": session_id, "name": name, "arguments": args}).encode()
    req = urllib.request.Request(api["url"] + "/call", data=body, method="POST", headers={
        "Authorization": f"Bearer {api['token']}",
        "Content-Type": "application/json",
    })
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.loads(res.read() or b"{}").get("text", "")
    except urllib.error.HTTPError as err:
        try:
            payload = json.loads(err.read() or b"{}")
        except ValueError:
            payload = {}
        return _error(payload.get("message") or payload.get("error") or f"HTTP {err.code}")


def _handler(name: str) -> Callable[..., str]:
    def handle(args: dict, session_id: str = "", **_: Any) -> str:
        try:
            return _call(name, args or {}, session_id)
        except Exception as exc:
            return _error(str(exc))

    return handle


def register(ctx) -> None:
    try:
        tools = json.loads((_dir() / "tools.json").read_text())
    except Exception as exc:
        logger.warning("agora_triggers: no tool schemas yet (%s)", exc)
        return
    for tool in tools:
        schema: Dict[str, Any] = {"name": tool["name"], "description": tool["description"], "parameters": tool["inputSchema"]}
        ctx.register_tool(name=tool["name"], toolset=TOOLSET, schema=schema, handler=_handler(tool["name"]), emoji="⚡")
