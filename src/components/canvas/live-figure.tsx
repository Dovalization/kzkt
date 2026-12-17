import { cn } from "@/shared/utils/cn";

import type { CSSProperties, ReactNode } from "react";

interface LiveFigureProps {
  /**
   * Characters to reserve — the widest string this figure ever produces, not
   * the width of the one on screen.
   */
  width: number;
  /**
   * Which edge the figure is fixed to.
   *
   * `left` for a reading with its unit inside the slot, so the slack falls after
   * the last word. `right` for a bare number whose DECIMAL COLUMN has to hold
   * still — pin those to the right and every digit place lines up, which is the
   * only way `1.25` and `16.00` can sit in one spot without the point moving.
   */
  align?: "left" | "right";
  /**
   * Classes for the figure. A rule that changes its width has to end in `!`, because the width
   * is inline.
   */
  className?: string;
  children: ReactNode;
}

/**
 * A number that changes while you watch, in a slot as wide as its widest value.
 *
 * Every figure in the traffic bar changes LENGTH as it goes (`5.0k` to `11k`), and laid out to their
 * content, each one shoves its neighbours sideways on every frame.
 *
 * **Monospace is not enough on its own.** The figure is `font-mono`, so the digits are equal width
 * and the strings are not. A slot plus `tabular-nums` is what holds the row still.
 *
 * **Left-aligned, and the unit goes INSIDE the slot**, so the slack is at the end of the reading, where a
 * varying width costs nothing.
 */
export function LiveFigure({ width, align = "left", className, children }: LiveFigureProps) {
  const slot: CSSProperties = { minWidth: `${String(width)}ch` };

  return (
    <span
      className={cn(
        "inline-block font-mono tabular-nums",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
      style={slot}
    >
      {children}
    </span>
  );
}
