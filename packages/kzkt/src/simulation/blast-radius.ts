import { compareSolves, type SolveComparison } from "./solve-diff";
import { solveWithRetryStorm } from "./solver";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";

/**
 * The same design with one node stopped: a design to solve, never one to keep. It is not a
 * `Command` and must not enter the history.
 *
 * The scaler stops with the node. `getScaledReplicas` sizes an autoscaled fleet from its load, so
 * with the policy kept a stopped fleet grows back and the answer is that nothing breaks.
 */
export const buildDesignWithNodeDown = (design: Design, nodeId: string): Design => ({
  ...design,
  nodes: design.nodes.map((node) => {
    if (node.id !== nodeId) return node;
    const { autoscale: _scaler, ...fixedFleet } = node;
    return { ...fixedFleet, replicas: 0 };
  }),
});

/** What changes when one node stops: the solve with it down, against the solve of the same input. */
export const findBlastRadius = (
  input: SolveInput,
  nodeId: string,
  baseline: SolveResult,
  components: ReadonlyMap<string, ComponentDefinition>,
): SolveComparison =>
  compareSolves(
    baseline,
    solveWithRetryStorm(
      { ...input, design: buildDesignWithNodeDown(input.design, nodeId) },
      { components, shouldCheckBurst: false },
    ),
  );
