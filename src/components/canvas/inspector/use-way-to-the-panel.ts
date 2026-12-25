import { useEffect, useEffectEvent, useRef, useState } from "react";

import { HOVER_CLOSE_DELAY_MS } from "./beside-the-inspector";

interface WayToThePanel {
  getTrigger: () => Element | null;
  getPanel: () => Element | null;
  /** Runs once the pointer has been off the trigger, the panel and the way between for the delay. */
  onAway: () => void;
}

/** How far outside the box around a trigger and its panel the pointer may stray on its way. */
const WAY_MARGIN_PX = 8;

const isInBox = (boxes: readonly DOMRect[], x: number, y: number): boolean => {
  const left = Math.min(...boxes.map((box) => box.left)) - WAY_MARGIN_PX;
  const right = Math.max(...boxes.map((box) => box.right)) + WAY_MARGIN_PX;
  const top = Math.min(...boxes.map((box) => box.top)) - WAY_MARGIN_PX;
  const bottom = Math.max(...boxes.map((box) => box.bottom)) + WAY_MARGIN_PX;
  return x >= left && x <= right && y >= top && y <= bottom;
};

/**
 * The leave of a panel beside the inspector. The panel stays while the pointer is on the trigger, on
 * the panel or on its way between them, at any speed and also when it stops, and the delay after the
 * pointer leaves them all. Returns what a pointer that leaves the trigger or the panel calls.
 */
export function useWayToThePanel({ getTrigger, getPanel, onAway }: WayToThePanel): () => void {
  const [isLeaving, setLeaving] = useState(false);
  const timerRef = useRef<number | undefined>(undefined);
  const handleAway = useEffectEvent(() => {
    setLeaving(false);
    onAway();
  });
  const readBoxes = useEffectEvent(() => {
    const trigger = getTrigger();
    const panel = getPanel();
    return { trigger, panel };
  });

  useEffect(() => {
    if (!isLeaving) return undefined;
    const handleMove = (event: PointerEvent): void => {
      window.clearTimeout(timerRef.current);
      const target = event.target instanceof Node ? event.target : null;
      const { trigger, panel } = readBoxes();
      const hasArrived = trigger?.contains(target) === true || panel?.contains(target) === true;
      if (hasArrived) {
        setLeaving(false);
        return;
      }
      // An element with no size, hidden or not laid out, gives no way.
      const boxes = [trigger, panel]
        .flatMap((each) => (each ? [each.getBoundingClientRect()] : []))
        .filter((box) => box.width > 0 && box.height > 0);
      if (boxes.length === 2 && isInBox(boxes, event.clientX, event.clientY)) return;
      timerRef.current = window.setTimeout(handleAway, HOVER_CLOSE_DELAY_MS);
    };
    timerRef.current = window.setTimeout(handleAway, HOVER_CLOSE_DELAY_MS);
    document.addEventListener("pointermove", handleMove);
    return () => {
      document.removeEventListener("pointermove", handleMove);
      window.clearTimeout(timerRef.current);
    };
  }, [isLeaving]);

  return () => {
    setLeaving(true);
  };
}
