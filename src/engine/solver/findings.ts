import { isByClassWrapped } from "./by-class";

import type { Edge, EdgeState, Finding, FindingSubject, NodeState, RetryPolicy } from "../schema";
import type { Flow } from "./propagate";

/**
 * Subjects carry their kind, because half the findings below name nodes and
 * half name edges, and a reader of the flat list has no way to tell.
 */
const nodeSubjects = (ids: readonly string[]): FindingSubject[] =>
  ids.map((id) => ({ kind: "node", id }));

const edgeSubjects = (edges: readonly Edge[]): FindingSubject[] =>
  edges.map((edge) => ({ kind: "edge", id: edge.id }));

/** Every `RetryPolicy` an edge declares, regardless of `byClass` wrapping. */
function retryPoliciesOf(edge: Edge): RetryPolicy[] {
  if (edge.retry === undefined) return [];
  if (!isByClassWrapped(edge.retry)) return [edge.retry];
  return [
    ...Object.values(edge.retry.byClass),
    ...(edge.retry.default ? [edge.retry.default] : []),
  ];
}

const MODELLED_BACKOFF: RetryPolicy["backoff"][] = ["none", undefined];

const declaresUnmodelledBackoff = (edge: Edge): boolean =>
  retryPoliciesOf(edge).some(
    (policy) => !MODELLED_BACKOFF.includes(policy.backoff) || policy.jitter === true,
  );

/**
 * Amplification past this, landing on a node that is already saturated,
 * reads as a storm rather than noise. `attemptMultiplier` is bounded by the
 * attempt budget, so any threshold strictly between 1 (no amplification at
 * all) and the smallest realistic attempt count is meaningful; 1.5 sits
 * comfortably past "a little retry traffic" while still catching real
 * multiplication well before it reaches a budget's ceiling.
 */
const RETRY_STORM_AMPLIFICATION_THRESHOLD = 1.5;

const retryStormyEdges = (
  edges: Edge[],
  edgeStates: Record<string, EdgeState>,
  nodes: Record<string, NodeState>,
): Edge[] =>
  edges.filter((edge) => {
    const state = edgeStates[edge.id];
    const target = nodes[edge.to.node];
    return (
      state !== undefined &&
      state.amplification > RETRY_STORM_AMPLIFICATION_THRESHOLD &&
      target?.status === "saturated"
    );
  });

/**
 * Facts about the solve itself, not about the design. Rules produce the latter,
 * and they are a separate mechanism.
 */
export const solveFindings = (
  edges: Edge[],
  edgeStates: Record<string, EdgeState>,
  nodes: Record<string, NodeState>,
  flow: Flow,
): Finding[] => [
  ...(flow.outcome === "growing"
    ? [
        {
          ruleId: "solve.did-not-converge",
          severity: "error" as const,
          subjects: nodeSubjects(flow.divergence ? [flow.divergence.nodeId] : []),
          message: "Load keeps growing each pass — nothing in this loop has a capacity ceiling.",
          explain:
            "A cycle feeds load back into itself and none of the nodes on it declare a throughput limit, so there is nothing to bound it. The numbers below are the last pass rather than a settled answer. A loop between nodes that DO have limits settles on its own, into mutual saturation.",
        },
      ]
    : []),
  ...(flow.outcome === "oscillating"
    ? [
        {
          ruleId: "solve.oscillates",
          severity: "error" as const,
          subjects: nodeSubjects(flow.divergence ? [flow.divergence.nodeId] : []),
          message:
            "Load is cycling between rounds rather than settling — a limit cycle, not a runaway.",
          explain:
            "Round-over-round load keeps flipping direction instead of converging, even after damping engaged to try to quash it. This is the one non-monotonicity the model has: per-class fan-out, share or `carries` combined with proportional shedding, where one class's growth can push another's served share down enough to reverse a downstream total. The numbers below are the last pass, not a settled answer.",
        },
      ]
    : []),
  ...(flow.outcome === "unfinished"
    ? [
        {
          ruleId: "solve.still-settling",
          severity: "warn" as const,
          subjects: nodeSubjects(flow.divergence ? [flow.divergence.nodeId] : []),
          message: "The solve hit its iteration cap while still closing in on a fixed point.",
          explain:
            "Round-over-round movement was small and shrinking, not growing or cycling — this is an unfinished sum at the cap, not a finding about the design. The numbers below are close to settled rather than exact.",
        },
      ]
    : []),
  ...(flow.outcome === "settled"
    ? (() => {
        const stormy = retryStormyEdges(edges, edgeStates, nodes);
        return stormy.length > 0
          ? [
              {
                ruleId: "solve.retry-storm",
                severity: "error" as const,
                subjects: edgeSubjects(stormy),
                message: "Retries are multiplying load onto a node that is already saturated.",
                explain:
                  "The solve settled, but not because the retries stopped costing anything — attempts are bounded, so the storm converges instead of running away, to a fixed point where the target absorbs several times the load a single try would. This is the retry storm this milestone exists to make visible.",
              },
            ]
          : [];
      })()
    : []),
  ...(edges.some((edge) => edge.mode === "async")
    ? [
        {
          ruleId: "solve.async-latency-not-modelled",
          severity: "info" as const,
          subjects: edgeSubjects(edges.filter((edge) => edge.mode === "async")),
          message: "Async edges are outside the latency budget shown here.",
          explain:
            "The caller has replied before this work happens, so it does not add to the caller's p99. What it does add — queue depth, eventual-consistency lag, load on the consumer — is real and is not modelled yet.",
        },
      ]
    : []),
  ...(edges.some(declaresUnmodelledBackoff)
    ? [
        {
          ruleId: "solve.retry-backoff-not-modelled",
          severity: "info" as const,
          subjects: edgeSubjects(edges.filter(declaresUnmodelledBackoff)),
          message: "Retry backoff and jitter are declared but not modelled.",
          explain:
            "There is no base delay in the schema to integrate, so `backoff` and `jitter` are read by the language layer only and do not change the numbers above. Backoff would make a storm slower to arrive, not smaller once it does — pretending otherwise would flatter the design.",
        },
      ]
    : []),
  ...(flow.truncatedCycleNodeIds.length > 0
    ? [
        {
          ruleId: "solve.sync-cycle-latency-truncated",
          severity: "warn" as const,
          subjects: nodeSubjects(flow.truncatedCycleNodeIds),
          message: "A synchronous cycle truncates the latency walk here — the numbers are a floor.",
          explain:
            "The cycle guard returns a node's own latency on re-entry rather than walking its callees again, which under-reports latency, therefore timeout rate, therefore retries — in exactly the topology most likely to have a storm. What is shown is a lower bound, not a settled figure.",
        },
      ]
    : []),
];
