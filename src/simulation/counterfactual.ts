import type { Design } from "@/design/design";
import type { NodeStatus } from "@/shared/lib/primitives";
import type { SolveResult } from "@/simulation/output";

/**
 * Asking the board a question, by solving a design that does not exist.
 *
 * `solve()` is pure, so a counterfactual is a second call rather than a second
 * engine — which is the whole reason purity was worth insisting on. Everything
 * here is a plain function of its arguments; nothing reaches a store.
 *
 * **These produce a design to solve, never a design to keep.** A counterfactual
 * is not a `Command`: it must not enter the history, must not touch
 * `contentHash`, and must not be applied so the user can "see it". Applying it
 * would put a node kill in the undo stack and change a design's identity in
 * order to ask a question about it — and the answer to "what breaks if this
 * dies" is worthless if getting it required breaking the design.
 */

/**
 * The same design with one node stopped.
 *
 * `replicas: 0` is the whole mechanism, and it needs no schema support: the
 * solver already reports `down` for a node with capacity and no replicas
 * (`statusFor`), already gives it `effectiveRps: 0`, and already sheds
 * everything offered to it. The failure model for a dead node was written in
 * Milestone 1 and has had nothing to drive it until now.
 *
 * A node whose component declares no `rpsPerReplica` — a client — is
 * unaffected by this, and correctly so rather than by oversight: traffic enters
 * at `TrafficClass.source` regardless of replica count, so a client is a
 * boundary condition on the model rather than a component that can fail inside
 * it. The UI does not offer the question where the answer would be "nothing".
 */
export const withNodeDown = (design: Design, nodeId: string): Design => ({
  ...design,
  nodes: design.nodes.map((node) => (node.id === nodeId ? { ...node, replicas: 0 } : node)),
});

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
   * than deleting it — so these are empty for a blast radius and were the
   * reason this was keyed off `before` alone. A design diff is mostly ABOUT
   * nodes arriving and leaving, and without these the affected list cannot
   * explain the deltas above it: remove a datastore and `p99Ms` collapses while
   * nothing in `affected` mentions the node that left.
   *
   * Ids only. There is no honest `NodeImpact` for a node with one side — an
   * `errorRate` delta needs two numbers, and reporting the one it has against
   * an implied zero would say a healthy new node had made things worse.
   */
  appeared: string[];
  disappeared: string[];
}

/**
 * The traffic levels the sweep actually solves.
 *
 * Every rung is solved, and only rungs are ever reported — a tool that says
 * "gives way at 4×" when it checked 2× and 4× is claiming a precision it does
 * not have. That is why this is not powers of two: doubling makes every answer
 * a factor-of-two interval, and "somewhere between 2× and 4×" is not the
 * ordering the question asks for.
 *
 * Bounded by the traffic slider's own maximum, so every answer is somewhere the
 * user can actually go and check.
 */
export const TRAFFIC_LADDER: readonly number[] = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];

/** `idle` is a node nothing reaches, not a node coping. Neither is a problem. */
const COPING: readonly NodeStatus[] = ["idle", "healthy"];

export interface BreakingPoint {
  nodeId: string;
  /** The first rung at which it stopped coping. Always a rung that was solved. */
  atTrafficFactor: number;
  /** What it became there. */
  status: NodeStatus;
  /** How full it was at that rung — the tie-break, and worth showing. */
  utilisation: number;
}

/**
 * Which node gives way first, and at what traffic — an ordering, not a table.
 *
 * Nodes that cope all the way up the ladder are omitted rather than listed as
 * fine. The board already shows what is happening now; the only thing this adds
 * is what happens next, and padding it with everything that does not break
 * would bury the one line worth reading.
 *
 * **Ties break on utilisation, not on design order**, and that matters more than
 * it sounds. Backpressure means a service and the store it calls routinely give
 * way on the same rung — the store fills, its latency rises, and the caller's
 * concurrency runs out behind it. Ordered by position in the document, the
 * caller can come first, which reads as "the app server is the bottleneck" when
 * it is the symptom. Fullest-first puts the thing closest to its own ceiling at
 * the top, which is the likelier cause.
 */
export const breakingPoints = (
  sweep: readonly { trafficFactor: number; solution: SolveResult }[],
): BreakingPoint[] => {
  const rungs = [...sweep].sort((left, right) => left.trafficFactor - right.trafficFactor);
  const nodeIds = Object.keys(rungs[0]?.solution.nodes ?? {});

  return nodeIds
    .flatMap((nodeId): BreakingPoint[] => {
      const broke = rungs.find((rung) => {
        const status = rung.solution.nodes[nodeId]?.status;
        return status !== undefined && !COPING.includes(status);
      });

      const state = broke?.solution.nodes[nodeId];
      if (!broke || !state) return [];

      return [
        {
          nodeId,
          atTrafficFactor: broke.trafficFactor,
          status: state.status,
          utilisation: state.utilisation,
        },
      ];
    })
    .sort(
      (left, right) =>
        left.atTrafficFactor - right.atTrafficFactor || right.utilisation - left.utilisation,
    );
};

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
