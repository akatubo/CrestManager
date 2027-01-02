import { useSyncExternalStore } from "react";
import { notifyManager } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";

const REFRESH_MS = 5 * 60_000, RETRY_MS = 60_000, IDLE_MS = 30 * 60_000;
// Not figures anyone reads, and they aren't asked for again when a list is.
const QUIET = ["/api/user", "/api/push/key", "push-is-on"];

const shown = () => queryClient.getQueryCache().getAll().filter((query) => query.isActive() && query.state.data !== undefined && !QUIET.includes(String(query.queryKey[0])));

/** As one piece of text, so screens only redraw when it changes: when the oldest figure loaded, whether it's being refreshed, whether that failed. */
const snapshot = () => {
  const queries = shown();
  return [
    queries.length ? Math.min(...queries.map((query) => query.state.dataUpdatedAt)) : 0,
    Number(queries.some((query) => query.state.fetchStatus === "fetching")),
    Number(queries.some((query) => query.state.isInvalidated && query.state.fetchStatus === "idle")),
  ].join();
};
export function useFreshness() {
  const [at, busy, failed] = useSyncExternalStore((change) => queryClient.getQueryCache().subscribe(notifyManager.batchCalls(change)), snapshot).split(",").map(Number);
  return { at, busy: !!busy, failed: !!failed };
}

export const refresh = () => queryClient.invalidateQueries();

/**
 * Keeps an open page up to date. It waits while a form is open, so nothing
 * someone is filling in can change, and stops when nobody has touched the
 * screen for half an hour.
 */
export function keepFresh() {
  let touched = Date.now(), tried = Date.now();
  for (const event of ["pointerdown", "keydown", "scroll"]) addEventListener(event, () => { touched = Date.now(); }, { passive: true, capture: true });
  setInterval(() => {
    const now = Date.now(), [at, busy] = snapshot().split(",").map(Number);
    // On a weak signal an answer can take over a minute. Asking again would drop it.
    if (!at || busy || now - at < REFRESH_MS || now - tried < RETRY_MS || now - touched > IDLE_MS) return;
    if (document.hidden || !navigator.onLine || queryClient.isMutating() || document.querySelector("form, [role=dialog], [role=alertdialog]")) return;
    tried = now;
    void refresh();
  }, 15_000);
}
