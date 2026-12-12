import { solve } from "kzkt/simulation/solver";

import { gradeDesign, type ObjectiveReading } from "./objective";
import { type Submission, toSolveInput } from "./submission";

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

export interface SubmissionVerdict {
  attempt: Submission;
  /** 1-based, and shown — "attempt 3" is what a user is counting. */
  submissionNumber: number;
  readings: ObjectiveReading[];
  metCount: number;
  /** Objectives the solver can answer. `costMonthly` is not one of them. */
  gradableCount: number;
}

export interface Verdict {
  latest: SubmissionVerdict;
  /** Absent on a first submission, which is the only time there is nothing to compare. */
  previous?: SubmissionVerdict;
}

const gradeAttempt = (
  attempt: Submission,
  ordinal: number,
  scenario: Scenario,
  components: ReadonlyMap<string, ComponentDefinition>,
  usdPerCostUnit: number | undefined,
): SubmissionVerdict => {
  const solution = solve(toSolveInput(attempt), { components });
  const readings = gradeDesign(
    scenario.objectives,
    attempt.design,
    attempt.workload,
    solution.system,
    usdPerCostUnit,
  );

  return {
    attempt,
    submissionNumber: ordinal,
    readings,
    metCount: readings.filter((reading) => reading.status === "pass").length,
    gradableCount: readings.filter((reading) => reading.status !== "not-modelled").length,
  };
};

/**
 * The verdict for the most recent attempt, or nothing if none has been made.
 *
 * `undefined` rather than an empty verdict, because "not submitted" and
 * "submitted and scored nothing" are different states and the Objectives panel shows
 * different things for them.
 *
 * `usdPerCostUnit` grades BOTH attempts at today's rate, not whatever was set when
 * each was submitted — a rate is not part of the attempt, the same reasoning
 * `Submission` never stores a solve output for. Comparing "attempt 1 at $8/unit"
 * against "attempt 2 at $6/unit" would be two questions wearing one delta.
 */
export function buildVerdict(
  submissions: readonly Submission[],
  scenario: Scenario,
  components: ReadonlyMap<string, ComponentDefinition>,
  usdPerCostUnit?: number,
): Verdict | undefined {
  const latest = submissions.at(-1);
  if (!latest) return undefined;

  const previous = submissions.at(-2);

  return {
    latest: gradeAttempt(latest, submissions.length, scenario, components, usdPerCostUnit),
    ...(previous
      ? {
          previous: gradeAttempt(
            previous,
            submissions.length - 1,
            scenario,
            components,
            usdPerCostUnit,
          ),
        }
      : {}),
  };
}
