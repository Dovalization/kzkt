"use client";

import { FLOW_DASH } from "@/render/flow-dashes";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { Tone } from "@/shared/lib/colours";

/**
 * A kind's weave, drawn at the size the board draws it.
 *
 * A repeating gradient rather than an SVG or a canvas: the pattern is two numbers and a direction, which
 * is what `repeating-linear-gradient` takes, and it inherits `currentColor` so the swatch stays a neutral
 * sample of the SHAPE. Colour on an edge is health, and a swatch in a fixed hue would claim otherwise.
 *
 * Shared between the workload panel's legend and the edge hover tooltip, because both are samples of the
 * exact same weave the curve draws.
 */
interface WeaveSwatchProps {
  /** The track's health. Absent, the swatch takes its container's text colour. */
  tone?: Tone;
}

export function WeaveSwatch({ tone }: WeaveSwatchProps) {
  const period = FLOW_DASH.length + FLOW_DASH.gap;

  return (
    <span
      aria-hidden
      className={cn(
        "h-[3px] shrink-0 rounded-full",
        tone ? TEXT_TONE[tone] : "text-muted-foreground",
      )}
      style={{
        width: period * 3,
        background: `repeating-linear-gradient(90deg, currentColor 0 ${String(FLOW_DASH.length)}px, transparent ${String(FLOW_DASH.length)}px ${String(period)}px)`,
      }}
    />
  );
}
