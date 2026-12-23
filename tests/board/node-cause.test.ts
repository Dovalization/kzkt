import { describe, expect, it } from "vitest";

import { findNodeCause } from "@/board/node-cause";
import { formatStatusWord } from "@/board/node-figures";

import type { Edge } from "kzkt/design/design";
import type { MainErrorSource } from "kzkt/simulation/figure-sources";
import type { NodeState } from "kzkt/simulation/output";

const HEALTHY: NodeState = {
  offeredRps: 100,
  throughputRps: 100,
  utilisation: 0.4,
  backlog: 0,
  latencyP50Ms: 5,
  latencyP99Ms: 20,
  errorRate: 0,
  status: "healthy",
  replicas: 2,
  costUnits: 2,
};
const EDGES: Edge[] = [
  { id: "to-store", from: { nodeId: "api" }, to: { nodeId: "store" }, mode: "sync", fanout: 1 },
];
const FROM_THE_STORE: MainErrorSource = { kind: "call", nodeId: "store" };

const causeOf = (
  state: Partial<NodeState>,
  mainErrorSource: MainErrorSource | undefined = FROM_THE_STORE,
) =>
  findNodeCause({
    state: { ...HEALTHY, ...state },
    edges: EDGES,
    shedAbove: 0.9,
    mainErrorSource,
  });

describe("the cause under a node's status", () => {
  it("is absent for a healthy node", () => {
    expect(causeOf({})).toBeUndefined();
  });

  it("starts at 1% errors, with the board's word", () => {
    expect(causeOf({ errorRate: 0.0099 })).toBeUndefined();
    expect(formatStatusWord({ ...HEALTHY, errorRate: 0.0099 })).toBe("healthy");

    expect(causeOf({ errorRate: 0.01 })).toEqual({ kind: "errors", source: FROM_THE_STORE });
    expect(formatStatusWord({ ...HEALTHY, errorRate: 0.01 })).toBe("failing");
  });

  it("is the node that a full pool waits on", () => {
    expect(causeOf({ status: "queueing", waitedOnEdgeId: "to-store" })).toEqual({
      kind: "waits-on",
      nodeId: "store",
    });
    expect(causeOf({ status: "queueing" })).toBeUndefined();
  });

  it("explains the status and not the errors, when a node has both", () => {
    const state = { status: "queueing", waitedOnEdgeId: "to-store", errorRate: 0.5 } as const;

    expect(causeOf(state, { kind: "several", callCount: 2, isOwnOneOfThem: false })).toEqual({
      kind: "waits-on",
      nodeId: "store",
    });
    expect(causeOf({ status: "saturated", utilisation: 1.4, errorRate: 0.5 })).toBeUndefined();
  });

  it("is one full shard, only where an even key would leave room", () => {
    const shedding = { status: "shedding", utilisation: 0.99 } as const;

    expect(causeOf({ ...shedding, skewPenalty: 1.8 })).toEqual({ kind: "hot-shard" });
    expect(causeOf({ ...shedding, skewPenalty: 1 })).toBeUndefined();
    expect(
      causeOf({ status: "saturated", utilisation: 3, skewPenalty: 1.8, errorRate: 0.6 }),
    ).toBeUndefined();
  });

  it("is absent where the figure is the whole reason: a rate limit, or no replicas", () => {
    expect(causeOf({ status: "limited", errorRate: 0.2 })).toBeUndefined();
    expect(causeOf({ status: "down", errorRate: 1 })).toBeUndefined();
  });
});
