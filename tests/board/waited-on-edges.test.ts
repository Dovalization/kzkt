import { describe, expect, it } from "vitest";

import { collectWaitedOnEdgeIds } from "@/board/waited-on-edges";

import type { NodeState } from "kzkt/simulation/output";

const state = (waitedOnEdgeId?: string): NodeState => ({
  offeredRps: 100,
  throughputRps: 100,
  utilisation: 0.5,
  backlog: 0,
  latencyP99Ms: 20,
  latencyP50Ms: 5,
  errorRate: 0,
  replicas: 1,
  costUnits: 0,
  loadStatus: "healthy",
  status: "healthy",
  ...(waitedOnEdgeId === undefined ? {} : { waitedOnEdgeId }),
});

const nodeStates = { api: state("api-ledger"), ledger: state(), worker: state("worker-queue") };

describe("collectWaitedOnEdgeIds", () => {
  it("is the edge each addressed node waits on", () => {
    expect([...collectWaitedOnEdgeIds(["api", "worker"], nodeStates)].sort()).toEqual([
      "api-ledger",
      "worker-queue",
    ]);
  });

  it("skips a node that waits on nothing, and one the solve has not reached", () => {
    expect(collectWaitedOnEdgeIds(["ledger", "new-node"], nodeStates).size).toBe(0);
  });

  it("is nothing when no card is addressed", () => {
    expect(collectWaitedOnEdgeIds([], nodeStates).size).toBe(0);
  });
});
