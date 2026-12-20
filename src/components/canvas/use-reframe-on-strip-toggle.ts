"use client";

import { useEffect, useRef } from "react";

/**
 * Calls `reframe` when the traffic strip opens or shuts, and not when the board first mounts.
 *
 * The strip covers the top of the board while it is open, so a board that was framed to the whole
 * cell has its top row under it. The bottom panel does the same on a choice of the user. Whether
 * the camera is still the framed one is for `reframe` to decide, which is what keeps a camera that
 * the user moved where the user put it.
 */
export function useReframeOnStripToggle(isOpen: boolean, reframe: () => void): void {
  const reframeRef = useRef(reframe);
  const lastIsOpenRef = useRef(isOpen);

  useEffect(() => {
    reframeRef.current = reframe;
  });

  useEffect(() => {
    if (lastIsOpenRef.current === isOpen) return;

    lastIsOpenRef.current = isOpen;
    reframeRef.current();
  }, [isOpen]);
}
