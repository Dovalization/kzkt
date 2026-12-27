import { toActiveRequestClassKinds } from "../workload";
import { findRefusingWithoutCaches } from "./empty-caches";
import { buildOutgoingEdgesByNode, buildRequestClassReach } from "./reach";
import { findRepeatedCallEdgeIds } from "./same-call";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveResult } from "kzkt/simulation/output";
import type { RequestClassKind, WorkloadInput } from "kzkt/simulation/workload";

/**
 * Everything a predicate is allowed to read.
 *
 * Three inputs, and the third is why rules cannot live inside `solve()`:
 * `NodePredicate.archetype` needs the registry, and the engine never loads one
 * — component definitions arrive as arguments, exactly as `SolveOptions` passes
 * them to the solver.
 *
 * The solution is read-only here in the strongest sense. A rule can observe
 * that a datastore is at 320% and it cannot make it 321% — the same boundary
 * invariant 10 draws around the language layer, one layer down. Nothing in
 * `rules/` returns a number that feeds anything.
 */
export interface RuleContext {
  design: Design;
  solution: SolveResult;
  components: ReadonlyMap<string, ComponentDefinition>;
  /** Built once per evaluation; `from`/`to` resolve an endpoint per edge. */
  nodesById: ReadonlyMap<string, NodeInstance>;
  /**
   * What each request class CARRYING TRAFFIC is, for `carriesKind`.
   *
   * Kinds and not the request classes, on the same reasoning as `DesignIndex`: a
   * rule asks whether an edge carries a write, never what the write is
   * called. The `label` a message would want is the language layer's, and
   * this layer's messages are authored in the registry rather than assembled
   * from data.
   *
   * `toActiveRequestClassKinds` rather than the solver's `toRequestClassKinds`, so a
   * request class declared at a rate of zero is absent here. A rule asking what an
   * edge carries is asking about traffic, and a parked traffic class is not
   * traffic — see that function for the failure it fixes.
   */
  requestClassKinds: ReadonlyMap<string, RequestClassKind>;
  /**
   * Which request types reach each edge, for every clause that asks about a type.
   *
   * Built once per evaluation, for the reason `nodesWithDownstream` is: it is a walk
   * over the whole design, and the matcher asks per edge per predicate.
   * `buildRequestClassReach` has the walk, and why no rate enters it.
   */
  requestClassesReaching: ReadonlyMap<string, ReadonlySet<string>>;
  /** The same walk, read at the nodes: which types arrive at each one. */
  requestClassesArriving: ReadonlyMap<string, ReadonlySet<string>>;
  /** The edges that make the same call as another one, for `repeatsCall`. */
  repeatedCallEdgeIds: ReadonlySet<string>;
  /** Every edge, grouped by the node it leaves, for `declaredOutboundShare`. */
  outgoingEdges: ReadonlyMap<string, readonly Edge[]>;
  /**
   * Which nodes have something behind them, for `NodePredicate.hasDownstream`.
   *
   * Built once per evaluation, like `nodesById`, because the alternative is a
   * scan of every edge per node per predicate — and the matcher runs its
   * clauses over the whole design for each operand of an `all`.
   *
   * A SET rather than a count: the predicate is a boolean on purpose, and
   * carrying the number here would be the first half of widening it by
   * accident. See `NodePredicate.hasDownstream`.
   */
  nodesWithDownstream: ReadonlySet<string>;
  /**
   * For `refusesWithoutCaches`. Solved on the first read where no answer is given, so a design that
   * no rule asks about pays nothing.
   */
  getRefusingWithoutCaches: () => ReadonlySet<string>;
}

export const buildRuleContext = (
  design: Design,
  solution: SolveResult,
  components: ReadonlyMap<string, ComponentDefinition>,
  workload: WorkloadInput,
  /** The traffic that `solution` was solved at, for the one rule that solves again. */
  trafficFactor = 1,
  /** The answer of those solves, from a caller that runs them off its thread. */
  refusingWithoutCaches?: ReadonlySet<string>,
): RuleContext => {
  const reach = buildRequestClassReach(design, components, workload);

  const cold: { refusing?: ReadonlySet<string> } = refusingWithoutCaches
    ? { refusing: refusingWithoutCaches }
    : {};
  const getRefusingWithoutCaches = (): ReadonlySet<string> => {
    cold.refusing ??= findRefusingWithoutCaches(
      { design, workload, trafficFactor, registryVersion: "empty-caches" },
      components,
    );
    return cold.refusing;
  };

  return {
    getRefusingWithoutCaches,
    design,
    solution,
    components,
    nodesById: new Map(design.nodes.map((node) => [node.id, node])),
    requestClassKinds: toActiveRequestClassKinds(workload),
    requestClassesReaching: reach.byEdge,
    requestClassesArriving: reach.byNode,
    repeatedCallEdgeIds: findRepeatedCallEdgeIds(design, reach.byEdge),
    outgoingEdges: buildOutgoingEdgesByNode(design),
    nodesWithDownstream: new Set(design.edges.map((edge) => edge.from.nodeId)),
  };
};
