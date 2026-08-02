import type { Finding, FindingSubject, Severity } from "../schema";
import type { Flow } from "./propagate";

/**
 * Facts about the ITERATION, and nothing else.
 *
 * There were seven findings here and they were three different kinds of claim
 * wearing one shape:
 *
 *   - facts about the solve — it did not settle, the walk was truncated. These.
 *   - a claim about the DESIGN — the retry storm. Indistinguishable from a rule,
 *     so it is one: `registry/rules/retry-storm.yaml`, where its threshold is
 *     reviewable data rather than a constant compiled into the solver.
 *   - disclosures about what the model does not cover — async latency, retry
 *     backoff. Those never go away and no edit clears them, which is the shape
 *     `docs/DESIGN.md` calls nagging. They are caveats on the edge they concern
 *     now, in the inspector: see `modelLimitsOf`.
 *
 * What is left is what only the solver can say. Every entry names a node when
 * `divergenceAt` found one and fires regardless — `when` is the firing test,
 * `subjects` is what gets named, and for these two the distinction is real.
 */

/** Everything an iteration fact may look at. Read-only: nothing here changes a number. */
interface SolveFacts {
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
   * What it names. Legitimately empty — a solve that never settles is worth
   * reporting whether or not `divergenceAt` could pick a node to blame, so
   * `when` has already decided it fires.
   */
  subjects: (facts: SolveFacts) => FindingSubject[];
}

const nodeSubjects = (ids: readonly string[]): FindingSubject[] =>
  ids.map((id) => ({ kind: "node", id }));

/**
 * The worst node the iteration could name, or nothing.
 *
 * Empty is a real answer rather than a failure: a cycle in which nothing
 * declares a ceiling has no capacity ratio to rank by, and `divergenceAt`'s
 * fallback still comes up empty on a scene carrying no load at all.
 */
const divergentNode = ({ flow }: SolveFacts): FindingSubject[] =>
  nodeSubjects(flow.divergence ? [flow.divergence.nodeId] : []);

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

export const solveFindings = (flow: Flow): Finding[] => {
  const facts: SolveFacts = { flow };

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
