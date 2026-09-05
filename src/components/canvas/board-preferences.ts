import "client-only";

import { useSyncExternalStore } from "react";

/**
 * What this browser remembers about how the BOARD behaves.
 *
 * Its own module rather than more of `component-preferences.ts`, which is about
 * choosing a component; this is about drawing. Same category and the same test:
 * neither is Design data. Invariant 12 bans storage that lets somebody use the
 * tool across a reload with no account, and names the carve-out both sit in —
 * "which panel is open, the grid step, theme". Clearing this loses a preference
 * and no design.
 */

const KEEP_ROUTES_KEY = "kzkt.board.keepRoutes";

const read = (key: string, fallback: boolean): boolean => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as boolean);
  } catch {
    return fallback;
  }
};

const write = (key: string, value: boolean): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage refused. The preference is lost and nothing else is.
  }
};

const listeners = new Set<() => void>();

/**
 * Keyed rather than a field per preference, which is the third one's doing.
 *
 * `localStorage` is synchronous but not free, and `useSyncExternalStore` calls
 * its snapshot on every render — so the value has to be held between writes or
 * the board reads the disk at frame rate. Cleared whole on any change, because
 * a write to one key can only invalidate that key and clearing three entries
 * costs nothing next to getting the bookkeeping wrong.
 */
const cache = new Map<string, boolean>();

const announce = (): void => {
  cache.clear();
  listeners.forEach((listen) => {
    listen();
  });
};

/** One remembered boolean, read through the cache above. */
const booleanSnapshot = (key: string, fallback: boolean) => (): boolean => {
  const held = cache.get(key);
  if (held !== undefined) return held;

  const value = read(key, fallback);
  cache.set(key, value);
  return value;
};

const subscribe = (listen: () => void): (() => void) => {
  listeners.add(listen);
  // Another tab writing the same key, which `component-preferences` also honours.
  window.addEventListener("storage", announce);
  return () => {
    listeners.delete(listen);
    window.removeEventListener("storage", announce);
  };
};

/**
 * Whether an edge keeps the bends somebody drew when a node it touches moves.
 *
 * **Off by default, and the default is the interesting half.** `EdgeRoute.via`
 * states the policy in its own docstring — _"drop an edge's waypoints when
 * either of its nodes moves — translating them proportionally sounds kinder and
 * produces a route nobody chose"_ — and that is right for a route the LAYOUT
 * wrote, which is every route until somebody drags a bend. A generated corridor
 * describes where the nodes were; once they move it describes nothing.
 *
 * It is wrong for a route somebody drew. Hand-tuning a bend and then losing it
 * to an unrelated nudge is the kind of thing that stops people tuning anything,
 * so the preference exists — but it stays off by default, because the common
 * case is still a design whose routes it has never been asked about.
 */
const keepRoutesSnapshot = booleanSnapshot(KEEP_ROUTES_KEY, false);

export const useKeepsRoutesOnMove = (): boolean =>
  useSyncExternalStore(subscribe, keepRoutesSnapshot, () => false);

export const setKeepsRoutesOnMove = (keep: boolean): void => {
  write(KEEP_ROUTES_KEY, keep);
  announce();
};

/** For the board's own controls, which read outside React. */
export const keepsRoutesOnMove = (): boolean => keepRoutesSnapshot();

const BOTTOM_PANEL_KEY = "kzkt.panel.bottomOpen";
const INSPECTOR_KEY = "kzkt.panel.inspectorOpen";

/**
 * Whether the panel at the bottom is open, remembered across reloads.
 *
 * **Exactly the carve-out invariant 12 names** — "which panel is open" is its
 * own example — and it earns the storage the same way: somebody who collapsed
 * the issues list to see the board did not mean "until I refresh". A panel that
 * comes back every load is a control the reader has to operate twice.
 */
const bottomPanelSnapshot = booleanSnapshot(BOTTOM_PANEL_KEY, true);

export const useIsBottomPanelOpen = (): boolean =>
  useSyncExternalStore(subscribe, bottomPanelSnapshot, () => true);

export const setBottomPanelOpen = (open: boolean): void => {
  write(BOTTOM_PANEL_KEY, open);
  announce();
};

/**
 * Whether the inspector opens when something is selected.
 *
 * Not "is it open now" — that still follows the selection, because a panel of
 * fields about nothing is worse than no panel. This is the standing answer to
 * whether a selection should bring it back, which the session already honoured
 * between selections and lost on every reload.
 */
const inspectorSnapshot = booleanSnapshot(INSPECTOR_KEY, true);

export const useOpensInspectorOnSelect = (): boolean =>
  useSyncExternalStore(subscribe, inspectorSnapshot, () => true);

export const setOpensInspectorOnSelect = (open: boolean): void => {
  write(INSPECTOR_KEY, open);
  announce();
};
