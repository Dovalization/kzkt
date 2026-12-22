import { describe, expect, it } from "vitest";

import { RETRYING_AMPLIFICATION_RATIO } from "@/board/edge-badges";
import { findCallFailure, getEdgeStatus } from "@/board/edge-cause";

import type { EdgeState } from "kzkt/simulation/output";

const edgeWith = (state: Partial<EdgeState>): EdgeState =>
  ({
    errorRate: 0,
    amplification: 1,
    errorBreakdown: { breakerRejectedRate: 0, targetFailedRate: 0, timedOutRate: 0 },
    ...state,
  }) as EdgeState;

const failingBy = (parts: Partial<EdgeState["errorBreakdown"]>): EdgeState =>
  edgeWith({
    errorBreakdown: { breakerRejectedRate: 0, targetFailedRate: 0, timedOutRate: 0, ...parts },
  });

describe("the status of an edge", () => {
  it("is failing from 1% errors", () => {
    expect(getEdgeStatus(edgeWith({ errorRate: 0.0099 }))).toBe("healthy");
    expect(getEdgeStatus(edgeWith({ errorRate: 0.01 }))).toBe("failing");
  });

  it("is retrying from the board's own limit", () => {
    const { amplification } = edgeWith({ amplification: RETRYING_AMPLIFICATION_RATIO });

    expect(getEdgeStatus(edgeWith({ amplification: amplification - 0.001 }))).toBe("healthy");
    expect(getEdgeStatus(edgeWith({ amplification }))).toBe("retrying");
  });

  it("is failing when calls are lost and retried", () => {
    expect(getEdgeStatus(edgeWith({ errorRate: 0.02, amplification: 1.4 }))).toBe("failing");
  });
});

describe("why the calls of an edge fail", () => {
  it("is the largest of the three parts", () => {
    expect(findCallFailure(failingBy({ targetFailedRate: 0.5, timedOutRate: 0.1 }))).toBe("target");
    expect(findCallFailure(failingBy({ targetFailedRate: 0.1, timedOutRate: 0.7 }))).toBe(
      "timeout",
    );
    expect(findCallFailure(failingBy({ breakerRejectedRate: 0.3, targetFailedRate: 0.2 }))).toBe(
      "breaker",
    );
  });
});
