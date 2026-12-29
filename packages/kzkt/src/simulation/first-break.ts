import { isAwaited } from "kzkt/simulation/solver/edge";
import { TRAFFIC_LADDER } from "kzkt/simulation/traffic-sweep";

import { FAILING_CALL_SHARE } from "./rules/failing-nodes";

import type { Design, Edge } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** The traffic that the design declares, as a factor. */
const DECLARED_FACTOR = TRAFFIC_LADDER[0] ?? 1;

/**
 * The factor up to which a node counts as one of the first: where the first one gives way, or the
 * declared traffic where that is higher, because all that gives way below it has already done so.
 */
export const getFirstBreakReach = (first: BreakingPoint): number =>
  Math.max(first.atTrafficFactor, DECLARED_FACTOR);

/** The nodes that give way first as traffic grows, and where. */
export interface FirstBreak {
  atTrafficFactor: number;
  /** The causes, the fullest first. */
  nodeIds: readonly string[];
}

/**
 * Of the nodes that give way first, those that the solve does not prove to be an effect of
 * another of them. A node is an effect where it queues for its calls, and each call below it
 * that fails ends at another of the nodes. `solution` is the solve at `getFirstBreakReach`.
 *
 * `waitedOnEdgeId` is not read: it moves with the order of the request classes.
 */
export const findFirstBreak = (
  points: readonly BreakingPoint[],
  design: Design,
  solution: SolveResult,
): FirstBreak | undefined => {
  const [first] = points;
  if (first === undefined) return undefined;

  const reach = getFirstBreakReach(first);
  const tied = points.filter((point) => point.atTrafficFactor <= reach);
  const isWaiting = (nodeId: string): boolean => solution.nodes[nodeId]?.status === "queueing";
  const ownLimits = new Set(tied.map((point) => point.nodeId).filter((id) => !isWaiting(id)));
  const isFailing = (edge: Edge): boolean =>
    (solution.edges[edge.id]?.errorRate ?? 0) >= FAILING_CALL_SHARE;

  // One answer for each node: a design with many joins has more paths than can be walked.
  const answers = new Map<string, boolean>();

  /** Whether the node has failing calls, and each of them ends at a node with its own limit. */
  const failsOnlyFromOwnLimits = (nodeId: string): boolean => {
    const known = answers.get(nodeId);
    if (known !== undefined) return known;

    // A node that is met again while its own calls are walked is on a loop, which proves nothing.
    answers.set(nodeId, false);
    const failingCalls = design.edges.filter(
      (edge) => edge.from.nodeId === nodeId && isAwaited(edge) && isFailing(edge),
    );
    const isProven =
      failingCalls.length > 0 &&
      failingCalls.every(({ to }) => ownLimits.has(to.nodeId) || failsOnlyFromOwnLimits(to.nodeId));
    answers.set(nodeId, isProven);
    return isProven;
  };

  const isEffect = (nodeId: string): boolean => isWaiting(nodeId) && failsOnlyFromOwnLimits(nodeId);

  return {
    atTrafficFactor: first.atTrafficFactor,
    nodeIds: tied.map((point) => point.nodeId).filter((id) => !isEffect(id)),
  };
};
