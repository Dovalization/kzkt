import { segmentKindsFrom } from "../workload";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveResult } from "kzkt/simulation/output";
import type { TrafficSegmentKind, WorkloadInput } from "kzkt/simulation/workload";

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
   * What each declared segment is, for `carriesKind`.
   *
   * Kinds and not the segments, on the same reasoning as `DesignIndex`: a
   * rule asks whether an edge carries a write, never what the write is
   * called. The `label` a message would want is the language layer's, and
   * this layer's messages are authored in the registry rather than assembled
   * from data.
   */
  segmentKinds: ReadonlyMap<string, TrafficSegmentKind>;
}

export const ruleContext = (
  design: Design,
  solution: SolveResult,
  components: ReadonlyMap<string, ComponentDefinition>,
  workload: WorkloadInput,
): RuleContext => ({
  design,
  solution,
  components,
  nodesById: new Map(design.nodes.map((node) => [node.id, node])),
  segmentKinds: segmentKindsFrom(workload),
});
