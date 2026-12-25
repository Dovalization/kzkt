import type { Design } from "kzkt/design/design";

/** By code unit, because `solve()` must not read a locale. */
const compareIds = (left: { id: string }, right: { id: string }): number => {
  if (left.id === right.id) return 0;
  return left.id < right.id ? -1 : 1;
};

/**
 * The design with its nodes and edges by id. Where two callers want one thread, the solve gives it
 * to the first, so the order of the file would decide a figure. The solve key sorts too, and two
 * orders of one design share its cache entry.
 */
export const toIdOrder = (design: Design): Design => ({
  ...design,
  nodes: [...design.nodes].sort(compareIds),
  edges: [...design.edges].sort(compareIds),
});
