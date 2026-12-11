/** `value` held to `min..max`. Both bounds are inclusive and `min` must not exceed `max`. */
export const clamp = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), max);
