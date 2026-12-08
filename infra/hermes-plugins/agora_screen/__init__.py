"""agora_screen — lets Agora members watch the browser an agent drives.

Hermes's browser tools run a headless Chromium per task (agent-browser), under
a random session name. After each `browser_*` call, this plugin records which
DevTools (CDP) endpoint belongs to the Agora session that made it:

    <root HERMES_HOME>/agora-screen/<session_id>.json   {"cdp": "http://127.0.0.1:<port>", ...}

The Agora API shares the gateway's network, reads that file only while someone
has the screen open, and streams the page from the endpoint (Page.startScreencast).
Nothing is launched here: no viewer, no cost; no browser, no file.

While someone watches, Agora touches `agora-screen/watching/<conversation id>`, and the browser is
kept open: Hermes closes an idle one after `browser.inactivity_timeout`, a person logging in on the
screen would lose the page mid-way.

Only sessions opened by Agora (`agora-…`) are recorded. Everything is
best-effort: a failure means no screen, never a failed tool call.
"""

from __future__ import annotations

import json
import logging
import os
import contextvars
import re
import threading
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, Optional

logger = logging.getLogger(__name__)

SESSION_PREFIX = "agora-"
SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,200}$")
STALE_AFTER = 24 * 3600
WATCH_DIR = "watching"
WATCH_FRESH = 90  # seconds since Agora last touched the watch file
KEEP_EVERY = 30  # well under Hermes's idle timeout (120 s by default)
CONVERSATION = re.compile(r"^agora-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})")

_lock = threading.Lock()
_in_flight: set = set()
# session_id -> (agent-browser session name, CDP endpoint, cache key, context): one lookup per browser.
_known: Dict[str, tuple] = {}
_keeper_started = False


def _root_home() -> Path:
    from hermes_constants import get_hermes_home

    home = get_hermes_home()
    return home.parent.parent if home.parent.name == "profiles" else home


def screen_dir() -> Path:
    return _root_home() / "agora-screen"


def _session_keys(tool_name: str, task_id: str, args: Any) -> list:
    """Keys the browser of this call may be cached under, most likely first. Read on the agent's
    thread: under a gateway serving several profiles, Hermes suffixes them with the profile
    (`<task>@<profile home>`), a context variable a worker thread doesn't see."""
    keys = []
    if tool_name == "browser_exec":
        # Browser Use mode (Hermes's default since its CLI ships): `browser_exec` keys the browser
        # by the session name the model passed, else by the task.
        try:
            from tools import browser_use_cli as bu

            session = str((args or {}).get("session") or "") if isinstance(args, dict) else ""
            keys.append(bu._backend_cache_key(task_id, session))
        except Exception as exc:
            logger.debug("agora_screen: browser_exec key: %s", exc)
    try:
        from hermes_constants import get_hermes_home_override, hermes_home_key

        if get_hermes_home_override() is not None:
            keys.append(f"{task_id}@{hermes_home_key()}")
    except Exception as exc:
        logger.debug("agora_screen: profile key: %s", exc)
    keys.append(task_id)
    return [k for i, k in enumerate(keys) if k and k not in keys[:i]]


def _session_info(keys: list) -> Optional[tuple]:
    """(cache key, session info) of the first key Hermes has a browser under."""
    from tools import browser_tool as bt

    with bt._cleanup_lock:
        for key in keys:
            key = bt._last_active_session_key.get(key) or key
            info = bt._active_sessions.get(key)
            if info:
                return key, dict(info)
    return None


# Browser helpers, split out of tools/browser_tool.py in Hermes's September 2026 decomposition.
_HELPER_MODULES = ("tools.browser_tool_session", "tools.browser_tool_install", "tools.browser_tool")


def _helper(name: str):
    import importlib

    for module in _HELPER_MODULES:
        try:
            fn = getattr(importlib.import_module(module), name, None)
        except ImportError:
            continue
        if callable(fn):
            return fn
    raise AttributeError(f"Hermes browser helper {name} not found")


def _hermes_cdp(key: str) -> Optional[str]:
    """CDP endpoint of the browser Hermes runs under `key`, asked through Hermes's own agent-browser
    call (the one `browser_exec` makes on every run). A call of our own, without Hermes's flags and
    environment (Chromium's sandbox arguments), made the daemon relaunch its browser blank: the agent's
    page vanished the moment it was recorded (2026-12-08). Also refreshes the browser's idle timers."""
    res = _helper("_run_browser_command")(key, "get", ["cdp-url"], timeout=15)
    url = str(((res or {}).get("data") or {}).get("cdpUrl") or "") if (res or {}).get("success") else ""
    m = re.match(r"^wss?://(?:127\.0\.0\.1|localhost):(\d+)", url)
    return f"http://127.0.0.1:{m.group(1)}" if m else None


def _cdp_for(key: str, info: Dict[str, Any]) -> Optional[str]:
    remote = str(info.get("cdp_url") or "")
    m = re.match(r"^(?:ws|http)s?://(127\.0\.0\.1|localhost):(\d+)", remote)
    if m:
        return f"http://127.0.0.1:{m.group(2)}"
    if remote:
        return None  # Cloud browser: not reachable from Agora.
    return _hermes_cdp(key)


def _write(session_id: str, session_name: str, cdp: str) -> None:
    folder = screen_dir()
    folder.mkdir(parents=True, exist_ok=True)
    tmp = folder / f".{session_id}.tmp"
    tmp.write_text(json.dumps({
        "cdp": cdp,
        "session": session_name,
        "at": datetime.now(timezone.utc).isoformat(),
    }))
    tmp.replace(folder / f"{session_id}.json")
    cutoff = time.time() - STALE_AFTER
    for f in folder.glob("*.json"):
        try:
            if f.stat().st_mtime < cutoff:
                f.unlink()
        except OSError:
            pass


def _answers(cdp: str) -> bool:
    try:
        with urllib.request.urlopen(f"{cdp}/json/version", timeout=1) as res:
            return res.status == 200
    except Exception:
        return False


def _touch(session_id: str) -> None:
    try:
        os.utime(screen_dir() / f"{session_id}.json")
    except OSError:
        pass


def record(session_id: str, keys: list, context: contextvars.Context) -> None:
    try:
        found = _session_info(keys)
        if not found:
            return
        key, info = found
        name = str(info.get("session_name") or info.get("cdp_url") or "")
        known = _known.get(session_id)
        # Same session name, same browser, unless it was relaunched (Browser Use mode starts a new
        # Chromium under the same name after its idle timeout): then its port changed.
        if known and known[0] == name and _answers(known[1]):
            _known[session_id] = (name, known[1], key, context)
            _touch(session_id)
            return
        cdp = _cdp_for(key, info)
        if not cdp:
            return
        _known[session_id] = (name, cdp, key, context)
        _write(session_id, name, cdp)
    except Exception as exc:  # never break the agent for a preview
        logger.debug("agora_screen: %s", exc)
    finally:
        with _lock:
            _in_flight.discard(session_id)


def _watched(session_id: str) -> bool:
    m = CONVERSATION.match(session_id)
    try:
        return bool(m) and time.time() - (screen_dir() / WATCH_DIR / m.group(1)).stat().st_mtime < WATCH_FRESH
    except OSError:
        return False


def _keep(session_id: str) -> None:
    known = _known.get(session_id)
    if not known or len(known) < 4 or not _watched(session_id):
        return
    if not _answers(known[1]):
        _known.pop(session_id, None)  # closed: never relaunch a browser for a viewer
        return
    _hermes_cdp(known[2])


def _keep_watched_open() -> None:
    while True:
        time.sleep(KEEP_EVERY)
        for session_id in list(_known):
            known = _known.get(session_id)
            if not known or len(known) < 4:
                continue
            try:
                # Under the profile the browser belongs to: Hermes resolves its paths from it.
                known[3].copy().run(_keep, session_id)
            except Exception as exc:
                logger.debug("agora_screen: keep %s: %s", session_id, exc)


def on_post_tool_call(tool_name: str = "", session_id: str = "", task_id: str = "", args: Any = None, **_: Any) -> None:
    if not str(tool_name).startswith("browser_") or not str(session_id).startswith(SESSION_PREFIX):
        return
    if str(tool_name) == "browser_close":
        _known.pop(str(session_id), None)
        return  # asking for its endpoint would launch it again
    if not SAFE_ID.match(session_id):
        return
    keys = _session_keys(str(tool_name), str(task_id or session_id), args)
    with _lock:
        if session_id in _in_flight:
            return
        _in_flight.add(session_id)
    # Off the agent's thread (the lookup can spawn the agent-browser CLI), in its context: the browser
    # helpers resolve the profile's paths from it.
    context = contextvars.copy_context()
    threading.Thread(target=context.copy().run, args=(record, session_id, keys, context), name="agora-screen",
                     daemon=True).start()


def register(ctx) -> None:
    global _keeper_started
    ctx.register_hook("post_tool_call", on_post_tool_call)
    with _lock:
        if _keeper_started:
            return
        _keeper_started = True
    threading.Thread(target=_keep_watched_open, name="agora-screen-keep", daemon=True).start()
