import { type Capacity, capacityFrom } from "./capacity";
import { type ClassRates, totalFrom } from "./class-rates";
import { resolveCapacity, type ResolvedCapacity } from "./resolve-capacity";

import type { Design, Edge, NodeInstance } from "@/design/design";
import type { ComponentDef } from "@/registry/component";

/**
 * The design, resolved once per `solve()` call, and admission control — what
 * each node will actually accept of what it is offered. Everything downstream
 * of a round (`resolve.ts`) walks this index rather than the design.
 */

/**
 * One node, resolved once per `solve()` call rather than once per round.
 *
 * Before this, `propagate`'s `componentFor`/`resolvedFor`/`capacityFor`
 * closures each did `design.nodes.find(...)` — O(V) — and `resolvedFor` ran
 * `resolveCapacity` fresh every call, even though a node's resolved capacity
 * never changes mid-solve. Called from inside a round that itself runs once
 * per node per edge, that was O(V²) per round before the per-round multiplier.
 */
export interface DesignIndexEntry {
  node: NodeInstance;
  component: ComponentDef | undefined;
  resolved: ResolvedCapacity;
  capacity: Capacity;
}

export interface DesignIndex {
  nodes: ReadonlyMap<string, DesignIndexEntry>;
  edges: readonly Edge[];
  /** Sync out-edges, grouped by source — the post-order walk's recursion set. */
  syncOutEdges: ReadonlyMap<string, readonly Edge[]>;
  /**
   * The one thing here that comes from the workload rather than the design.
   *
   * It rides along because every consumer of it already holds this index and
   * would otherwise need the workload threaded beside it — a second parameter
   * following the first through the walk, the round and the edge readouts, to
   * answer one question. Ids only, so no language-layer field reaches the
   * solver (invariant 10).
   */
  writeClassIds: ReadonlySet<string>;
}

export function buildDesignIndex(
  design: Design,
  components: ReadonlyMap<string, ComponentDef>,
  writeClassIds: ReadonlySet<string>,
): DesignIndex {
  const nodes = new Map<string, DesignIndexEntry>(
    design.nodes.map((node) => {
      const component = components.get(node.component);
      const resolved = resolveCapacity(node, component);
      const capacity = capacityFrom(node, resolved);
      return [node.id, { node, component, resolved, capacity }];
    }),
  );

  const syncOutEdges = design.edges
    .filter((edge) => edge.mode === "sync")
    .reduce((byNode, edge) => {
      byNode.set(edge.from.node, [...(byNode.get(edge.from.node) ?? []), edge]);
      return byNode;
    }, new Map<string, Edge[]>());

  return { nodes, edges: design.edges, syncOutEdges, writeClassIds };
}

/**
 * How much of what arrived actually gets served.
 *
 * Two zeroes that mean opposite things, and conflating them was a real bug.
 * `Capacity.effectiveRps` is `0` both for a client — which declares no
 * `rpsPerReplica` and is a traffic source rather than a server — and for a node
 * that declares capacity but has been scaled to zero replicas. The original
 * guard was `effectiveRps > 0`, which read both as "no ceiling" and served
 * everything, so a node the solver reported as `down` passed 100% of its load
 * with no errors.
 *
 * Nothing caught it because nothing produced a dead node: `statusFrom` has
 * returned `down` since Milestone 1 and had no caller until the counterfactual
 * in `engine/counterfactual.ts` gave it one. A declared-and-never-driven branch
 * agreeing with the rest of the model turns out to be a coincidence.
 *
 * `resolved.rpsPerReplica` is the discriminator, exactly as it is in
 * `statusFrom` — whether this thing has a throughput limit at all is a property
 * of the component, not of how many copies are running.
 */
const servedFraction = (entry: DesignIndexEntry | undefined, offeredTotal: number): number => {
  if (!entry || entry.resolved.rpsPerReplica <= 0) return 1;

  const effectiveRps = entry.capacity.effectiveRps;
  if (effectiveRps <= 0) return 0;

  // The operating ceiling, not the physical one. `shedAbove` is described by
  // `CapacitySpec` as "utilisation at which it begins shedding rather than
  // queueing" — a behavioural claim, and until now nothing behaved: a store
  // declaring `shedAbove: 0.9` reported `shedding` from 90% while serving
  // every request, so the word on the board meant nothing.
  //
  // A load shedder refuses work BEFORE saturation, on purpose, to keep latency
  // bounded and the queue finite. So the rate it will accept is its shed
  // threshold, and offering more than that gets the excess refused rather than
  // queued. `shedAbove` defaults to 1, which is exactly the old behaviour —
  // shedding only once capacity is genuinely gone.
  const acceptedRps = effectiveRps * entry.resolved.shedAbove;

  // Proportional: a node under pressure drops classes evenly rather than
  // choosing between them. Picking which class to sacrifice is a real feature
  // (priority shedding) and a different one.
  return offeredTotal > acceptedRps ? acceptedRps / offeredTotal : 1;
};

export const servedFrom = (
  offered: ReadonlyMap<string, ClassRates>,
  designIndex: DesignIndex,
): Map<string, ClassRates> =>
  new Map(
    [...offered.entries()].map(([nodeId, rates]) => {
      const fraction = servedFraction(designIndex.nodes.get(nodeId), totalFrom(rates));

      return [nodeId, new Map([...rates].map(([id, rate]) => [id, rate * fraction]))] as const;
    }),
  );
