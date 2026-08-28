import type { CSSProperties, ReactNode } from "react";

interface LiveFigureProps {
  /**
   * Characters to reserve — the widest string this figure ever produces, not
   * the width of the one on screen.
   */
  width: number;
  children: ReactNode;
}

/**
 * A number that changes while you watch, in a slot as wide as its widest value.
 *
 * The traffic bar redraws sixty times a second during a sweep and every figure
 * in it changes LENGTH as it goes — `5.0k` to `11k`, `0.1%` to `57%`, `117ms`
 * to `92.5ms`. Laid out to their content, each one shoves its neighbours
 * sideways on every frame, and a row that jitters is a row nobody can read
 * while it moves.
 *
 * **Monospace is not enough on its own**, which is the trap here: the bar is
 * already `font-mono`, so the digits are equal width and the strings are not.
 * A slot plus `tabular-nums` is what actually holds the row still.
 *
 * **Left-aligned, and the unit goes INSIDE the slot.** Right-aligned was the
 * first instinct — it is what a column of numbers wants — and it put the empty
 * part of the slot between each icon and the number it labels, which reads as
 * two things rather than one. Left-aligning moved that gap to between the
 * number and its unit, which is no better. Wrapping both together puts the
 * slack at the end of the reading, after the last thing anybody reads, where a
 * varying width costs nothing.
 */
export function LiveFigure({ width, children }: LiveFigureProps) {
  const slot: CSSProperties = { minWidth: `${String(width)}ch` };

  return (
    <span className="inline-block text-left tabular-nums" style={slot}>
      {children}
    </span>
  );
}
