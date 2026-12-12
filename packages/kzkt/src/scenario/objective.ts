import type { Objective } from "./scenario";
import type { Design } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Grading a scenario's SLOs against a solve.
 *
 * Not solver work: an SLO belongs to a `Scenario`, and a scenario is not an
 * input to `solve()` — invariant 4 pins the workload and nothing else.
 */

/**
 * `not-modelled` is `costUsdPerMonth` until a rate is supplied — `gradeObjective`'s
 * caller has not asked the one question (`usdPerCostUnit`) that would answer it.
 */
export type ObjectiveReading =
  | { objective: Objective; status: "pass" | "fail"; value: number }
  | { objective: Objective; status: "not-modelled" };

/**
 * The solver reports `errorRate` and `availability` as fractions of one and an
 * SLO writes them as percent, so this is where the factor of a hundred lives.
 * Skipping it reads `0.02 <= 1` and passes a two percent failure rate.
 *
 * `usdPerCostUnit` is the one place a currency enters this file, and it enters as an
 * argument rather than a field on `system` — `solve()` never computes a
 * dollar figure, so there is nothing on `SolveResult` for this to read.
 * `undefined` — no rate has been set — reports as `undefined` here the same
 * way an unmodelled metric would, which `gradeObjective` below turns into
 * `not-modelled` without needing to know why.
 */
const getMetricValue = (
  objective: Objective,
  system: SolveResult["system"],
  usdPerCostUnit: number | undefined,
): number | undefined => {
  switch (objective.metric) {
    case "latencyP95Ms":
      return system.p95;
    case "latencyP99Ms":
      return system.p99;
    case "errorRate":
      return system.errorRate * 100;
    case "availability":
      return system.availability * 100;
    case "costUsdPerMonth":
      return usdPerCostUnit === undefined ? undefined : system.costUnits * usdPerCostUnit;
  }
};

export const gradeObjective = (
  objective: Objective,
  system: SolveResult["system"],
  usdPerCostUnit?: number,
): ObjectiveReading => {
  const value = getMetricValue(objective, system, usdPerCostUnit);
  if (value === undefined) return { objective, status: "not-modelled" };

  const holds =
    objective.comparison === "<=" ? value <= objective.threshold : value >= objective.threshold;
  return { objective, status: holds ? "pass" : "fail", value };
};

export const gradeObjectives = (
  objectives: readonly Objective[],
  system: SolveResult["system"],
  usdPerCostUnit?: number,
): ObjectiveReading[] =>
  objectives.map((objective) => gradeObjective(objective, system, usdPerCostUnit));

/**
 * Whether this design does anything at all with the traffic it is given.
 *
 * **A design that carries none of its workload grades as perfect**, and that is
 * the failure this exists to stop. A lone entry node reports 500 rps served at
 * 0ms with 100% availability and no cost, because every metric an SLO can name
 * is a question about how the SERVED traffic fared, and traffic that reaches
 * nothing fares beautifully. `collab.live-room` opens in exactly that state —
 * build-from-nothing, by design — so before this it scored 2/2 at a thousand
 * times its load and could be submitted, unaltered, as a pass.
 *
 * The test is topological rather than numeric on purpose: it asks whether an
 * entry has an edge out, which no solver output can be tuned into accidentally
 * satisfying. Keyed on ANY segment leaving, not every one — a design partway
 * through being wired is being worked on, and the moment one path exists there
 * is something real to measure.
 *
 * Not a gate. Nothing is blocked, nothing is refused, and the traffic slider
 * stays free — Phase 4.5 settles that and this does not reopen
 * it. What changes is only that the grade stops claiming to have measured
 * something it never saw.
 */
export const carriesItsTraffic = (design: Design, workload: WorkloadInput): boolean =>
  workload.requestClasses.some((segment) =>
    design.edges.some(
      (edge) =>
        edge.from.nodeId === segment.entryNodeId &&
        (edge.carries === undefined || edge.carries.includes(segment.id)),
    ),
  );

/**
 * The reading every surface should show, design included.
 *
 * One function rather than a predicate each caller pairs with `gradeObjectives`,
 * because there are two of them — the live Objectives panel and a submitted verdict —
 * and a caller that forgot the pairing would report a pass the other called
 * unmeasurable. `gradeObjectives` stays exported for what it is: the pure grading of
 * a solve, with no opinion about the design behind it.
 */
export const gradeDesign = (
  objectives: readonly Objective[],
  design: Design,
  workload: WorkloadInput,
  system: SolveResult["system"],
  usdPerCostUnit?: number,
): ObjectiveReading[] =>
  carriesItsTraffic(design, workload)
    ? gradeObjectives(objectives, system, usdPerCostUnit)
    : objectives.map((objective) => ({ objective, status: "not-modelled" as const }));
