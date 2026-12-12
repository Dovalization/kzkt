import type { Design, Edge, EdgePatch } from "./design";
import type { Command } from "./history";

/**
 * What a new or removed request class does to the edges, as commands.
 *
 * Only a `byRequestClass` map and `carries` name a class. A scalar already holds for each class, so
 * a copy has nothing to write there and a removal has nothing to take away. `MODEL.md` §7
 * keeps the word "request class" until Phase 61 renames it.
 */

type RequestClassMap<Value> = {
  byRequestClass: Record<string, Value>;
  default?: Value | undefined;
};

/** A change to one `byRequestClass` field, for any value type. Undefined means no change. */
type FieldChange = <Value>(
  value: Value | RequestClassMap<Value> | undefined,
) => RequestClassMap<Value> | undefined;

const isRequestClassMap = <Value>(
  value: Value | RequestClassMap<Value>,
): value is RequestClassMap<Value> =>
  typeof value === "object" && value !== null && "byRequestClass" in value;

/** Which classes a workload change adds and removes, and the class each added one copies. */
export interface RequestClassChange {
  copiedFrom: string | undefined;
  added: readonly string[];
  removed: readonly string[];
}

const withClassesChanged = <Value>(
  value: Value | RequestClassMap<Value> | undefined,
  change: RequestClassChange,
): RequestClassMap<Value> | undefined => {
  if (value === undefined || !isRequestClassMap(value)) return undefined;
  const kept = Object.entries(value.byRequestClass).filter(
    ([key]) => !change.removed.includes(key),
  );
  const source =
    change.copiedFrom === undefined ? undefined : value.byRequestClass[change.copiedFrom];
  const copies = source === undefined ? [] : change.added.map((id) => [id, source] as const);
  const isUnchanged =
    copies.length === 0 && kept.length === Object.keys(value.byRequestClass).length;
  if (isUnchanged) return undefined;
  return { ...value, byRequestClass: Object.fromEntries([...kept, ...copies]) };
};

/**
 * A patch that copies a class's settings keeps the edge's provenance: a copy is not a figure
 * that the user stated, so it must not clear the mark of an imported guess.
 */
const buildPatchCommands = (edge: Edge, patch: EdgePatch): Command[] => {
  if (Object.keys(patch).length === 0) return [];
  const kept = edge.provenance === undefined ? patch : { ...patch, provenance: edge.provenance };
  return [{ op: "patchEdge", edgeId: edge.id, patch: kept }];
};

/** The patch of each `byRequestClass` field that `change` changes. */
const buildEachFieldPatch = (edge: Edge, change: FieldChange): EdgePatch => {
  const fanout = change(edge.fanout);
  const share = change(edge.trafficShare);
  const timeoutMs = change(edge.timeoutMs);
  const retry = change(edge.retry);
  return {
    ...(fanout && { fanout }),
    ...(share && { trafficShare: share }),
    ...(timeoutMs && { timeoutMs }),
    ...(retry && { retry }),
  };
};

const buildCarriesPatch = (edge: Edge, change: RequestClassChange): EdgePatch => {
  if (edge.carries === undefined) return {};
  const kept = edge.carries.filter((id) => !change.removed.includes(id));
  const isCopied = change.copiedFrom !== undefined && edge.carries.includes(change.copiedFrom);
  const copies = isCopied ? change.added.filter((id) => !kept.includes(id)) : [];
  const carries = [...kept, ...copies];
  const isUnchanged =
    carries.length === edge.carries.length && carries.every((id, at) => id === edge.carries?.[at]);
  return isUnchanged ? {} : { carries };
};

/**
 * The class ids of two workloads, as a change. Each new class copies the first class of the old
 * workload: that is how a read/write split keeps the values that the one class had (A70).
 */
export const toRequestClassChange = (
  beforeIds: readonly string[],
  afterIds: readonly string[],
): RequestClassChange => ({
  copiedFrom: beforeIds[0],
  added: afterIds.filter((id) => !beforeIds.includes(id)),
  removed: beforeIds.filter((id) => !afterIds.includes(id)),
});

/** Gives each added class the settings of `copiedFrom` on each edge, and takes each removed one out. */
export const planRequestClassChange = (design: Design, change: RequestClassChange): Command[] =>
  design.edges.flatMap((edge) => {
    const fields = buildEachFieldPatch(edge, (value) => withClassesChanged(value, change));
    return buildPatchCommands(edge, { ...fields, ...buildCarriesPatch(edge, change) });
  });
