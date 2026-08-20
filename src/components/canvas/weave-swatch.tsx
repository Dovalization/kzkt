"use client";

import { READ_DASH, WRITE_DASH } from "@/render/flow-dashes";

import type { TrafficSegmentKind } from "kzkt/simulation/workload";

interface WeaveSwatchProps {
  kind: TrafficSegmentKind;
}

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
 * Reads are long dashes; writes are close-set dots on a track beside them. The
 * width holds one full read period, so a read swatch shows one dash and one gap
 * and a write swatch shows nearly three dots — the same difference in density
 * the eye has to make on the board.
 *
 * Shared between the workload panel's legend and the edge hover tooltip
 * because both are samples of the exact same weave the curve draws — two
 * derivations of one pattern is how a swatch and a track end up disagreeing.
 */
export function WeaveSwatch({ kind }: WeaveSwatchProps) {
  const weave = kind === "write" ? WRITE_DASH : READ_DASH;
  const period = weave.length + weave.gap;

  return (
    <span
      aria-hidden
      className="h-[3px] shrink-0 rounded-full text-muted-foreground"
      style={{
        width: READ_DASH.length + READ_DASH.gap,
        background: `repeating-linear-gradient(90deg, currentColor 0 ${String(weave.length)}px, transparent ${String(weave.length)}px ${String(period)}px)`,
      }}
    />
  );
}
