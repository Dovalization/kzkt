import { useSyncExternalStore } from "react";

/** Tailwind's `lg`. Below it, KZKT shows the notice that it is made for a wider screen. */
const WIDE_SCREEN_PX = 1024;

const subscribe = (onChange: () => void) => {
  const mediaQuery = window.matchMedia(`(max-width: ${String(WIDE_SCREEN_PX - 1)}px)`);
  mediaQuery.addEventListener("change", onChange);
  return () => {
    mediaQuery.removeEventListener("change", onChange);
  };
};

const getSnapshot = () => window.innerWidth < WIDE_SCREEN_PX;

/** `useIsMobile` has the reason for a fixed first value: the server has no width. */
const getServerSnapshot = () => false;

export function useIsNarrowScreen(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
