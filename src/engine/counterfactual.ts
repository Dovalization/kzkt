import type { NodeStatus, Scene, SolveResult } from "./schema";

/**
 * Asking the board a question, by solving a design that does not exist.
 *
 * `solve()` is pure, so a counterfactual is a second call rather than a second
 * engine — which is the whole reason purity was worth insisting on. Everything
 * here is a plain function of its arguments; nothing reaches a store.
 *
 * **These produce a scene to solve, never a scene to keep.** A counterfactual
 * is not a `Command`: it must not enter the history, must not touch
 * `contentHash`, and must not be applied so the user can "see it". Applying it
 * would put a node kill in the undo stack and change a design's identity in
 * order to ask a question about it — and the answer to "what breaks if this
 * dies" is worthless if getting it required breaking the design.
 */

/**
 * The same scene with one node stopped.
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
export const withNodeDown = (scene: Scene, nodeId: string): Scene => ({
  ...scene,
  nodes: scene.nodes.map((node) => (node.id === nodeId ? { ...node, replicas: 0 } : node)),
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
  /** Every node that moved, in `before`'s node order. */
  affected: NodeImpact[];
}

export const compareSolves = (before: SolveResult, after: SolveResult): SolveComparison => ({
  p99Ms: after.system.p99 - before.system.p99,
  errorRate: after.system.errorRate - before.system.errorRate,
  availability: after.system.availability - before.system.availability,
  totalRps: after.system.totalRps - before.system.totalRps,

  // Keyed off `before`, so a node present in only one of the two is not
  // reported as a change. Nothing produces that today — a counterfactual keeps
  // the node set — but one that removed a node should say so explicitly rather
  // than have it fall out of a map lookup.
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
