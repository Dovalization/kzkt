import type { Design, Edge, EdgePatch, NodeInstance } from "./design";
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
  /** The entry rate of each class after the change, which divides a node's rate limit. */
  weights: Readonly<Record<string, number>>;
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
  weights: Readonly<Record<string, number>>,
): RequestClassChange => ({
  copiedFrom: beforeIds[0],
  added: afterIds.filter((id) => !beforeIds.includes(id)),
  removed: beforeIds.filter((id) => !afterIds.includes(id)),
  weights,
});

/**
 * The classes that share the rate limit of `copiedFrom`: each added class, and `copiedFrom`
 * itself when it stays.
 */
const listSharerIds = (change: RequestClassChange, sourceId: string): string[] =>
  change.added.length === 0
    ? []
    : [...(change.removed.includes(sourceId) ? [] : [sourceId]), ...change.added];

/**
 * Each share in hundredths of a request a second, rounded down, and the last class takes the
 * remainder: the parts add up to the limit exactly, and a file holds two decimals at most.
 */
const buildWeightedShares = (
  limit: number,
  sharerIds: readonly string[],
  weights: Readonly<Record<string, number>>,
): (readonly [string, number])[] => {
  const totalWeight = sharerIds.reduce((total, id) => total + (weights[id] ?? 0), 0);
  const limitHundredths = Math.round(limit * 100);
  const leadingHundredths = sharerIds.slice(0, -1).map((id) => {
    const share = totalWeight > 0 ? (weights[id] ?? 0) / totalWeight : 1 / sharerIds.length;
    // The epsilon keeps a product such as 6499.999999999999 from losing a whole hundredth.
    return Math.floor(limitHundredths * share + 1e-9);
  });
  const lastHundredths =
    limitHundredths - leadingHundredths.reduce((total, hundredths) => total + hundredths, 0);
  return sharerIds.map((id, index) => [id, (leadingHundredths[index] ?? lastHundredths) / 100]);
};

/**
 * Divides the rate limit of `copiedFrom` among the classes that share it, by their entry rates,
 * so the node admits the same total. A removed class leaves the limit.
 */
const buildRateLimitCommands = (node: NodeInstance, change: RequestClassChange): Command[] => {
  const limit = node.rateLimitRps;
  if (limit === undefined || !isRequestClassMap(limit)) return [];

  const sourceId = change.copiedFrom;
  const sourceLimit = sourceId === undefined ? undefined : limit.byRequestClass[sourceId];
  const sharerIds =
    sourceId === undefined || sourceLimit === undefined ? [] : listSharerIds(change, sourceId);
  const divided =
    sourceLimit === undefined ? [] : buildWeightedShares(sourceLimit, sharerIds, change.weights);
  const kept = Object.entries(limit.byRequestClass).filter(
    ([id]) => !change.removed.includes(id) && !sharerIds.includes(id),
  );
  const entries = [...kept, ...divided];
  const isUnchanged =
    entries.length === Object.keys(limit.byRequestClass).length &&
    entries.every(([id, value]) => limit.byRequestClass[id] === value);
  if (isUnchanged) return [];

  if (entries.length === 0 && limit.default === undefined) {
    return [{ op: "unsetRateLimit", nodeId: node.id }];
  }
  return [
    {
      op: "setRateLimit",
      nodeId: node.id,
      rateLimitRps: { ...limit, byRequestClass: Object.fromEntries(entries) },
    },
  ];
};

/**
 * Gives each added class the settings of `copiedFrom` on each edge, divides its rate limit on
 * each node, and takes each removed class out.
 */
export const planRequestClassChange = (design: Design, change: RequestClassChange): Command[] => [
  ...design.nodes.flatMap((node) => buildRateLimitCommands(node, change)),
  ...design.edges.flatMap((edge) => {
    const fields = buildEachFieldPatch(edge, (value) => withClassesChanged(value, change));
    return buildPatchCommands(edge, { ...fields, ...buildCarriesPatch(edge, change) });
  }),
];
