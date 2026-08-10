import { useSyncExternalStore } from "react";

const MOBILE_BREAKPOINT = 768;

/**
 * `useSyncExternalStore` rather than the registry's own `useState`+`useEffect`
 * version — that one called `setState` synchronously in the effect body,
 * which this project's lint config flags for good reason: an extra render
 * right after mount. The naive fix (compute the initial value eagerly)
 * would reintroduce a real bug instead, not just silence the lint rule:
 * `getSnapshot`'s value can differ from the server's, which is a hydration
 * mismatch for any component that renders different DOM for mobile.
 * `useSyncExternalStore`'s `getServerSnapshot` exists specifically for this
 * — a fixed, deterministic value for the first render, correct afterward.
 */
const subscribe = (onChange: () => void) => {
  const mediaQuery = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);
  mediaQuery.addEventListener("change", onChange);
  return () => {
    mediaQuery.removeEventListener("change", onChange);
  };
};

const getSnapshot = () => window.innerWidth < MOBILE_BREAKPOINT;

const getServerSnapshot = () => false;

export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
