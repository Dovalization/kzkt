import type { ComponentDef, NodeInstance, Scene, SolveResult } from "../schema";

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
  scene: Scene;
  solution: SolveResult;
  components: ReadonlyMap<string, ComponentDef>;
  /** Built once per evaluation; `from`/`to` resolve an endpoint per edge. */
  nodesById: ReadonlyMap<string, NodeInstance>;
}

export const ruleContext = (
  scene: Scene,
  solution: SolveResult,
  components: ReadonlyMap<string, ComponentDef>,
): RuleContext => ({
  scene,
  solution,
  components,
  nodesById: new Map(scene.nodes.map((node) => [node.id, node])),
});
