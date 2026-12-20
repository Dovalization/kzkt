"use client";

import { useEffect, useState } from "react";

/**
 * True once `isActive` has stayed true for `delayMs`, and false again the moment it turns false.
 * A thing that is active for less than the delay never shows.
 */
export function useDelayedFlag(isActive: boolean, delayMs: number): boolean {
  const [isElapsed, setIsElapsed] = useState(false);

  useEffect(() => {
    if (!isActive) return;

    const timer = setTimeout(() => {
      setIsElapsed(true);
    }, delayMs);
    return () => {
      clearTimeout(timer);
      setIsElapsed(false);
    };
  }, [isActive, delayMs]);

  return isActive && isElapsed;
}
