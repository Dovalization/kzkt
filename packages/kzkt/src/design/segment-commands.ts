import type { Design, Edge, EdgePatch } from "./design";
import type { Command } from "./history";

/**
 * What a new or removed request class does to the edges, as commands.
 *
 * Only a `bySegment` map and `carries` name a class. A scalar already holds for each class, so
 * a copy has nothing to write there and a removal has nothing to take away. `MODEL.md` §7
 * keeps the word "segment" until Phase 61 renames it.
 */

type SegmentMap<Value> = { bySegment: Record<string, Value>; default?: Value | undefined };

/** A change to one `bySegment` field, for any value type. Undefined means no change. */
type FieldChange = <Value>(
  value: Value | SegmentMap<Value> | undefined,
) => SegmentMap<Value> | undefined;

const isSegmentMap = <Value>(value: Value | SegmentMap<Value>): value is SegmentMap<Value> =>
  typeof value === "object" && value !== null && "bySegment" in value;

const withEntryCopied = <Value>(
  value: Value | SegmentMap<Value> | undefined,
  fromSegmentId: string,
  toSegmentId: string,
): SegmentMap<Value> | undefined => {
  if (value === undefined || !isSegmentMap(value)) return undefined;
  const entry = value.bySegment[fromSegmentId];
  if (entry === undefined) return undefined;
  return { ...value, bySegment: { ...value.bySegment, [toSegmentId]: entry } };
};

const withEntryRemoved = <Value>(
  value: Value | SegmentMap<Value> | undefined,
  segmentId: string,
): SegmentMap<Value> | undefined => {
  if (value === undefined || !isSegmentMap(value) || !(segmentId in value.bySegment)) {
    return undefined;
  }
  const kept = Object.fromEntries(
    Object.entries(value.bySegment).filter(([key]) => key !== segmentId),
  );
  return { ...value, bySegment: kept };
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

/** The patch of each `bySegment` field that `change` changes. */
const buildEachFieldPatch = (edge: Edge, change: FieldChange): EdgePatch => {
  const fanout = change(edge.fanout);
  const share = change(edge.share);
  const timeoutMs = change(edge.timeoutMs);
  const retry = change(edge.retry);
  return {
    ...(fanout && { fanout }),
    ...(share && { share }),
    ...(timeoutMs && { timeoutMs }),
    ...(retry && { retry }),
  };
};

/** Gives `toSegmentId` the settings that `fromSegmentId` has on each edge. */
export const planCopyRequestClass = (
  design: Design,
  fromSegmentId: string,
  toSegmentId: string,
): Command[] =>
  design.edges.flatMap((edge) => {
    const fields = buildEachFieldPatch(edge, (value) =>
      withEntryCopied(value, fromSegmentId, toSegmentId),
    );
    const isCarried =
      edge.carries?.includes(fromSegmentId) === true && !edge.carries.includes(toSegmentId);
    const carries = isCarried ? { carries: [...(edge.carries ?? []), toSegmentId] } : {};
    return buildPatchCommands(edge, { ...fields, ...carries });
  });

/** Takes `segmentId` out of each edge, so no edge names a class that the workload lost. */
export const planRemoveRequestClass = (design: Design, segmentId: string): Command[] =>
  design.edges.flatMap((edge) => {
    const fields = buildEachFieldPatch(edge, (value) => withEntryRemoved(value, segmentId));
    const isCarried = edge.carries?.includes(segmentId) === true;
    const carries = isCarried
      ? { carries: (edge.carries ?? []).filter((id) => id !== segmentId) }
      : {};
    return buildPatchCommands(edge, { ...fields, ...carries });
  });
