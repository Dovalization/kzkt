import { solve } from "kzkt/simulation/solver";

import { type Attempt, toSolveInput } from "./attempt";
import { gradeDesign, type SloReading } from "./slo";

import type { Scenario } from "./scenario";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * What a submitted attempt scored, and what the one before it scored.
 *
 * Re-solved rather than recalled. An attempt stores a design and never a
 * result — `solve()` is pure, so the figures come back identical, and the
 * alternative would be the first place in this app where a saved number and a
 * computed one could disagree. It also means a verdict improves when the solver
 * does, which is the right direction: the user's design has not changed, but
 * what we can say about it has.
 *
 * Both attempts go through the same path. Grading the latest live and the
 * previous from storage would be two code paths for one question, and the
 * comparison is the entire reason attempts are kept.
 */

export interface AttemptVerdict {
  attempt: Attempt;
  /** 1-based, and shown — "attempt 3" is what a user is counting. */
  ordinal: number;
  readings: SloReading[];
  met: number;
  /** Objectives the solver can answer. `costMonthly` is not one of them. */
  gradable: number;
}

export interface Verdict {
  latest: AttemptVerdict;
  /** Absent on a first submission, which is the only time there is nothing to compare. */
  previous?: AttemptVerdict;
}

const gradeAttempt = (
  attempt: Attempt,
  ordinal: number,
  scenario: Scenario,
  components: ReadonlyMap<string, ComponentDefinition>,
  costRate: number | undefined,
): AttemptVerdict => {
  const solution = solve(toSolveInput(attempt), { components });
  const readings = gradeDesign(
    scenario.slos,
    attempt.design,
    attempt.workload,
    solution.system,
    costRate,
  );

  return {
    attempt,
    ordinal,
    readings,
    met: readings.filter((reading) => reading.status === "pass").length,
    gradable: readings.filter((reading) => reading.status !== "not-modelled").length,
  };
};

/**
 * The verdict for the most recent attempt, or nothing if none has been made.
 *
 * `undefined` rather than an empty verdict, because "not submitted" and
 * "submitted and scored nothing" are different states and the quest log shows
 * different things for them.
 *
 * `costRate` grades BOTH attempts at today's rate, not whatever was set when
 * each was submitted — a rate is not part of the attempt, the same reasoning
 * `Attempt` never stores a solve output for. Comparing "attempt 1 at $8/unit"
 * against "attempt 2 at $6/unit" would be two questions wearing one delta.
 */
export function toVerdict(
  attempts: readonly Attempt[],
  scenario: Scenario,
  components: ReadonlyMap<string, ComponentDefinition>,
  costRate?: number,
): Verdict | undefined {
  const latest = attempts.at(-1);
  if (!latest) return undefined;

  const previous = attempts.at(-2);

  return {
    latest: gradeAttempt(latest, attempts.length, scenario, components, costRate),
    ...(previous
      ? { previous: gradeAttempt(previous, attempts.length - 1, scenario, components, costRate) }
      : {}),
  };
}

/**
 * How a metric moved between two attempts, as the number a user would say.
 *
 * `undefined` when either side could not be graded — a metric the solver does
 * not report has no delta, and rendering one as `0` would read as "no change"
 * rather than "no answer".
 */
export const getSloDelta = (
  metric: SloReading["slo"]["metric"],
  verdict: Verdict,
): number | undefined => {
  // `SloReading` is a union and `actual` exists only on a graded arm, which is
  // the type doing its job: an ungraded metric has no number to subtract.
  const findActualValue = (readings: readonly SloReading[] | undefined): number | undefined => {
    const reading = readings?.find((each) => each.slo.metric === metric);
    return reading && reading.status !== "not-modelled" ? reading.actual : undefined;
  };

  const now = findActualValue(verdict.latest.readings);
  const before = findActualValue(verdict.previous?.readings);
  if (now === undefined || before === undefined) return undefined;

  return now - before;
};
