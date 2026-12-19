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

const readChoice = (key: string): boolean | undefined => {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? undefined : (JSON.parse(raw) as boolean);
  } catch {
    return undefined;
  }
};

const read = (key: string, fallback: boolean): boolean => readChoice(key) ?? fallback;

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
const cache = new Map<string, boolean | null>();

const announce = (): void => {
  cache.clear();
  listeners.forEach((listen) => {
    listen();
  });
};

/** One remembered boolean, read through the cache above. */
const booleanSnapshot = (key: string, fallback: boolean) => (): boolean => {
  const held = cache.get(key);
  if (held !== undefined && held !== null) return held;

  const value = read(key, fallback);
  cache.set(key, value);
  return value;
};

/** One remembered boolean that may never have been chosen, read through the cache above. */
const buildChoiceSnapshot = (key: string) => (): boolean | undefined => {
  const held = cache.get(key);
  if (held !== undefined) return held ?? undefined;

  const value = readChoice(key);
  cache.set(key, value ?? null);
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

const BOTTOM_PANEL_KEY = "kzkt.panel.bottomOpen";
const INSPECTOR_KEY = "kzkt.panel.inspectorOpen";

/**
 * Whether the panel at the bottom is open, remembered across reloads.
 *
 * **Exactly the carve-out invariant 12 names** — "which panel is open" is its
 * own example — and it earns the storage the same way: somebody who collapsed
 * the issues list to see the board did not mean "until I refresh". A panel that
 * comes back every load is a control the user has to operate twice.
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

const NARROW_SCREEN_NOTICE_KEY = "kzkt.notice.narrowScreenDismissed";

/** Whether this browser dismissed the notice that KZKT is made for a wider screen. */
const narrowScreenNoticeSnapshot = booleanSnapshot(NARROW_SCREEN_NOTICE_KEY, false);

export const useIsNarrowScreenNoticeDismissed = (): boolean =>
  useSyncExternalStore(subscribe, narrowScreenNoticeSnapshot, () => true);

export const setNarrowScreenNoticeDismissed = (dismissed: boolean): void => {
  write(NARROW_SCREEN_NOTICE_KEY, dismissed);
  announce();
};

const ANIMATE_ON_OPEN_KEY = "kzkt.board.animateOnOpen";

/**
 * Whether the flow animates when the board opens, as the user chose it in Board settings.
 *
 * Undefined until the user chooses, so the board's own default still applies: off where the
 * browser draws on the CPU, on elsewhere.
 */
const animateOnOpenSnapshot = buildChoiceSnapshot(ANIMATE_ON_OPEN_KEY);

export const useAnimateOnOpenChoice = (): boolean | undefined =>
  useSyncExternalStore(subscribe, animateOnOpenSnapshot, () => undefined);

export const readAnimateOnOpenChoice = (): boolean | undefined => animateOnOpenSnapshot();

export const setAnimateOnOpen = (animate: boolean): void => {
  write(ANIMATE_ON_OPEN_KEY, animate);
  announce();
};
