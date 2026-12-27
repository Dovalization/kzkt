import { toCanonicalJson } from "./canonical-form";
import { toIgnoreKey } from "./ignore";

import type {
  AutoscalePolicy,
  Design,
  Edge,
  EdgePatch,
  Group,
  IgnoreEntry,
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
      before: before.params?.[key],
      after: after.params?.[key],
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
      before: before.provenance?.[field]?.source,
      after: after.provenance?.[field]?.source,
    }))
    .filter(({ before, after }) => before !== after);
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
  before: T;
  after: T;
}

/**
 * Items present on BOTH sides, paired — so "this one is in both" is a fact the
 * compiler holds rather than a non-null assertion at each call site.
 */
const findCommonPairs = <T extends { id: string }>(
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
): MatchedPair<T>[] =>
  [...after.values()].flatMap((afterItem) => {
    const beforeItem = before.get(afterItem.id);
    return beforeItem ? [{ before: beforeItem, after: afterItem }] : [];
  });

const findChangedPairs = <T extends { id: string }>(
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
): MatchedPair<T>[] =>
  findCommonPairs(before, after).filter(({ before, after }) => differs(before, after));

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
  titleChanged: { before: string; after: string } | undefined;
  /** Absent reads as "" here, which is what `setDescription` takes to remove it. */
  descriptionChanged: { before: string; after: string } | undefined;
  /** The switched-off rules that the change adds and takes out. */
  ignoresAdded: IgnoreEntry[];
  ignoresRemoved: IgnoreEntry[];
  nodesAdded: string[];
  nodesRemoved: string[];
  componentsChanged: { nodeId: string; before: string; after: string }[];
  paramsChanged: { nodeId: string; key: string; before: unknown; after: unknown }[];
  replicasChanged: { nodeId: string; before: number; after: number }[];
  /**
   * A node renamed, cleared back to its component's name, or given a name for
   * the first time. `undefined` on either side is the absent label rather than a
   * missing answer, which is what distinguishes the three.
   */
  labelsChanged: { nodeId: string; before: string | undefined; after: string | undefined }[];
  /**
   * A node given owners of its own, given other ones, or taken back to its group's. Compared by
   * value, in order. `undefined` on either side is a node with no owners of its own.
   */
  ownersChanged: { nodeId: string; before: string[] | undefined; after: string[] | undefined }[];
  /** A node's notes written, rewritten or cleared. `undefined` on either side is no notes. */
  notesChanged: { nodeId: string; before: string | undefined; after: string | undefined }[];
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
    before: AutoscalePolicy | undefined;
    after: AutoscalePolicy | undefined;
  }[];
  /** A node's rate limit. `undefined` on either side is no limit. */
  rateLimitChanged: {
    nodeId: string;
    before: NodeInstance["rateLimitRps"];
    after: NodeInstance["rateLimitRps"];
  }[];
  /** The observed figures of a node, as the whole set on each side. Absent means none. */
  observedChanged: {
    nodeId: string;
    before: ObservedFigures | undefined;
    after: ObservedFigures | undefined;
  }[];
  /** Nodes only. The entries of an edge move inside its `edgesChanged` patch. */
  provenanceChanged: {
    nodeId: string;
    field: string;
    before: ProvenanceSource | undefined;
    after: ProvenanceSource | undefined;
  }[];
  edgesAdded: string[];
  edgesRemoved: string[];
  edgesChanged: { edgeId: string; patch: EdgePatch }[];
  groupsAdded: string[];
  groupsRemoved: string[];
  groupsChanged: string[];
}

/** The entries of a design that the other one does not have. */
const listIgnoresBeyond = (design: Design, other: Design): IgnoreEntry[] => {
  const otherKeys = new Set((other.ignore ?? []).map(toIgnoreKey));
  return (design.ignore ?? []).filter((entry) => !otherKeys.has(toIgnoreKey(entry)));
};

const findDescriptionChange = (before: Design, after: Design): DesignDiff["descriptionChanged"] => {
  const pair = { before: before.meta?.description ?? "", after: after.meta?.description ?? "" };
  return pair.before === pair.after ? undefined : pair;
};

/**
 * Two policies, or two absences, as the same answer.
 *
 * `targetUtilisation` is optional, so an absent one and one set to the default
 * are different documents and compare as different here — resolving the default
 * would make a real edit invisible, which is the failure this whole record
 * exists to prevent.
 */
const isSameOwners = (
  before: readonly string[] | undefined,
  after: readonly string[] | undefined,
): boolean => {
  if (before === undefined || after === undefined) return before === after;
  return before.length === after.length && before.every((owner, index) => owner === after[index]);
};

const isSameAutoscale = (
  before: AutoscalePolicy | undefined,
  after: AutoscalePolicy | undefined,
): boolean => {
  if (before === undefined || after === undefined) return before === after;

  return (
    before.maxReplicas === after.maxReplicas && before.targetUtilisation === after.targetUtilisation
  );
};

const isSameObserved = (
  before: ObservedFigures | undefined,
  after: ObservedFigures | undefined,
): boolean =>
  before?.rps === after?.rps &&
  before?.latencyP50Ms === after?.latencyP50Ms &&
  before?.latencyP50LowMs === after?.latencyP50LowMs &&
  before?.latencyP50HighMs === after?.latencyP50HighMs &&
  before?.latencyP99Ms === after?.latencyP99Ms &&
  before?.requestCount === after?.requestCount;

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
      before.title === after.title ? undefined : { before: before.title, after: after.title },
    descriptionChanged: findDescriptionChange(before, after),
    ignoresAdded: listIgnoresBeyond(after, before),
    ignoresRemoved: listIgnoresBeyond(before, after),

    nodesAdded: findAddedIds(beforeNodes, afterNodes),
    nodesRemoved: findRemovedIds(beforeNodes, afterNodes),

    componentsChanged: commonNodes
      .filter(({ before, after }) => before.componentId !== after.componentId)
      .map(({ before, after }) => ({
        nodeId: after.id,
        before: before.componentId,
        after: after.componentId,
      })),

    paramsChanged: commonNodes.flatMap(({ before, after }) => toParamChanges(before, after)),
    replicasChanged: commonNodes
      .filter(({ before, after }) => before.replicas !== after.replicas)
      .map(({ before, after }) => ({
        nodeId: after.id,
        before: before.replicas,
        after: after.replicas,
      })),

    labelsChanged: commonNodes
      .filter(({ before, after }) => before.label !== after.label)
      .map(({ before, after }) => ({
        nodeId: after.id,
        before: before.label,
        after: after.label,
      })),

    notesChanged: commonNodes
      .filter(({ before, after }) => before.notes !== after.notes)
      .map(({ before, after }) => ({
        nodeId: after.id,
        before: before.notes,
        after: after.notes,
      })),

    ownersChanged: commonNodes
      .filter(({ before, after }) => !isSameOwners(before.owners, after.owners))
      .map(({ before, after }) => ({
        nodeId: after.id,
        before: before.owners,
        after: after.owners,
      })),

    autoscaleChanged: commonNodes
      .filter(({ before, after }) => !isSameAutoscale(before.autoscale, after.autoscale))
      .map(({ before, after }) => ({
        nodeId: after.id,
        before: before.autoscale,
        after: after.autoscale,
      })),

    rateLimitChanged: commonNodes
      .filter(({ before, after }) => differs(before.rateLimitRps, after.rateLimitRps))
      .map(({ before, after }) => ({
        nodeId: after.id,
        before: before.rateLimitRps,
        after: after.rateLimitRps,
      })),

    observedChanged: commonNodes
      .filter(({ before, after }) => !isSameObserved(before.observed, after.observed))
      .map(({ before, after }) => ({
        nodeId: after.id,
        before: before.observed,
        after: after.observed,
      })),

    provenanceChanged: commonNodes.flatMap(({ before, after }) =>
      toProvenanceChanges(before, after),
    ),

    edgesAdded: findAddedIds(beforeEdges, afterEdges),
    edgesRemoved: findRemovedIds(beforeEdges, afterEdges),
    edgesChanged: findChangedPairs(beforeEdges, afterEdges).map(({ before, after }) => ({
      edgeId: after.id,
      patch: toEdgePatch(before, after),
    })),

    groupsAdded: findAddedIds(beforeGroups, afterGroups),
    groupsRemoved: findRemovedIds(beforeGroups, afterGroups),
    groupsChanged: findChangedPairs(beforeGroups, afterGroups).map(({ after }) => after.id),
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
 * `tests/design/design-diff.test.ts`, which is keyed by the command union rather than
 * listing it.
 */
export const isEmptyDiff = (diff: DesignDiff): boolean =>
  diff.titleChanged === undefined &&
  diff.descriptionChanged === undefined &&
  diff.ignoresAdded.length === 0 &&
  diff.ignoresRemoved.length === 0 &&
  diff.nodesAdded.length === 0 &&
  diff.nodesRemoved.length === 0 &&
  diff.componentsChanged.length === 0 &&
  diff.paramsChanged.length === 0 &&
  diff.replicasChanged.length === 0 &&
  diff.labelsChanged.length === 0 &&
  diff.ownersChanged.length === 0 &&
  diff.notesChanged.length === 0 &&
  diff.autoscaleChanged.length === 0 &&
  diff.rateLimitChanged.length === 0 &&
  diff.observedChanged.length === 0 &&
  diff.provenanceChanged.length === 0 &&
  diff.edgesAdded.length === 0 &&
  diff.edgesRemoved.length === 0 &&
  diff.edgesChanged.length === 0 &&
  diff.groupsAdded.length === 0 &&
  diff.groupsRemoved.length === 0 &&
  diff.groupsChanged.length === 0;
