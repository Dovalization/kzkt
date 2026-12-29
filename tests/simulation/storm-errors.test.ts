import { findStormErrors } from "kzkt/simulation/storm-errors";
import { describe, expect, it } from "vitest";

import type { RetryStormState, SolveResult } from "kzkt/simulation/output";

type Solved = Parameters<typeof findStormErrors>[0];

const solvedIn = (state: RetryStormState, errorRate: number, otherErrorRate: number): Solved => ({
  status: "converged",
  system: { errorRate, isPastBreak: true } as SolveResult["system"],
  retryStorm: { state, otherState: { errorRate: otherErrorRate } },
});

describe("the errors of a design in a retry storm", () => {
  it.each([
    { errorRate: 1, calm: 0.69, inStorm: "≈100%", beforeStorm: "≈70%" },
    { errorRate: 0.95, calm: 0.05, inStorm: "≈95%", beforeStorm: "≈5%" },
    { errorRate: 0.55, calm: 0.0099, inStorm: "≈55%", beforeStorm: "fewer than 1%" },
    { errorRate: 1, calm: 0, inStorm: "≈100%", beforeStorm: "fewer than 1%" },
  ])("are $inStorm in it and $beforeStorm before it", ({ errorRate, calm, ...errors }) => {
    expect(findStormErrors(solvedIn("retry-storm", errorRate, calm))).toEqual(errors);
  });

  it("leave out the share before it where the calm state did not settle", () => {
    const { status, system } = solvedIn("retry-storm", 1, 0);

    expect(findStormErrors({ status, system, retryStorm: { state: "retry-storm" } })).toEqual({
      inStorm: "≈100%",
    });
  });

  it("are absent where the figures are not those of a storm", () => {
    const settled = solvedIn("retry-storm", 1, 0.5);

    expect(findStormErrors(solvedIn("fails-in-a-burst", 0.01, 1))).toBeUndefined();
    expect(findStormErrors({ ...settled, retryStorm: { state: "calm" } })).toBeUndefined();
    expect(findStormErrors({ ...settled, status: "oscillating" })).toBeUndefined();
  });
});
