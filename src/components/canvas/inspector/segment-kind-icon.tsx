import { Eye, Pencil } from "lucide-react";

import { cn } from "@/shared/utils/cn";

import type { TrafficSegmentKind } from "kzkt/simulation/workload";

interface SegmentKindIconProps {
  kind: TrafficSegmentKind;
  className?: string;
}

/**
 * Whether a segment reads or writes, as a glyph.
 *
 * Eye for a read, pencil for a write — the same shorthand a file browser uses
 * for view versus edit, and the same one the edge panel's own track rows use.
 *
 * It replaced a `WeaveSwatch`, which sampled the real dash pattern at its real
 * size and was exactly right while reads and writes drew two different weaves.
 * A single track carries whatever the edge carries now, so every swatch would
 * have been identical: a legend for a distinction the board no longer draws.
 */
export function SegmentKindIcon({ kind, className }: SegmentKindIconProps) {
  const Icon = kind === "write" ? Pencil : Eye;

  return <Icon aria-hidden className={cn("size-3.5 shrink-0 text-muted-foreground", className)} />;
}
