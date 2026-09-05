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
const cache: { keepRoutes: boolean | undefined } = { keepRoutes: undefined };

const announce = (): void => {
  cache.keepRoutes = undefined;
  listeners.forEach((listen) => {
    listen();
  });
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
const keepRoutesSnapshot = (): boolean => {
  cache.keepRoutes ??= read(KEEP_ROUTES_KEY, false);
  return cache.keepRoutes;
};

export const useKeepsRoutesOnMove = (): boolean =>
  useSyncExternalStore(subscribe, keepRoutesSnapshot, () => false);

export const setKeepsRoutesOnMove = (keep: boolean): void => {
  write(KEEP_ROUTES_KEY, keep);
  announce();
};

/** For the board's own controls, which read outside React. */
export const keepsRoutesOnMove = (): boolean => keepRoutesSnapshot();
