import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { getShedShare } from "@/shared/lib/format";
import { findMovedLimits, findWorstLimit } from "@/simulation/moved-limits";

import type { Design } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";

/** More capacity in one place lets more load through, and the next node can be the one that is full. */

const components = buildComponentRegistry();
const NO_LOAD = { offeredRps: 0, throughputRps: 0 };

/** A client, a service and a store in a row, with the service at a stated size. */
const solveWithReplicas = (replicas: number, storeReplicas: number): SolveResult => {
  const design: Design = {
    title: "In a row",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas },
      { id: "db", componentId: "sql-store", replicas: storeReplicas },
    ],
    edges: [
      {
        id: "client-api",
        from: { nodeId: "client" },
        to: { nodeId: "api" },
        mode: "sync",
        fanout: 1,
      },
      { id: "api-db", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
    ],
  };
  const workload = { ...buildDefaultWorkload("client"), rps: 9000 };
  return solve({ design, workload, registryVersion: "test", trafficFactor: 1 }, { components });
};

/** The checkout starter at 8×: the API refuses more requests than the ledger it waits on. */
const solveCheckoutAt8x = (): SolveResult => {
  const scenario = buildScenarioRegistry().get("checkout.fan-out");
  if (!scenario) throw new Error("the registry should carry checkout.fan-out");
  const design = { ...buildScenarioStarterDesign(scenario), scenarioId: undefined };
  return solve(
    { design, workload: scenario.workload, registryVersion: "test", trafficFactor: 8 },
    { components },
  );
};

describe("findWorstLimit", () => {
  it("names the node that refuses requests and is most past its capacity", () => {
    expect(findWorstLimit(solveWithReplicas(1, 4))).toBe("api");
  });

  it("does not name a node that refuses more only because it waits on a full one", () => {
    const result = solveCheckoutAt8x();
    const refused = (nodeId: string) => getShedShare(result.nodes[nodeId] ?? NO_LOAD);

    expect(refused("orders")).toBeGreaterThan(refused("ledger"));
    expect(findWorstLimit(result)).toBe("ledger");
  });

  it("names nothing where no node refuses requests", () => {
    expect(findWorstLimit(solveWithReplicas(40, 40))).toBeUndefined();
  });
});

describe("findMovedLimits", () => {
  it("names the store that fills once the service in front of it has capacity", () => {
    const moved = findMovedLimits(
      solveWithReplicas(1, 1),
      solveWithReplicas(6, 1),
      new Set(["api"]),
    );

    expect(moved.map((limit) => limit.nodeId)).toEqual(["db"]);
    expect(moved[0]?.refusedShare).toBeGreaterThan(0.3);
  });

  it("names nothing where the added capacity is enough all the way", () => {
    expect(
      findMovedLimits(solveWithReplicas(1, 4), solveWithReplicas(6, 4), new Set(["api"])),
    ).toEqual([]);
  });

  it("names the changed node itself where it still refuses requests", () => {
    const stillFull = findMovedLimits(
      solveWithReplicas(1, 4),
      solveWithReplicas(2, 4),
      new Set(["api"]),
    );

    expect(stillFull.map((limit) => limit.nodeId)).toEqual(["api"]);
  });

  it("does not name a node that was full before and that the change did not touch", () => {
    const before = solveWithReplicas(6, 1);

    expect(findMovedLimits(before, before, new Set(["api"]))).toEqual([]);
  });
});
