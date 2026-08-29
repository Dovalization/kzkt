"use client";

import { FLOW_DASH } from "@/render/flow-dashes";

/**
 * A kind's weave, drawn at the size the board draws it.
 *
 * A repeating gradient rather than an SVG or a canvas: the pattern is two
 * numbers and a direction, which is exactly what `repeating-linear-gradient`
 * takes, and it inherits `currentColor` so the swatch stays a neutral sample of
 * the SHAPE. Colouring it would re-introduce the thing the workload legend
 * replaced — colour on an edge is health, and a swatch in a fixed hue would
 * claim otherwise.
 *
 * There is ONE weave now. Reads and writes used to ride an edge on two tracks
 * with two densities; a single track carries whatever the edge carries, and
 * which kinds those are is stated in words — in the edge panel, and in the
 * `carries` field the panel reads.
 *
 * Shared between the workload panel's legend and the edge hover tooltip
 * because both are samples of the exact same weave the curve draws — two
 * derivations of one pattern is how a swatch and a track end up disagreeing.
 */
export function WeaveSwatch() {
  const period = FLOW_DASH.length + FLOW_DASH.gap;

  return (
    <span
      aria-hidden
      className="h-[3px] shrink-0 rounded-full text-muted-foreground"
      style={{
        width: period * 3,
        background: `repeating-linear-gradient(90deg, currentColor 0 ${String(FLOW_DASH.length)}px, transparent ${String(FLOW_DASH.length)}px ${String(period)}px)`,
      }}
    />
  );
}
