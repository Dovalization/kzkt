"use client";

import { useInteraction } from "./interaction-provider";

/**
 * Says what a click does while a card is in hand. It sits at a fixed screen position, not at a world
 * position, so it is one element and the camera never moves it.
 */
export function PlacementHint() {
  const isPlacing = useInteraction((state) => state.gesture.kind === "placement");
  if (!isPlacing) return null;

  return (
    <p
      role="status"
      className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-md bg-card/80 px-3 py-1.5 text-sm text-foreground ring-1 ring-foreground/10 backdrop-blur-sm"
    >
      Click to place
    </p>
  );
}
