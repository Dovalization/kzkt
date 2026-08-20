import type { Slo } from "./scenario";
import type { SolveResult } from "kzkt/simulation/output";

/**
 * Grading a scenario's SLOs against a solve.
 *
 * Not solver work: an SLO belongs to a `Scenario`, and a scenario is not an
 * input to `solve()` — invariant 4 pins the workload and nothing else.
 */

/**
 * `not-modelled` is `costMonthly` until a rate is supplied — `gradeSlo`'s
 * caller has not asked the one question (`costRate`) that would answer it.
 */
export type SloReading =
  { slo: Slo; status: "pass" | "fail"; actual: number } | { slo: Slo; status: "not-modelled" };

/**
 * The solver reports `errorRate` and `availability` as fractions of one and an
 * SLO writes them as percent, so this is where the factor of a hundred lives.
 * Skipping it reads `0.02 <= 1` and passes a two percent failure rate.
 *
 * `costRate` is the one place a currency enters this file, and it enters as an
 * argument rather than a field on `system` — `solve()` never computes a
 * dollar figure, so there is nothing on `SolveResult` for this to read.
 * `undefined` — no rate has been set — reports as `undefined` here the same
 * way an unmodelled metric would, which `gradeSlo` below turns into
 * `not-modelled` without needing to know why.
 */
const reportedValue = (
  slo: Slo,
  system: SolveResult["system"],
  costRate: number | undefined,
): number | undefined => {
  switch (slo.metric) {
    case "p95":
      return system.p95;
    case "p99":
      return system.p99;
    case "errorRate":
      return system.errorRate * 100;
    case "availability":
      return system.availability * 100;
    case "costMonthly":
      return costRate === undefined ? undefined : system.costUnits * costRate;
  }
};

export const gradeSlo = (
  slo: Slo,
  system: SolveResult["system"],
  costRate?: number,
): SloReading => {
  const actual = reportedValue(slo, system, costRate);
  if (actual === undefined) return { slo, status: "not-modelled" };

  const holds = slo.op === "<=" ? actual <= slo.value : actual >= slo.value;
  return { slo, status: holds ? "pass" : "fail", actual };
};

export const gradeSlos = (
  slos: readonly Slo[],
  system: SolveResult["system"],
  costRate?: number,
): SloReading[] => slos.map((slo) => gradeSlo(slo, system, costRate));
