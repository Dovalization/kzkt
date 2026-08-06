import type { NodeStatus } from "@/shared/lib/primitives";
import type { SolveResult } from "@/simulation/output";

/**
 * What changed between two solves of one shape of question or another.
 *
 * Generic over WHY there are two: `blast-radius.tsx` diffs a real solve
 * against `withNodeDown`'s hypothetical one (`counterfactual.ts`);
 * `design-diff.tsx` diffs the design's own solve before and after a real
 * edit, no counterfactual involved. Both need the same answer to "what moved
 * and by how much", so it lives once, here, rather than twice with the two
 * callers quietly drifting apart on what counts as a material change.
 */

/**
 * One node's share of the blast, which is mostly NOT a status change.
 *
 * The obvious reading of "what breaks if this dies" is "what else goes red",
 * and the model says otherwise: a hard-down dependency fails *fast*. Its
 * latency collapses to its own service time, so callers are not blocked, their
 * occupancy does not rise, and `status` — which is driven by utilisation and
 * in-flight work — does not move at all. What moves is `errorRate`, from
 * essentially zero to essentially one.
 *
 * So the blast radius is measured in errors and reported in status only when
 * there is a status to report. Listing status changes alone would have shown an
 * empty answer for the case the feature exists to explain.
 */
export interface NodeImpact {
  nodeId: string;
  /** Present only when it actually moved. */
  status?: { from: NodeStatus; to: NodeStatus };
  /** after − before. Positive is worse. */
  errorRate: number;
}

/**
 * A tenth of a percentage point. Below this a change is float noise from a
 * re-solve rather than a consequence worth naming.
 */
const MATERIAL_ERROR_RATE_CHANGE = 0.001;

/**
 * Signed `after − before`, so a positive `p99Ms` or `errorRate` reads as worse
 * and a positive `availability` reads as better. Not absolute values: the
 * question is what changed, and a delta that hides its direction answers a
 * different one.
 */
export interface SolveComparison {
  p99Ms: number;
  errorRate: number;
  availability: number;
  totalRps: number;
  /** Every node present in BOTH that moved, in `before`'s node order. */
  affected: NodeImpact[];
  /**
   * Nodes on one side only.
   *
   * A counterfactual keeps the node set — `withNodeDown` stops a node rather
   * than deleting it — so these are empty for a blast radius. A design diff is
   * mostly ABOUT nodes arriving and leaving, and without these the affected
   * list cannot explain the deltas above it: remove a datastore and `p99Ms`
   * collapses while nothing in `affected` mentions the node that left.
   *
   * Ids only. There is no honest `NodeImpact` for a node with one side — an
   * `errorRate` delta needs two numbers, and reporting the one it has against
   * an implied zero would say a healthy new node had made things worse.
   */
  appeared: string[];
  disappeared: string[];
}

export const compareSolves = (before: SolveResult, after: SolveResult): SolveComparison => ({
  p99Ms: after.system.p99 - before.system.p99,
  errorRate: after.system.errorRate - before.system.errorRate,
  availability: after.system.availability - before.system.availability,
  totalRps: after.system.totalRps - before.system.totalRps,

  // Nodes on one side only are reported as such rather than dropped by a map
  // lookup that returns nothing. That was this function's one open edge: keyed
  // off `before`, a removed node fell out silently and an added one was never
  // looked for, which was harmless while only the counterfactual called it —
  // `withNodeDown` stops a node, it does not delete one — and is exactly what a
  // design diff does on purpose.
  appeared: Object.keys(after.nodes).filter((nodeId) => !(nodeId in before.nodes)),
  disappeared: Object.keys(before.nodes).filter((nodeId) => !(nodeId in after.nodes)),

  affected: Object.entries(before.nodes).flatMap(([nodeId, beforeState]): NodeImpact[] => {
    const afterState = after.nodes[nodeId];
    if (!afterState) return [];

    const errorRate = afterState.errorRate - beforeState.errorRate;
    const hasMovedStatus = afterState.status !== beforeState.status;
    if (!hasMovedStatus && Math.abs(errorRate) < MATERIAL_ERROR_RATE_CHANGE) return [];

    return [
      {
        nodeId,
        ...(hasMovedStatus ? { status: { from: beforeState.status, to: afterState.status } } : {}),
        errorRate,
      },
    ];
  }),
});
