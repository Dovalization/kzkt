import { toCanonicalJson } from "./canonical-form";

import type {
  AutoscalePolicy,
  Design,
  Edge,
  EdgePatch,
  Group,
  NodeInstance,
  ObservedFigures,
} from "./design";
import type { ProvenanceSource } from "kzkt/primitives";

/**
 * What changed between two designs — computed from the designs rather than from
 * the commands between them, so six edits that cancel out are no diff. Nothing
 * here knows the log exists, and nothing here knows the solver does either: what
 * a change DID is a separate question, asked one layer up by whoever has a
 * workload to pin. `describe-changes.ts` turns the answer into words, and
 * `commit-log.tsx` is the caller that has a workload.
 */

const differs = (before: unknown, after: unknown): boolean =>
  toCanonicalJson(before) !== toCanonicalJson(after);

const buildById = <T extends { id: string }>(items: readonly T[]): ReadonlyMap<string, T> =>
  new Map(items.map((item) => [item.id, item]));

/** Ids in `after` and not in `before`. */
const findAddedIds = (before: ReadonlyMap<string, unknown>, after: ReadonlyMap<string, unknown>) =>
  [...after.keys()].filter((id) => !before.has(id));

const findRemovedIds = (
  before: ReadonlyMap<string, unknown>,
  after: ReadonlyMap<string, unknown>,
) => [...before.keys()].filter((id) => !after.has(id));

/**
 * Every key EITHER side states: params are sparse, so absence means the
 * registry's default is in force — a real value, and moving to or from it is a
 * real edit. Reading only `after`'s keys would stay silent on clearing one.
 */
const toParamChanges = (before: NodeInstance, after: NodeInstance): DesignDiff["paramsChanged"] => {
  const keys = new Set([...Object.keys(before.params ?? {}), ...Object.keys(after.params ?? {})]);

  return [...keys]
    .filter((key) => differs(before.params?.[key], after.params?.[key]))
    .map((key) => ({
      nodeId: after.id,
      key,
      from: before.params?.[key],
      to: after.params?.[key],
    }));
};

const toProvenanceChanges = (
  before: NodeInstance,
  after: NodeInstance,
): DesignDiff["provenanceChanged"] => {
  const fields = new Set([
    ...Object.keys(before.provenance ?? {}),
    ...Object.keys(after.provenance ?? {}),
  ]);

  return [...fields]
    .map((field) => ({
      nodeId: after.id,
      field,
      from: before.provenance?.[field]?.source,
      to: after.provenance?.[field]?.source,
    }))
    .filter(({ from, to }) => from !== to);
};

/**
 * The minimal patch that turns `before` into `after`, with a cleared field
 * present as `undefined` — which is the reason this is a patch rather than the
 * new edge. Dropping cleared keys would describe an edit that cannot be
 * replayed: removing a timeout would read as changing nothing.
 */
const toEdgePatch = (before: Edge, after: Edge): EdgePatch => {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Edge>;

  return [...keys]
    .filter((key) => differs(before[key], after[key]))
    .reduce<Record<string, unknown>>((patch, key) => {
      patch[key] = after[key];
      return patch;
    }, {}) as EdgePatch;
};

interface MatchedPair<T> {
  previous: T;
  current: T;
}

/**
 * Items present on BOTH sides, paired — so "this one is in both" is a fact the
 * compiler holds rather than a non-null assertion at each call site.
 */
const findCommonPairs = <T extends { id: string }>(
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
): MatchedPair<T>[] =>
  [...after.values()].flatMap((current) => {
    const previous = before.get(current.id);
    return previous ? [{ previous, current }] : [];
  });

const findChangedPairs = <T extends { id: string }>(
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
): MatchedPair<T>[] =>
  findCommonPairs(before, after).filter(({ previous, current }) => differs(previous, current));

/**
 * Complete with respect to `toCanonicalDesignForm`, and tested as a property
 * rather than field by field: if two designs differ in canonical form, this
 * reports something. A diff that says "no changes" about two designs the
 * storage layer calls different is worse than no diff.
 *
 * `layout` is excluded, per invariant 11 — moving a node is not a change to the
 * design, and `toCanonicalDesignForm` drops it for the same reason.
 */
export interface DesignDiff {
  /**
   * The document's own name, which `toCanonicalDesignForm` carries because it
   * excludes only `layout`.
   *
   * A required key holding `undefined` rather than an optional one, because
   * `diffDesigns` always answers this question — every other field here is a
   * list that arrives empty rather than absent, and this is the scalar version
   * of the same promise.
   */
  titleChanged: { from: string; to: string } | undefined;
  nodesAdded: string[];
  nodesRemoved: string[];
  componentsChanged: { nodeId: string; from: string; to: string }[];
  paramsChanged: { nodeId: string; key: string; from: unknown; to: unknown }[];
  replicasChanged: { nodeId: string; from: number; to: number }[];
  /**
   * A node renamed, cleared back to its component's name, or given a name for
   * the first time. `undefined` on either side is the absent label rather than a
   * missing answer, which is what distinguishes the three.
   */
  labelsChanged: { nodeId: string; from: string | undefined; to: string | undefined }[];
  /**
   * A node given owners of its own, given other ones, or taken back to its group's. Compared by
   * value, in order. `undefined` on either side is a node with no owners of its own.
   */
  ownersChanged: { nodeId: string; from: string[] | undefined; to: string[] | undefined }[];
  /**
   * A fleet given a scaling policy, taken off one, or moved to a different
   * ceiling. `undefined` on either side is a fixed fleet, which is a real answer
   * rather than a missing one — the same three-way reading `labelsChanged` has.
   *
   * Compared by value rather than by reference, because a policy is a small
   * object the document rebuilds on every edit; identity would report a change
   * on every command that touched the node.
   */
  autoscaleChanged: {
    nodeId: string;
    from: AutoscalePolicy | undefined;
    to: AutoscalePolicy | undefined;
  }[];
  /** The observed figures of a node, as the whole set on each side. Absent means none. */
  observedChanged: {
    nodeId: string;
    from: ObservedFigures | undefined;
    to: ObservedFigures | undefined;
  }[];
  /** Nodes only. The entries of an edge move inside its `edgesChanged` patch. */
  provenanceChanged: {
    nodeId: string;
    field: string;
    from: ProvenanceSource | undefined;
    to: ProvenanceSource | undefined;
  }[];
  edgesAdded: string[];
  edgesRemoved: string[];
  edgesChanged: { edgeId: string; patch: EdgePatch }[];
  groupsAdded: string[];
  groupsRemoved: string[];
  groupsChanged: string[];
}

/**
 * Two policies, or two absences, as the same answer.
 *
 * `targetUtilisation` is optional, so an absent one and one set to the default
 * are different documents and compare as different here — resolving the default
 * would make a real edit invisible, which is the failure this whole record
 * exists to prevent.
 */
const isSameOwners = (
  previous: readonly string[] | undefined,
  current: readonly string[] | undefined,
): boolean => {
  if (previous === undefined || current === undefined) return previous === current;
  return (
    previous.length === current.length && previous.every((owner, index) => owner === current[index])
  );
};

const isSameAutoscale = (
  previous: AutoscalePolicy | undefined,
  current: AutoscalePolicy | undefined,
): boolean => {
  if (previous === undefined || current === undefined) return previous === current;

  return (
    previous.maxReplicas === current.maxReplicas &&
    previous.targetUtilisation === current.targetUtilisation
  );
};

const isSameObserved = (
  previous: ObservedFigures | undefined,
  current: ObservedFigures | undefined,
): boolean =>
  previous?.rps === current?.rps &&
  previous?.latencyP50Ms === current?.latencyP50Ms &&
  previous?.latencyP50LowMs === current?.latencyP50LowMs &&
  previous?.latencyP50HighMs === current?.latencyP50HighMs &&
  previous?.latencyP99Ms === current?.latencyP99Ms &&
  previous?.requestCount === current?.requestCount;

export function diffDesigns(before: Design, after: Design): DesignDiff {
  const beforeNodes = buildById(before.nodes);
  const afterNodes = buildById(after.nodes);
  const beforeEdges = buildById(before.edges);
  const afterEdges = buildById(after.edges);
  const beforeGroups = buildById<Group>(before.groups ?? []);
  const afterGroups = buildById<Group>(after.groups ?? []);

  // Present on both sides, so a change is a change rather than an addition
  // wearing one.
  const commonNodes = findCommonPairs(beforeNodes, afterNodes);

  return {
    titleChanged:
      before.title === after.title ? undefined : { from: before.title, to: after.title },

    nodesAdded: findAddedIds(beforeNodes, afterNodes),
    nodesRemoved: findRemovedIds(beforeNodes, afterNodes),

    componentsChanged: commonNodes
      .filter(({ previous, current }) => previous.componentId !== current.componentId)
      .map(({ previous, current }) => ({
        nodeId: current.id,
        from: previous.componentId,
        to: current.componentId,
      })),

    paramsChanged: commonNodes.flatMap(({ previous, current }) =>
      toParamChanges(previous, current),
    ),
    replicasChanged: commonNodes
      .filter(({ previous, current }) => previous.replicas !== current.replicas)
      .map(({ previous, current }) => ({
        nodeId: current.id,
        from: previous.replicas,
        to: current.replicas,
      })),

    labelsChanged: commonNodes
      .filter(({ previous, current }) => previous.label !== current.label)
      .map(({ previous, current }) => ({
        nodeId: current.id,
        from: previous.label,
        to: current.label,
      })),

    ownersChanged: commonNodes
      .filter(({ previous, current }) => !isSameOwners(previous.owners, current.owners))
      .map(({ previous, current }) => ({
        nodeId: current.id,
        from: previous.owners,
        to: current.owners,
      })),

    autoscaleChanged: commonNodes
      .filter(({ previous, current }) => !isSameAutoscale(previous.autoscale, current.autoscale))
      .map(({ previous, current }) => ({
        nodeId: current.id,
        from: previous.autoscale,
        to: current.autoscale,
      })),

    observedChanged: commonNodes
      .filter(({ previous, current }) => !isSameObserved(previous.observed, current.observed))
      .map(({ previous, current }) => ({
        nodeId: current.id,
        from: previous.observed,
        to: current.observed,
      })),

    provenanceChanged: commonNodes.flatMap(({ previous, current }) =>
      toProvenanceChanges(previous, current),
    ),

    edgesAdded: findAddedIds(beforeEdges, afterEdges),
    edgesRemoved: findRemovedIds(beforeEdges, afterEdges),
    edgesChanged: findChangedPairs(beforeEdges, afterEdges).map(({ previous, current }) => ({
      edgeId: current.id,
      patch: toEdgePatch(previous, current),
    })),

    groupsAdded: findAddedIds(beforeGroups, afterGroups),
    groupsRemoved: findRemovedIds(beforeGroups, afterGroups),
    groupsChanged: findChangedPairs(beforeGroups, afterGroups).map(({ current }) => current.id),
  };
}

/**
 * Whether a diff says anything at all — one claim rather than eleven emptiness
 * checks written out at each call site, with one forgotten when a field is
 * added.
 *
 * The comment above was already true and the file did it anyway: `titleChanged`
 * is here because it was missing, and a rename reported nothing. What stops the
 * next one is not this comment but the completeness guard in
 * `tests/design-diff.test.ts`, which is keyed by the command union rather than
 * listing it.
 */
export const isEmptyDiff = (diff: DesignDiff): boolean =>
  diff.titleChanged === undefined &&
  diff.nodesAdded.length === 0 &&
  diff.nodesRemoved.length === 0 &&
  diff.componentsChanged.length === 0 &&
  diff.paramsChanged.length === 0 &&
  diff.replicasChanged.length === 0 &&
  diff.labelsChanged.length === 0 &&
  diff.ownersChanged.length === 0 &&
  diff.autoscaleChanged.length === 0 &&
  diff.observedChanged.length === 0 &&
  diff.provenanceChanged.length === 0 &&
  diff.edgesAdded.length === 0 &&
  diff.edgesRemoved.length === 0 &&
  diff.edgesChanged.length === 0 &&
  diff.groupsAdded.length === 0 &&
  diff.groupsRemoved.length === 0 &&
  diff.groupsChanged.length === 0;
