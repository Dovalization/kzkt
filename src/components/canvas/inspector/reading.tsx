import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

interface ReadingProps {
  label: string;
  /** Pre-formatted, including its unit. This decides layout, never precision. */
  value: string;
  /** Draws the value as a consequence rather than a fact. */
  isWorse?: boolean;
  /** A mark beside the label — how good the registry's figure is, where it is soft. */
  mark?: ReactNode;
}

/**
 * One labelled number, the way every panel in the inspector states one.
 *
 * Monospaced and right-aligned so a column of them lines up digit for digit —
 * which is the entire reason this is a shared component rather than a class
 * string copied around: a stack of readings that disagree about alignment
 * reads as unrelated facts instead of one measurement.
 */
/**
 * A panel's headline readings stay in view while the form below them scrolls. The 1 px shadow is the
 * rule under the block, so it stays when the next section's own rule has scrolled away.
 */
export const PINNED_READINGS = "sticky top-0 z-10 bg-sidebar shadow-[0_1px_0_var(--color-border)]";

export function Reading({ label, value, isWorse = false, mark }: ReadingProps) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="flex items-baseline gap-2 text-sm text-muted-foreground">
        {label}
        {mark}
      </span>
      <span className={cn("font-mono text-sm", isWorse && TEXT_TONE[STATUS_COLOUR.saturated])}>
        {value}
      </span>
    </div>
  );
}
