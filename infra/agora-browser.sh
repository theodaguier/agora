#!/bin/sh
# agora-browser: the lasting Chromium of a Claude Code session, installed as /usr/local/bin/agora-browser
# (api-runtime.Dockerfile). Prints its DevTools endpoint (http://127.0.0.1:<port>), starting it when needed.
#
# Claude Code stops everything it started when its reply ends: a browser launched by the session's
# scripts closes with it, and the conversation's screen goes blank. This one runs in a session of its
# own, out of that process tree, so it stays on the last page between replies; every call returns the
# same browser. Launched through the image's Chromium, it records itself for the screen
# (infra/chromium-screen.sh); the API stops it once the session has been idle a while (code-sessions.ts).

[ -n "$AGORA_SCREEN" ] || { echo "agora-browser: only in a Claude Code session of Agora" >&2; exit 1; }

profile="${TMPDIR:-/tmp}/$(basename "$AGORA_SCREEN")-browser"
ready="$profile/DevToolsActivePort"

endpoint() {
  port="$(head -n 1 "$ready" 2>/dev/null)"
  case "$port" in "" | *[!0-9]*) return 1 ;; esac
  curl -fs -m 2 "http://127.0.0.1:$port/json/version" > /dev/null || return 1
  echo "http://127.0.0.1:$port"
}

# AGORA_BROWSER_PROXY (apps/api browser-exit.ts): the way out to the internet chosen in Settings › Browser,
# empty for straight out. A browser started with another one is restarted with this one.
proxy="${AGORA_BROWSER_PROXY:-}"
if running="$(endpoint)"; then
  [ "$(cat "$profile/agora-proxy" 2>/dev/null)" = "$proxy" ] && { echo "$running"; exit 0; }
  pkill -f -- "--user-data-dir=$profile" 2>/dev/null
  tries=0
  while [ "$tries" -lt 25 ] && endpoint > /dev/null; do sleep 0.2; tries=$((tries + 1)); done
fi

mkdir -p "$profile"
printf '%s' "$proxy" > "$profile/agora-proxy"
# A previous one killed without cleaning up leaves its lock: Chromium would hand over to it and exit.
rm -f "$profile/SingletonLock" "$profile/SingletonSocket" "$profile/SingletonCookie"
chromium="${CHROMIUM_PATH:-/usr/local/bin/chromium}"
# Headless, Chromium says so in its user agent ("HeadlessChrome") and in navigator.webdriver: many sites
# refuse it a page or a sign-in. It introduces itself as the desktop Chrome of the same version instead.
major="$("$chromium" --version 2>/dev/null | grep -oE '[0-9]+\.[0-9.]+' | head -n 1 | cut -d. -f1)"
case "$(uname -s)" in
  Darwin) platform="Macintosh; Intel Mac OS X 10_15_7" ;;
  *) platform="X11; Linux x86_64" ;;
esac
set -- --headless=new --no-sandbox --no-first-run --no-default-browser-check --disable-blink-features=AutomationControlled
[ -n "$proxy" ] && set -- "$@" "--proxy-server=$proxy"
[ -n "$major" ] && set -- "$@" "--user-agent=Mozilla/5.0 ($platform) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/$major.0.0.0 Safari/537.36"
# setsid: out of the caller's session (Linux); macOS has none, the browser is still detached by `&`.
$(command -v setsid) "$chromium" "$@" --remote-debugging-port=0 --user-data-dir="$profile" --window-size=1280,800 about:blank \
  < /dev/null > /dev/null 2>&1 &

tries=0
while [ "$tries" -lt 75 ]; do
  sleep 0.2
  endpoint && exit 0
  tries=$((tries + 1))
done
echo "agora-browser: Chromium did not start" >&2
exit 1
