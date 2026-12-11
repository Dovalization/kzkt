import { cn } from "@/shared/utils/cn";

import type { TrafficSegmentKind } from "kzkt/simulation/workload";

interface SegmentKindTagProps {
  kind: TrafficSegmentKind;
  className?: string;
}

/**
 * Whether a segment reads or writes, as an "R" or a "W" in the mono font.
 *
 * It takes the 14 px box an icon took, and the colour of the text around it. It is hidden from
 * assistive technology, as the eye and the pencil were: the word beside it, or the segment's
 * label, says the same thing.
 *
 * It replaced a `WeaveSwatch`, which sampled the real dash pattern at its real
 * size and was exactly right while reads and writes drew two different weaves.
 * A single track carries whatever the edge carries now, so every swatch would
 * have been identical: a legend for a distinction the board no longer draws.
 */
export function SegmentKindTag({ kind, className }: SegmentKindTagProps) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center font-mono text-xs leading-none font-semibold",
        className,
      )}
    >
      {kind === "write" ? "W" : "R"}
    </span>
  );
}
