import { declaredValues } from "./by-class";

import type {
  Edge,
  EdgeState,
  Finding,
  FindingSubject,
  NodeState,
  RetryPolicy,
  Severity,
} from "../schema";
import type { Flow } from "./propagate";

/**
 * Facts about the solve itself, not about the design. Rules produce the latter,
 * and they are a separate mechanism — see `engine/rules/evaluate.ts`.
 *
 * Written as a table rather than seven conditional spreads. Each entry is the
 * prose a reader sees plus two questions asked of the same facts: does this
 * apply, and what does it name. Keeping those apart is not tidiness — the two
 * genuinely differ here, and conflating them would change behaviour. A solve
 * that never settles fires whether or not `divergenceAt` managed to name a
 * node, so "has subjects" cannot be the firing test; a retry storm fires only
 * because it found edges, so for that one it is.
 */

/** Everything a finding may look at. Read-only: nothing here changes a number. */
interface SolveFacts {
  edges: Edge[];
  edgeStates: Record<string, EdgeState>;
  nodes: Record<string, NodeState>;
  flow: Flow;
}

interface SolveFindingSpec {
  ruleId: string;
  severity: Severity;
  title: string;
  message: string;
  explain: string;
  /** Whether this applies at all. The firing test, and the only one. */
  when: (facts: SolveFacts) => boolean;
  /**
   * What it names. Legitimately empty for a finding about the iteration rather
   * than about a part of the design — `when` has already decided it fires.
   */
  subjects: (facts: SolveFacts) => FindingSubject[];
}

/**
 * Subjects carry their kind, because half the findings below name nodes and
 * half name edges, and a reader of the flat list has no way to tell.
 */
const nodeSubjects = (ids: readonly string[]): FindingSubject[] =>
  ids.map((id) => ({ kind: "node", id }));

const edgeSubjects = (edges: readonly Edge[]): FindingSubject[] =>
  edges.map((edge) => ({ kind: "edge", id: edge.id }));

/**
 * The worst node the iteration could name, or nothing.
 *
 * Empty is a real answer rather than a failure: a cycle in which nothing
 * declares a ceiling has no capacity ratio to rank by, and `divergenceAt`'s
 * fallback may still come up empty on a scene with no load at all.
 */
const divergentNode = ({ flow }: SolveFacts): FindingSubject[] =>
  nodeSubjects(flow.divergence ? [flow.divergence.nodeId] : []);

const MODELLED_BACKOFF: RetryPolicy["backoff"][] = ["none", undefined];

const declaresUnmodelledBackoff = (edge: Edge): boolean =>
  declaredValues<RetryPolicy>(edge.retry).some(
    (policy) => !MODELLED_BACKOFF.includes(policy.backoff) || policy.jitter === true,
  );

const asyncEdges = ({ edges }: SolveFacts): Edge[] => edges.filter((edge) => edge.mode === "async");

const unmodelledBackoffEdges = ({ edges }: SolveFacts): Edge[] =>
  edges.filter(declaresUnmodelledBackoff);

/**
 * Amplification past this, landing on a node that is already saturated,
 * reads as a storm rather than noise. `attemptMultiplier` is bounded by the
 * attempt budget, so any threshold strictly between 1 (no amplification at
 * all) and the smallest realistic attempt count is meaningful; 1.5 sits
 * comfortably past "a little retry traffic" while still catching real
 * multiplication well before it reaches a budget's ceiling.
 */
const RETRY_STORM_AMPLIFICATION_THRESHOLD = 1.5;

const retryStormyEdges = ({ edges, edgeStates, nodes }: SolveFacts): Edge[] =>
  edges.filter((edge) => {
    const state = edgeStates[edge.id];
    const target = nodes[edge.to.node];
    return (
      state !== undefined &&
      state.amplification > RETRY_STORM_AMPLIFICATION_THRESHOLD &&
      target?.status === "saturated"
    );
  });

const SOLVE_FINDINGS: readonly SolveFindingSpec[] = [
  {
    ruleId: "solve.did-not-converge",
    severity: "error",
    title: "Load never settles",
    message: "Load keeps growing each pass — nothing in this loop has a capacity ceiling.",
    explain:
      "A cycle feeds load back into itself and none of the nodes on it declare a throughput limit, so there is nothing to bound it. The numbers below are the last pass rather than a settled answer. A loop between nodes that DO have limits settles on its own, into mutual saturation.",
    when: ({ flow }) => flow.outcome === "growing",
    subjects: divergentNode,
  },
  {
    ruleId: "solve.oscillates",
    severity: "error",
    title: "Load oscillates",
    message: "Load is cycling between rounds rather than settling — a limit cycle, not a runaway.",
    explain:
      "Round-over-round load keeps flipping direction instead of converging, even after damping engaged to try to quash it. This is the one non-monotonicity the model has: per-class fan-out, share or `carries` combined with proportional shedding, where one class's growth can push another's served share down enough to reverse a downstream total. The numbers below are the last pass, not a settled answer.",
    when: ({ flow }) => flow.outcome === "oscillating",
    subjects: divergentNode,
  },
  {
    ruleId: "solve.still-settling",
    severity: "warn",
    title: "Still settling",
    message: "The solve hit its iteration cap while still closing in on a fixed point.",
    explain:
      "Round-over-round movement was small and shrinking, not growing or cycling — this is an unfinished sum at the cap, not a finding about the design. The numbers below are close to settled rather than exact.",
    when: ({ flow }) => flow.outcome === "unfinished",
    subjects: divergentNode,
  },
  {
    ruleId: "solve.retry-storm",
    severity: "error",
    title: "Retry storm",
    message: "Retries are multiplying load onto a node that is already saturated.",
    explain:
      "The solve settled, but not because the retries stopped costing anything — attempts are bounded, so the storm converges instead of running away, to a fixed point where the target absorbs several times the load a single try would. This is the retry storm this milestone exists to make visible.",
    // Only at a settled solution. A storm is a fact about a fixed point; an
    // iteration still in flight has no amplification worth reporting.
    when: (facts) => facts.flow.outcome === "settled" && retryStormyEdges(facts).length > 0,
    subjects: (facts) => edgeSubjects(retryStormyEdges(facts)),
  },
  {
    ruleId: "solve.async-latency-not-modelled",
    severity: "info",
    title: "Async work is outside the budget",
    message: "Async edges are outside the latency budget shown here.",
    explain:
      "The caller has replied before this work happens, so it does not add to the caller's p99. What it does add — queue depth, eventual-consistency lag, load on the consumer — is real and is not modelled yet.",
    when: (facts) => asyncEdges(facts).length > 0,
    subjects: (facts) => edgeSubjects(asyncEdges(facts)),
  },
  {
    ruleId: "solve.retry-backoff-not-modelled",
    severity: "info",
    title: "Backoff is not modelled",
    message: "Retry backoff and jitter are declared but not modelled.",
    explain:
      "There is no base delay in the schema to integrate, so `backoff` and `jitter` are read by the language layer only and do not change the numbers above. Backoff would make a storm slower to arrive, not smaller once it does — pretending otherwise would flatter the design.",
    when: (facts) => unmodelledBackoffEdges(facts).length > 0,
    subjects: (facts) => edgeSubjects(unmodelledBackoffEdges(facts)),
  },
  {
    ruleId: "solve.sync-cycle-latency-truncated",
    severity: "warn",
    title: "Latency here is a floor",
    message: "A synchronous cycle truncates the latency walk here — the numbers are a floor.",
    explain:
      "The cycle guard returns a node's own latency on re-entry rather than walking its callees again, which under-reports latency, therefore timeout rate, therefore retries — in exactly the topology most likely to have a storm. What is shown is a lower bound, not a settled figure.",
    when: ({ flow }) => flow.truncatedCycleNodeIds.length > 0,
    subjects: ({ flow }) => nodeSubjects(flow.truncatedCycleNodeIds),
  },
];

export const solveFindings = (
  edges: Edge[],
  edgeStates: Record<string, EdgeState>,
  nodes: Record<string, NodeState>,
  flow: Flow,
): Finding[] => {
  const facts: SolveFacts = { edges, edgeStates, nodes, flow };

  return SOLVE_FINDINGS.filter((spec) => spec.when(facts)).map(
    ({ ruleId, severity, title, message, explain, subjects }) => ({
      ruleId,
      severity,
      title,
      message,
      explain,
      subjects: subjects(facts),
    }),
  );
};
