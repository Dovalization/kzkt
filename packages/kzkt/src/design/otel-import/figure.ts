/**
 * A figure from a trace, with the three significant digits that it has.
 *
 * A duration is nanoseconds divided by a million, less the time of the
 * children, so the node read `0.023915999999999993` ms. No trace has that
 * precision (A58).
 */
export const toTraceFigure = (value: number): number => Number(value.toPrecision(3));
