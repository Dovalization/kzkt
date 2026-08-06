import { canonicalJson } from "./content-hash";

import type { Container, Design, Edge, EdgePatch, NodeInstance } from "@/engine/schema";
import type { SolveResult } from "@/simulation/output";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * What changed between two designs.
 *
 * Semantic rather than textual, and computed from the two designs rather than
 * from the commands between them. Replaying commands would give a narrative —
 * "added a cache, then removed it" — and the question this answers is the other
 * one: is the design different now, and how. Six edits that cancel out are no
 * diff, which is what someone comparing two points actually wants to know.
 *
 * Pure and headless, so a diff can be taken between any two designs: two points
 * in one session's history, a design and its last save, or two saved designs.
 * The store supplies the designs; nothing here knows a cursor exists.
 *
 * The solved `impact` block is deliberately not computed here. `solve()` needs
 * the registry, which the engine never loads — the caller pins one workload,
 * solves both sides, and attaches it. That split is also what keeps the
 * comparison ATTRIBUTABLE: both sides answer under today's traffic model, so a
 * difference is a difference in the design and nothing else.
 */

const differs = (before: unknown, after: unknown): boolean =>
  canonicalJson(before) !== canonicalJson(after);

const byId = <T extends { id: string }>(items: readonly T[]): ReadonlyMap<string, T> =>
  new Map(items.map((item) => [item.id, item]));

/** Ids in `after` and not in `before`. */
const addedIds = (before: ReadonlyMap<string, unknown>, after: ReadonlyMap<string, unknown>) =>
  [...after.keys()].filter((id) => !before.has(id));

const removedIds = (before: ReadonlyMap<string, unknown>, after: ReadonlyMap<string, unknown>) =>
  [...before.keys()].filter((id) => !after.has(id));

/**
 * Every key either side states, so a param going absent is a change.
 *
 * Params are sparse (invariant 3), so absence means "the registry's default is
 * in force" — a real value, and moving to or from it is a real edit. Reading
 * only `after`'s keys would report setting a param and stay silent on clearing
 * one.
 */
const paramChangesFor = (
  before: NodeInstance,
  after: NodeInstance,
): DesignDiff["paramsChanged"] => {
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

/**
 * The minimal patch that turns `before` into `after` — only the fields that
 * moved, with a cleared field present as `undefined`.
 *
 * That last part is the whole reason this is a patch rather than the new edge.
 * `commands.ts` reads a key present with `undefined` as "clear this" and an
 * absent key as "leave it alone", and a diff that dropped the cleared keys
 * would describe an edit that cannot be replayed: removing a timeout would read
 * as changing nothing.
 */
const edgePatchFor = (before: Edge, after: Edge): EdgePatch => {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]) as Set<keyof Edge>;

  return [...keys]
    .filter((key) => differs(before[key], after[key]))
    .reduce<Record<string, unknown>>((patch, key) => {
      patch[key] = after[key];
      return patch;
    }, {}) as EdgePatch;
};

/**
 * Items present on BOTH sides, paired.
 *
 * Both sides in hand rather than an id to look up again, which is what keeps
 * "this one is in both" a fact the compiler holds rather than a non-null
 * assertion restating what the filter above it already decided.
 */
const commonPairs = <T extends { id: string }>(
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
): { previous: T; current: T }[] =>
  [...after.values()].flatMap((current) => {
    const previous = before.get(current.id);
    return previous ? [{ previous, current }] : [];
  });

const changedPairs = <T extends { id: string }>(
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
): { previous: T; current: T }[] =>
  commonPairs(before, after).filter(({ previous, current }) => differs(previous, current));

/**
 * Semantic, not textual — a YAML diff is useless for comparing topologies.
 *
 * Complete with respect to `canonicalDesignForm`, and tested that way rather
 * than field by field: if two designs hash differently, this reports something.
 * A diff that can say "no changes" about two designs the storage layer calls
 * different is worse than no diff, because the whole point is deciding whether
 * an edit did anything.
 *
 * That property is what added `containersChanged`. `setContainer` has been a
 * working command since Phase 0 — no UI reaches it, but the reducer and its
 * tests do — so a diff without it had a reachable hole, and the property found
 * it rather than someone remembering.
 *
 * `layout` is excluded, per invariant 11: moving a node is not a change to the
 * design, and `canonicalDesignForm` drops it for the same reason.
 */
export interface DesignDiff {
  nodesAdded: string[];
  nodesRemoved: string[];
  paramsChanged: { nodeId: string; key: string; from: unknown; to: unknown }[];
  replicasChanged: { nodeId: string; from: number; to: number }[];
  edgesAdded: string[];
  edgesRemoved: string[];
  edgesChanged: { edgeId: string; patch: EdgePatch }[];
  containersAdded: string[];
  containersRemoved: string[];
  containersChanged: string[];
  /** Both sides solved under one pinned workload. This is the payoff. */
  impact?: {
    workload: WorkloadSpec;
    before: SolveResult["system"];
    after: SolveResult["system"];
  };
}

export function diffDesigns(before: Design, after: Design): DesignDiff {
  const beforeNodes = byId(before.nodes);
  const afterNodes = byId(after.nodes);
  const beforeEdges = byId(before.edges);
  const afterEdges = byId(after.edges);
  const beforeContainers = byId<Container>(before.containers ?? []);
  const afterContainers = byId<Container>(after.containers ?? []);

  // Nodes present on both sides, so a change is a change rather than an
  // addition wearing one.
  const commonNodes = commonPairs(beforeNodes, afterNodes);

  return {
    nodesAdded: addedIds(beforeNodes, afterNodes),
    nodesRemoved: removedIds(beforeNodes, afterNodes),

    paramsChanged: commonNodes.flatMap(({ previous, current }) =>
      paramChangesFor(previous, current),
    ),
    replicasChanged: commonNodes
      .filter(({ previous, current }) => previous.replicas !== current.replicas)
      .map(({ previous, current }) => ({
        nodeId: current.id,
        from: previous.replicas,
        to: current.replicas,
      })),

    edgesAdded: addedIds(beforeEdges, afterEdges),
    edgesRemoved: removedIds(beforeEdges, afterEdges),
    edgesChanged: changedPairs(beforeEdges, afterEdges).map(({ previous, current }) => ({
      edgeId: current.id,
      patch: edgePatchFor(previous, current),
    })),

    containersAdded: addedIds(beforeContainers, afterContainers),
    containersRemoved: removedIds(beforeContainers, afterContainers),
    containersChanged: changedPairs(beforeContainers, afterContainers).map(
      ({ current }) => current.id,
    ),
  };
}

/**
 * Whether a diff says anything at all.
 *
 * The surface needs this and so does the completeness test: "no changes" is a
 * claim, and it has to be one thing rather than seven emptiness checks written
 * out at each call site and one of them forgotten when a field is added.
 *
 * `impact` is not consulted. Two identical designs solve identically, so an
 * impact block on an empty diff says nothing changed in a longer form.
 */
export const isEmptyDiff = (diff: DesignDiff): boolean =>
  diff.nodesAdded.length === 0 &&
  diff.nodesRemoved.length === 0 &&
  diff.paramsChanged.length === 0 &&
  diff.replicasChanged.length === 0 &&
  diff.edgesAdded.length === 0 &&
  diff.edgesRemoved.length === 0 &&
  diff.edgesChanged.length === 0 &&
  diff.containersAdded.length === 0 &&
  diff.containersRemoved.length === 0 &&
  diff.containersChanged.length === 0;
