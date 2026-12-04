import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type RefObject } from "react";

/**
 * Keyboard shortcuts. `mod` is ⌘ on Apple devices and Ctrl elsewhere. `shift` left
 * undefined is ignored, so "?" matches whichever layout needs Shift for it.
 * Combined with ⌘, only letters: punctuation moves between layouts (AZERTY needs Shift
 * for "." and "/") and ⌘ changes what the browser reports for it.
 * `typing: false` skips the shortcut while a field has the focus (single-key shortcuts).
 * `ctrl` is the Control key itself, on every platform (⌃ on a Mac, beside ⌘ which stays free).
 * A digit matches by its physical key too: on AZERTY, ⌃1 reports "&".
 */
export type Shortcut = { key: string; mod?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean; typing?: false };

export const isApple = /Mac|iPhone|iPad/.test(navigator.userAgent);

export const shortcuts = {
  palette: { key: "k", mod: true },
  newConversation: { key: "o", mod: true, shift: true },
  previousConversation: { key: "ArrowUp", alt: true },
  nextConversation: { key: "ArrowDown", alt: true },
  togglePanel: { key: "i", mod: true },
  // Handled by the shadcn SidebarProvider; listed here for tooltips and the help sheet.
  toggleSidebar: { key: "b", mod: true },
  searchConversation: { key: "f", mod: true, shift: false },
  settings: { key: ",", mod: true },
  help: { key: "?", typing: false },
  // Not ⌃Tab (the browser keeps it for its own tabs) nor ⌃← / ⌃→ (macOS switches desktops).
  nextTab: { key: "ArrowRight", ctrl: true, alt: true },
  previousTab: { key: "ArrowLeft", ctrl: true, alt: true },
  // Decisions (approvals, plans, questions), as in Cursor: the main answer, the refusal, and stopping the agent.
  accept: { key: "Enter", mod: true, shift: false },
  reject: { key: "Backspace", mod: true, shift: false },
  stop: { key: "Backspace", mod: true, shift: true },
} satisfies Record<string, Shortcut>;

/** ⌃1 to ⌃9: the code session tab n, ⌃9 the last one (as in browsers). */
export const tabShortcut = (n: number): Shortcut => ({ key: String(n), ctrl: true });

export function matches(e: KeyboardEvent, s: Shortcut) {
  const ctrl = !!s.ctrl || (!isApple && !!s.mod);
  const meta = isApple && !!s.mod;
  if (e.ctrlKey !== ctrl || e.metaKey !== meta || !!s.alt !== e.altKey) return false;
  if (s.shift !== undefined && s.shift !== e.shiftKey) return false;
  if (/^\d$/.test(s.key) && e.code === `Digit${s.key}`) return true;
  // With ⌥ on a Mac, `key` is the composed character (⌥B → "∫"): fall back to the physical key.
  return e.key.toLowerCase() === s.key.toLowerCase() || (e.altKey && e.code === `Key${s.key.toUpperCase()}`);
}

/** Runs `handler` on the shortcut, anywhere in the page, including while typing. */
export function useShortcut(shortcut: Shortcut, handler: (e: KeyboardEvent) => void, enabled = true) {
  const latest = useRef(handler);
  useLayoutEffect(() => {
    latest.current = handler;
  });
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || !matches(e, shortcut)) return;
      if (shortcut.typing === false && (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]")) return;
      e.preventDefault();
      latest.current(e);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcut, enabled]);
}

const keyLabels: Record<string, string> = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Enter: "↵", Escape: "Esc", Tab: "Tab", Backspace: isApple ? "⌫" : "Backspace" };

/** Keys to display, in the platform's order: ["⌘", "⇧", "O"] or ["Ctrl", "Shift", "O"]. */
export function shortcutKeys(s: Shortcut): string[] {
  const keys: string[] = [];
  if (isApple) {
    if (s.ctrl) keys.push("⌃");
    if (s.alt) keys.push("⌥");
    if (s.shift) keys.push("⇧");
    if (s.mod) keys.push("⌘");
  } else {
    if (s.mod || s.ctrl) keys.push("Ctrl");
    if (s.alt) keys.push("Alt");
    if (s.shift) keys.push("Shift");
  }
  keys.push(keyLabels[s.key] ?? s.key.toUpperCase());
  return keys;
}

/**
 * What a decision on screen answers to (Figma « Raccourcis clavier · valider les actions »): ⌘↵ its main
 * answer, ⌘⌫ its refusal, 1–9 its options. One decision answers: the one mounted last, a copy shown in
 * the thread (`inline`) only when the same decision isn't open in its own pane, so two blocks never act on one key. ⌘↵ works while typing (the composer's Enter still sends);
 * ⌘⌫ only from an empty field, where it deletes nothing; digits only outside fields.
 */
export type DecisionKeys = { accept?: () => void; reject?: () => void; options?: (() => void)[] };

const decisions: { current: DecisionKeys; inline: boolean }[] = [];

const inField = (el: HTMLElement) => !!el.closest?.("input, textarea, select, [contenteditable]");
const fieldHasText = (el: HTMLElement) =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el.value !== "" : el.isContentEditable ? !!el.textContent : false;

function onDecisionKey(e: KeyboardEvent) {
  const keys = (decisions.findLast((d) => !d.inline) ?? decisions.at(-1))?.current;
  const target = e.target as HTMLElement;
  // A dialog, a menu or a list in front of it keeps its own keys.
  if (!keys || e.isComposing || target.closest?.("[role=dialog], [role=alertdialog], [role=menu], [role=listbox]")) return;
  let action: (() => void) | undefined;
  if (matches(e, shortcuts.accept)) action = keys.accept;
  else if (matches(e, shortcuts.reject)) action = fieldHasText(target) ? undefined : keys.reject;
  else if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[1-9]$/.test(e.key) && !inField(target)) action = keys.options?.[Number(e.key) - 1];
  if (!action) return;
  // Before the composer's own Enter (which would send what it holds) and Backspace.
  e.preventDefault();
  e.stopPropagation();
  action();
}

/** Gives the keys of a decision to `keys` while it is on screen and `enabled` (it can be answered, nothing pending). */
export function useDecisionKeys(keys: DecisionKeys, enabled = true, inline = false) {
  const latest = useRef(keys);
  useLayoutEffect(() => {
    latest.current = keys;
  });
  useEffect(() => {
    if (!enabled) return;
    const entry = {
      inline,
      get current() {
        return latest.current;
      },
    };
    if (!decisions.length) window.addEventListener("keydown", onDecisionKey, true);
    decisions.push(entry);
    return () => {
      decisions.splice(decisions.indexOf(entry), 1);
      if (!decisions.length) window.removeEventListener("keydown", onDecisionKey, true);
    };
  }, [enabled, inline]);
}

/**
 * ⌘⇧⌫ stops an agent at work. Several composers can offer it at once (the discussion's, a session's
 * beside it): the one holding the focus stops, otherwise the one shown last.
 */
const stoppers: { anchor: RefObject<HTMLElement | null>; stop: RefObject<() => void> }[] = [];

function onStopKey(e: KeyboardEvent) {
  if (e.isComposing || !matches(e, shortcuts.stop)) return;
  const target = e.target as Node;
  const s = stoppers.findLast((x) => x.anchor.current?.closest("form")?.contains(target)) ?? stoppers.at(-1);
  if (!s) return;
  e.preventDefault();
  s.stop.current();
}

/** Gives ⌘⇧⌫ to `stop` while `enabled`; `anchor` is an element inside its composer. */
export function useStopKey(anchor: RefObject<HTMLElement | null>, stop: () => void, enabled: boolean) {
  const latest = useRef(stop);
  useLayoutEffect(() => {
    latest.current = stop;
  });
  useEffect(() => {
    if (!enabled) return;
    const entry = { anchor, stop: latest };
    if (!stoppers.length) window.addEventListener("keydown", onStopKey);
    stoppers.push(entry);
    return () => {
      stoppers.splice(stoppers.indexOf(entry), 1);
      if (!stoppers.length) window.removeEventListener("keydown", onStopKey);
    };
  }, [anchor, enabled]);
}

/** Which of the palette and the shortcuts list is open. Opened from the keyboard or the user menu. */
type Overlay = "palette" | "help" | null;
let current: Overlay = null;
const listeners = new Set<() => void>();

export function setOverlay(overlay: Overlay) {
  current = overlay;
  listeners.forEach((l) => l());
}

export function useOverlay() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}
