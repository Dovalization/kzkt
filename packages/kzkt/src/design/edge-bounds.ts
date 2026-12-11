interface NumericBounds {
  min: number;
  max: number;
  isWhole: boolean;
}

/** The range each edge setting is read within. The inspector clamps to it. */
export const EDGE_BOUNDS = {
  fanout: { min: 0, max: 1_000_000, isWhole: false },
  attempts: { min: 1, max: 50, isWhole: true },
} as const satisfies Record<string, NumericBounds>;

/** The value inside its bounds, rounded when the setting is whole, or `undefined` when it is not a number. */
export const clampToBounds = (value: number, bounds: NumericBounds): number | undefined => {
  if (!Number.isFinite(value)) return undefined;
  const rounded = bounds.isWhole ? Math.round(value) : value;
  return Math.min(Math.max(rounded, bounds.min), bounds.max);
};
