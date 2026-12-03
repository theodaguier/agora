import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { inboxQuery } from "./queries";

/**
 * What the app tells the system around it, through the standard web APIs: the desktop app
 * (apps/desktop) implements them natively; an installed web app, or a browser that was allowed,
 * gets them too. Nothing here asks for a permission: a tab that never granted one stays as it is.
 */

/**
 * In the desktop app the sidebar header's row starts after the traffic lights (`desktop-app:` in
 * index.css): the sidebars are this much wider, so the organization's name keeps its room.
 */
export const LIGHTS_WIDTH = document.documentElement.classList.contains("desktop-app") ? 40 : 0;

/** The unread inbox count on the app's icon (the Dock, for the desktop app). */
export function useAppBadge() {
  const unread = useQuery(inboxQuery()).data?.unread ?? 0;
  useEffect(() => {
    if (!("setAppBadge" in navigator)) return;
    void (unread ? navigator.setAppBadge(unread) : navigator.clearAppBadge()).catch(() => {});
  }, [unread]);
}

/** When each conversation last notified: a reply in several messages is one notification. */
const lastNotified = new Map<string, number>();
const QUIET_MS = 20_000;

/**
 * A system notification, while the window isn't the one in front (when it is, the toast says it).
 * `tag` groups what is about the same thing.
 */
export function notifySystem(title: string, body: string, tag: string) {
  if (document.hasFocus() || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const now = Date.now();
  if (now - (lastNotified.get(tag) ?? 0) < QUIET_MS) return;
  lastNotified.set(tag, now);
  try {
    new Notification(title, { body: body.length > 180 ? `${body.slice(0, 179)}…` : body, tag });
  } catch {}
}
