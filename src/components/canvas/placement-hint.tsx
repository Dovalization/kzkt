"use client";

import { useBottomPanel } from "./bottom-panel";
import { useDesign } from "./design-provider";
import { useInteraction } from "./interaction-provider";

/** The gap between the hint and the top of the bottom panel, in pixels. */
const PANEL_GAP_PX = 12;

/**
 * Says what to do next: what a click does while a card is in hand, and how to build on a design
 * that is one card alone. Nothing on a read-only design, which refuses both. It sits at a fixed screen position, not at a world position, so it is one
 * element and the camera never moves it.
 */
export function PlacementHint() {
  const isPlacing = useInteraction((state) => state.gesture.kind === "placement");
  const isOneCardAlone = useDesign(
    (state) => state.design.nodes.length === 1 && state.design.edges.length === 0,
  );
  const isReadOnly = useDesign((state) => state.readOnly);
  const { panelHeight } = useBottomPanel();
  const hasHint = !isReadOnly && (isPlacing || isOneCardAlone);
  if (!hasHint) return null;

  const hint = isPlacing
    ? "Click to place"
    : "Add a component with the + button, then drag from a port to connect it";
  const position = { bottom: panelHeight + PANEL_GAP_PX };

  return (
    <p
      role="status"
      style={position}
      className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 rounded-md bg-card/80 px-3 py-1.5 text-sm text-foreground ring-1 ring-foreground/10 backdrop-blur-sm"
    >
      {hint}
    </p>
  );
}
