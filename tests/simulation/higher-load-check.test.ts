import { describe, expect, it } from "vitest";

import { describeHigherLoadLoss } from "@/components/canvas/fix-message";
import { findHigherLoadLoss, listCheckTrafficFactors } from "@/simulation/higher-load-check";

import type { CheckedRung } from "@/simulation/higher-load-check";
import type { SolveResult } from "kzkt/simulation/output";

const settled = (servedRps: number, status: SolveResult["status"] = "converged") => ({
  system: { totalRps: servedRps, errorRate: 0 } as SolveResult["system"],
  status,
});

const rung = (trafficFactor: number, currentRps: number, candidateRps: number): CheckedRung => ({
  trafficFactor,
  current: settled(currentRps),
  candidate: settled(candidateRps),
});

/** A multiple where the design with the fix is in a retry storm. */
const stormRung = (
  trafficFactor: number,
  currentRps: number,
  candidateRps: number,
): CheckedRung => ({
  trafficFactor,
  current: settled(currentRps),
  candidate: { ...settled(candidateRps), retryStorm: { state: "retry-storm" } },
});

describe("the traffic multiples a fix preview also checks", () => {
  it("are 2×, 4×, 6× and 8×, above the slider only", () => {
    expect(listCheckTrafficFactors(1)).toEqual([2, 4, 6, 8]);
    expect(listCheckTrafficFactors(4)).toEqual([6, 8]);
    expect(listCheckTrafficFactors(8)).toEqual([]);
  });
});

describe("where a fix starts to serve less at higher traffic", () => {
  it("is the first multiple that loses 1% or more, with the worst loss from there up", () => {
    const loss = findHigherLoadLoss([
      rung(2, 1000, 1000),
      rung(4, 1000, 590),
      rung(6, 1000, 980),
      rung(8, 1000, 280),
    ]);

    expect(loss).toEqual({
      beforeStorm: { fromTrafficFactor: 4, lossShareAtFrom: 0.41, worstLossShare: 0.72 },
      inStorm: undefined,
    });
    expect(loss && describeHigherLoadLoss(loss)).toBe(
      "From 4× the traffic, it serves up to 72% fewer requests.",
    );
  });

  it("says one figure where the loss is worst at the multiple it starts", () => {
    const loss = findHigherLoadLoss([rung(6, 1000, 700), rung(8, 1000, 800)]);

    expect(loss && describeHigherLoadLoss(loss)).toBe(
      "From 6× the traffic, it serves 30% fewer requests.",
    );
  });

  it("says that the loss is the one of a retry storm", () => {
    const loss = findHigherLoadLoss([rung(2, 1000, 1000), stormRung(4, 1000, 0)]);

    expect(loss && describeHigherLoadLoss(loss)).toBe(
      "From 4× the traffic, a retry storm can start with this fix. In the storm, it serves ≈100% fewer requests.",
    );
  });

  it("keeps the loss before the storm apart from the loss in it", () => {
    const loss = findHigherLoadLoss([
      rung(2, 1000, 700),
      stormRung(4, 1000, 400),
      stormRung(6, 1000, 0),
    ]);

    expect(loss && describeHigherLoadLoss(loss)).toBe(
      "From 2× the traffic, it serves 30% fewer requests. From 4× the traffic, a retry storm can start with this fix. In the storm, it serves up to ≈100% fewer requests.",
    );
  });

  it("counts what the fix loses above the start of the storm to the storm", () => {
    const loss = findHigherLoadLoss([stormRung(4, 1000, 0), rung(8, 1000, 0)]);

    expect(loss && describeHigherLoadLoss(loss)).toBe(
      "From 4× the traffic, a retry storm can start with this fix. In the storm, it serves ≈100% fewer requests.",
    );
  });

  it("is nothing where no multiple loses 1%", () => {
    expect(findHigherLoadLoss([rung(2, 1000, 995), rung(4, 1000, 1010)])).toBeUndefined();
  });

  it("ignores a multiple where either solve did not settle", () => {
    const unsettled: CheckedRung = {
      trafficFactor: 4,
      current: settled(1000),
      candidate: settled(100, "oscillating"),
    };

    expect(findHigherLoadLoss([rung(2, 1000, 1000), unsettled])).toBeUndefined();
  });
});
