// Runs before every page of the main window (the instance's web app, or the connect page).
// The web app stays a web app: this only gives it what a browser tab doesn't have.
(function () {
  if (window.__AGORA_DESKTOP__) return;
  window.__AGORA_DESKTOP__ = true;

  // The web app's `desktop-app:` variant: room for the traffic lights, nothing else changes.
  document.documentElement.classList.add("desktop-app");

  const invoke = (cmd, args) => window.__TAURI_INTERNALS__?.invoke(cmd, args).catch(() => {});

  // The Badging API (what an installed web app uses) shows on the Dock icon.
  navigator.setAppBadge = (count) => invoke("plugin:window|set_badge_count", { value: count ? Math.min(count, 9999) : null });
  navigator.clearAppBadge = () => invoke("plugin:window|set_badge_count", { value: null });

  // The agents' browser on this Mac (local_browser.rs): while signed in, the app gets a one-minute
  // ticket from the instance and opens its socket with it; checked again now and then to reconnect.
  const lendBrowser = async () => {
    if (!location.protocol.startsWith("http") || !(await invoke("local_browser_wanted"))) return;
    const res = await fetch("/api/local-browser/ticket", { method: "POST", credentials: "same-origin" }).catch(() => null);
    const ticket = res?.ok ? (await res.json().catch(() => ({}))).ticket : null;
    if (ticket) invoke("local_browser_connect", { ticket });
  };
  lendBrowser();
  setInterval(lendBrowser, 20_000);

  // The window has no title bar: its top band (down to the sidebar header's row) moves it, as one
  // would. Anything one can click, type in, drag or resize there keeps its own behaviour.
  const BAND = 52;
  const INTERACTIVE =
    "button, a, input, textarea, select, label, summary, [role=button], [role=tab], [role=menuitem], [role=option], [role=separator], [role=slider], [contenteditable=''], [contenteditable=true], [draggable=true], [data-no-drag]";
  const passive = (target) =>
    target instanceof Element && !target.closest(INTERACTIVE) && ["auto", "default"].includes(getComputedStyle(target).cursor);

  document.addEventListener(
    "mousedown",
    (e) => {
      if (e.button !== 0 || e.clientY > BAND || !passive(e.target)) return;
      e.preventDefault();
      if (e.detail === 2) invoke("plugin:window|internal_toggle_maximize");
      else invoke("plugin:window|start_dragging");
    },
    true,
  );
})();
