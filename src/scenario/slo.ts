import type { Slo } from "./scenario";
import type { SolveResult } from "@/simulation/output";

/**
 * Grading a scenario's SLOs against a solve.
 *
 * Not solver work: an SLO belongs to a `Scenario`, and a scenario is not an
 * input to `solve()` — invariant 4 pins the workload and nothing else.
 */

/** `not-modelled` is `costMonthly` until Phase 5 — never graded as a pass. */
export type SloReading =
  { slo: Slo; status: "pass" | "fail"; actual: number } | { slo: Slo; status: "not-modelled" };

/**
 * The solver reports `errorRate` and `availability` as fractions of one and an
 * SLO writes them as percent, so this is where the factor of a hundred lives.
 * Skipping it reads `0.02 <= 1` and passes a two percent failure rate.
 */
const reportedValue = (slo: Slo, system: SolveResult["system"]): number | undefined => {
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
      return system.costMonthly;
  }
};

export const gradeSlo = (slo: Slo, system: SolveResult["system"]): SloReading => {
  const actual = reportedValue(slo, system);
  if (actual === undefined) return { slo, status: "not-modelled" };

  const holds = slo.op === "<=" ? actual <= slo.value : actual >= slo.value;
  return { slo, status: holds ? "pass" : "fail", actual };
};

export const gradeSlos = (slos: readonly Slo[], system: SolveResult["system"]): SloReading[] =>
  slos.map((slo) => gradeSlo(slo, system));
