"use client";

import { useEffect, useRef } from "react";

interface PanelLayout {
  panelHeight: number;
  activeId: string;
  isCollapsed: boolean;
}

/**
 * Calls `reframe` when the height of the bottom panel changes because the user chose it, and
 * never when the content of the panel changed it. The Issues list grows and shrinks with the
 * findings, which the slider moves, so a reframe on every change made the board zoom and shift
 * under a drag.
 *
 * A user choice is a different tab or an open or shut panel. Its height arrives one render
 * later, from the resize observer of the panel, so the choice is held until the next height.
 * The first height ever measured also counts, because the board opened under a panel that had
 * none yet. A choice that leaves the height as it was is held until the next change.
 */
export function useReframeOnPanelChoice(
  { panelHeight, activeId, isCollapsed }: PanelLayout,
  reframe: (panelHeight: number) => void,
): void {
  const reframeRef = useRef(reframe);
  const lastChoiceRef = useRef({ activeId, isCollapsed });
  const lastHeightRef = useRef(panelHeight);
  const isChoicePendingRef = useRef(false);

  useEffect(() => {
    reframeRef.current = reframe;
  });

  useEffect(() => {
    const lastChoice = lastChoiceRef.current;
    if (lastChoice.activeId === activeId && lastChoice.isCollapsed === isCollapsed) return;

    lastChoiceRef.current = { activeId, isCollapsed };
    isChoicePendingRef.current = true;
  }, [activeId, isCollapsed]);

  useEffect(() => {
    const lastHeight = lastHeightRef.current;
    lastHeightRef.current = panelHeight;
    if (panelHeight === lastHeight) return;

    const isFirstMeasure = lastHeight === 0;
    if (!isFirstMeasure && !isChoicePendingRef.current) return;

    isChoicePendingRef.current = false;
    reframeRef.current(panelHeight);
  }, [panelHeight]);
}
