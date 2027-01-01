import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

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

/**
 * The workload with its request classes by id. Where two classes tie, the solve reads the first, so the
 * order of the list would decide which one a mark or a median shows. A saved file is in this order.
 */
export const toWorkloadInIdOrder = (workload: WorkloadInput): WorkloadInput => ({
  ...workload,
  requestClasses: [...workload.requestClasses].sort(compareIds),
});

/** Where each id stands in the file, for a result that lists things the way its reader wrote them. */
export const toFilePositions = (items: readonly { id: string }[]): ReadonlyMap<string, number> =>
  new Map(items.map(({ id }, index) => [id, index]));

export const toFileOrder = (
  ids: readonly string[],
  positions: ReadonlyMap<string, number>,
): string[] =>
  [...ids].sort((left, right) => (positions.get(left) ?? 0) - (positions.get(right) ?? 0));

/** The same record, with its keys in the order of the file. */
export const toRecordInFileOrder = <T>(
  record: Readonly<Record<string, T>>,
  positions: ReadonlyMap<string, number>,
): Record<string, T> => {
  const entries = new Map(Object.entries(record));
  return Object.fromEntries(
    toFileOrder([...entries.keys()], positions).flatMap((id) => {
      const value = entries.get(id);
      return value === undefined ? [] : [[id, value]];
    }),
  );
};
