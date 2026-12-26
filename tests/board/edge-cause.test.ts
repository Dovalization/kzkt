import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { RETRYING_AMPLIFICATION_RATIO } from "@/board/edge-badges";
import { findCallFailure, getEdgeStatus } from "@/board/edge-cause";

import type { FlowTrack } from "@/board/edge-badges";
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

  it("reads the errors of the whole edge, and leaves those of its writes to their row", () => {
    const writes: FlowTrack = { kind: "write", errorRate: 1, amplification: 1, attemptedRps: 5 };

    expect(getEdgeStatus(edgeWith({ errorRate: 0.005 }))).toBe("healthy");
    expect(getEdgeStatus(writes)).toBe("failing");
  });

  it("is failing when calls are lost and retried", () => {
    expect(getEdgeStatus(edgeWith({ errorRate: 0.02, amplification: 1.4 }))).toBe("failing");
  });

  it("is a retry storm before it is failing, because the storm says why", () => {
    expect(getEdgeStatus(edgeWith({ errorRate: 1, retryStorm: "storm" }))).toBe("retry-storm");
  });

  it("warns that a storm can start, below failing and above retrying", () => {
    const burst = { retryStorm: "burst" as const };

    expect(getEdgeStatus(edgeWith({ ...burst, errorRate: 0.02 }))).toBe("failing");
    expect(getEdgeStatus(edgeWith({ ...burst, amplification: 2 }))).toBe("storm-can-start");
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

describe("a store that refuses half of its writes", () => {
  const statusesAt = (trafficFactor: number) => {
    const scenario = buildScenarioRegistry().get("ingest.write-path");
    if (!scenario) throw new Error("the corpus should carry the ingest path");
    const design = buildScenarioStarterDesign(scenario);
    const { workload } = scenario;
    const { edges } = solve(
      { design, workload, trafficFactor, registryVersion: "test" },
      { components: buildComponentRegistry() },
    );
    return Object.fromEntries(
      design.edges.map((edge) => {
        const state = edges[edge.id];
        if (!state) throw new Error(`the solve should have ${edge.id}`);
        return [`${edge.from.nodeId}-${edge.to.nodeId}`, getEdgeStatus(state)];
      }),
    );
  };

  it("fails each call on the way to it, and no call beside it", () => {
    const statuses = statusesAt(4);
    const failing = Object.keys(statuses).filter((ends) => statuses[ends] === "failing");

    expect(failing).toHaveLength(3);
    expect(failing).toContain("ingest-events");
  });

  it("fails nothing at the traffic of the scenario", () => {
    expect(Object.values(statusesAt(1))).not.toContain("failing");
  });
});
