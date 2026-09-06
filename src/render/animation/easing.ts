/**
 * Curves for the board's own transitions.
 *
 * **Linear reads as mechanical, and on a hover response that is the whole
 * problem** — a dot moving at a constant rate looks like it is being animated at
 * you, where one that leaves fast and arrives slow looks like it answered. The
 * progress the loop steps is linear because stepping is easier to reason about
 * and to stop; the curve is applied where the number is USED.
 *
 * Both take and return 0 to 1. Neither is clamped: they are fed a progress that
 * is already bounded, and clamping here would hide a caller that is not.
 */

/**
 * Fast out, slow in. The default for anything answering a pointer.
 *
 * At the halfway point it is already 88% of the way there, which is what makes a
 * short duration feel shorter still.
 */
export const easeOutCubic = (at: number): number => 1 - (1 - at) ** 3;

/**
 * Fast out, slightly past, then back. For SIZE only.
 *
 * The overshoot is what makes a dot read as popping forward rather than
 * inflating, and it is why this must not be used on alpha or on a colour mix —
 * it returns values above 1, which is a size a tenth larger and an opacity that
 * is simply invalid.
 *
 * `1.7` is the conventional tension, giving about 10% past the target. Enough to
 * see at 8 pixels, not enough to look like a bounce.
 */
export const easeOutBack = (at: number): number => {
  const tension = 1.7;
  const back = tension + 1;

  return 1 + back * (at - 1) ** 3 + tension * (at - 1) ** 2;
};
