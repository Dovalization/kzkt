import type { Flow } from "./propagate";
import type { Severity } from "@/registry/rule";
import type { Finding, FindingSubject } from "@/simulation/output";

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
 *     now, in the inspector: see `modelLimitsFrom`.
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
  /**
   * A function of the facts, not a fixed string. These are claims about ONE
   * solve, and the specific number is most of what makes them useful — "load
   * keeps growing" is a category, "at 4.2× its own capacity" is a finding.
   * Entries with nothing to quote spell it `() =>`, which keeps one shape.
   */
  message: (facts: SolveFacts) => string;
  /** The paragraph that teaches. Static on purpose: it explains the CLASS. */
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
 * fallback still comes up empty on a design carrying no load at all.
 */
const divergentNode = ({ flow }: SolveFacts): FindingSubject[] =>
  nodeSubjects(flow.divergence ? [flow.divergence.nodeId] : []);

/**
 * Past this, a capacity ratio is quoted as a bound rather than a figure.
 *
 * A runaway loop reaches ratios like 4e18 by the iteration cap — the load is
 * doubling every round and the cap is 64. Printing those digits would claim a
 * precision the last pass does not have, in a finding whose own `explain` says
 * the numbers are not a settled answer. "Past 1000×" is the honest amount of
 * detail, and it is the same thing a reader would take from the digits anyway.
 */
const MAX_QUOTED_MULTIPLE = 1000;

/**
 * `toFixed` rather than `toLocaleString`: `solve()` must not read a locale.
 * Non-finite lands in the bounded branch too — an overflowed ratio is still
 * "enormous", and `NaN×` would read as a crash.
 */
const asMultipleOf = (ratio: number): string =>
  Number.isFinite(ratio) && ratio < MAX_QUOTED_MULTIPLE
    ? `at ${ratio.toFixed(1)}×`
    : `past ${String(MAX_QUOTED_MULTIPLE)}×`;

const asPercent = (fraction: number): string =>
  Number.isFinite(fraction) ? `${Math.round(fraction * 100).toString()}%` : "an unbounded amount";

/**
 * How bad it got, as a clause to append — or nothing, when the iteration could
 * not name a node.
 *
 * Leading space and trailing full stop live here so a caller writes
 * `` `…ceiling.${worstOf(facts)}` `` and gets a clean sentence either way.
 * The two arms quote different quantities because they ARE different: see
 * `Divergence`.
 *
 * "Moving" rather than "growing" for the second: it is the magnitude of the
 * round-over-round change, and under `oscillating` the load is not growing at
 * all — it is flipping direction, which is the case that arm most often
 * reports.
 */
const worstOf = ({ flow }: SolveFacts): string => {
  if (!flow.divergence) return "";

  return flow.divergence.kind === "over-capacity"
    ? ` The worst is ${asMultipleOf(flow.divergence.utilisation)} its own capacity.`
    : ` The busiest is still moving ${asPercent(flow.divergence.growthPerRound)} per round.`;
};

const SOLVE_FINDINGS: readonly SolveFindingSpec[] = [
  {
    ruleId: "solve.did-not-converge",
    severity: "error",
    title: "Load never settles",
    message: (facts) =>
      `Load keeps growing each pass — nothing in this loop has a capacity ceiling.${worstOf(facts)}`,
    explain:
      "A cycle feeds load back into itself and none of the nodes on it declare a throughput limit, so there is nothing to bound it. The numbers below are the last pass rather than a settled answer. A loop between nodes that DO have limits settles on its own, into mutual saturation.",
    when: ({ flow }) => flow.outcome === "growing",
    subjects: divergentNode,
  },
  {
    ruleId: "solve.oscillates",
    severity: "error",
    title: "Load oscillates",
    message: (facts) =>
      `Load is cycling between rounds rather than settling — a limit cycle, not a runaway.${worstOf(facts)}`,
    explain:
      "Round-over-round load keeps flipping direction instead of converging, even after damping engaged to try to quash it. This is the one non-monotonicity the model has: per-class fan-out, share or `carries` combined with proportional shedding, where one class's growth can push another's served share down enough to reverse a downstream total. The numbers below are the last pass, not a settled answer.",
    when: ({ flow }) => flow.outcome === "oscillating",
    subjects: divergentNode,
  },
  {
    ruleId: "solve.still-settling",
    severity: "warn",
    title: "Still settling",
    message: (facts) =>
      `The solve hit its iteration cap while still closing in on a fixed point.${worstOf(facts)}`,
    explain:
      "Round-over-round movement was small and shrinking, not growing or cycling — this is an unfinished sum at the cap, not a finding about the design. The numbers below are close to settled rather than exact.",
    when: ({ flow }) => flow.outcome === "unfinished",
    subjects: divergentNode,
  },
  {
    ruleId: "solve.sync-cycle-latency-truncated",
    severity: "warn",
    title: "Latency here is a floor",
    // Nothing to quote: the subjects ARE the answer, and a count would just
    // restate what the panel already shows beside the row.
    message: () => "A synchronous cycle truncates the latency walk here — the numbers are a floor.",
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
      message: message(facts),
      explain,
      subjects: subjects(facts),
    }),
  );
};
