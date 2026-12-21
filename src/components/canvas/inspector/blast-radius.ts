import type { NodeImpact, SolveComparison } from "kzkt/simulation/solve-diff";

/**
 * The nodes that stop working with this one, the worst first: the biggest rise in errors, and a
 * node with a change of status and no visible rise in errors after those. The node that died is
 * the premise, not the consequence.
 */
export const findTakenWithIt = (comparison: SolveComparison, nodeId: string): NodeImpact[] =>
  comparison.affected
    .filter((impact) => impact.nodeId !== nodeId)
    .sort((left, right) => right.errorRate - left.errorRate);
