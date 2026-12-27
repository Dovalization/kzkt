"use client";

import {
  CARRYING_LINE_OPACITY_SHARE,
  FLOW_DASH,
  FLOW_DASH_ALPHA,
  FLOW_DASH_WIDTH_RATIO,
  PLAIN_EDGE_WIDTH_UNITS,
} from "@/render/flow-dashes";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { Tone } from "@/shared/lib/colours";

interface WeaveSwatchProps {
  /** The track's health. Absent, the dashes take the board's colour for a healthy flow. */
  tone?: Tone;
}

const PERIOD = FLOW_DASH.length + FLOW_DASH.gap;
const DASH_WIDTH = PLAIN_EDGE_WIDTH_UNITS * FLOW_DASH_WIDTH_RATIO;
/** A round cap reaches half a width past each end, so the strokes start that far in. */
const CAP = DASH_WIDTH / 2;
const DASHES = 3;
const LENGTH = PERIOD * (DASHES - 1) + FLOW_DASH.length + DASH_WIDTH;

/**
 * A piece of an edge of the plain width with traffic on it: its line, and the dashes over it, from
 * the numbers that the board draws that width with. A wider edge draws the same weave, grown.
 */
export function WeaveSwatch({ tone }: WeaveSwatchProps) {
  const middle = DASH_WIDTH / 2;
  const dashes = `${String(FLOW_DASH.length)} ${String(FLOW_DASH.gap)}`;
  const dashColour = tone ? "currentColor" : "var(--canvas-flow)";

  return (
    <svg
      aria-hidden
      width={LENGTH}
      height={DASH_WIDTH}
      className={cn("shrink-0", tone && TEXT_TONE[tone])}
    >
      <line
        x1={CAP}
        y1={middle}
        x2={LENGTH - CAP}
        y2={middle}
        stroke="var(--canvas-edge)"
        strokeOpacity={CARRYING_LINE_OPACITY_SHARE}
        strokeWidth={PLAIN_EDGE_WIDTH_UNITS}
        strokeLinecap="round"
      />
      <line
        x1={CAP}
        y1={middle}
        x2={LENGTH - CAP}
        y2={middle}
        stroke={dashColour}
        strokeOpacity={FLOW_DASH_ALPHA}
        strokeWidth={DASH_WIDTH}
        strokeDasharray={dashes}
        strokeLinecap="round"
      />
    </svg>
  );
}
