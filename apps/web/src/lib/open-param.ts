import { useNavigate, useSearch } from "@tanstack/react-router";

/**
 * What a two-pane page has open on its right (a discussion, a session, an agent…), kept in the URL as
 * `?open=<id>`: a reload or a shared link lands on it, and on a phone the back button closes it.
 * Replaces the history entry, so moving through a list doesn't pile up back steps.
 */
export function useOpenParam(): [string | undefined, (id: string | undefined) => void] {
  const open = useSearch({ strict: false, select: (s) => (typeof (s as { open?: unknown }).open === "string" ? (s as { open: string }).open : undefined) });
  const navigate = useNavigate();
  const set = (id: string | undefined) =>
    // Any page may carry it, so it isn't one route's typed search: the reducer is typed loosely on purpose.
    void navigate({ to: ".", search: ((prev: Record<string, unknown>) => ({ ...prev, open: id })) as never, replace: true });
  return [open, set];
}
