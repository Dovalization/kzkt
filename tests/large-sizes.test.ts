import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { findLargeSizes } from "@/simulation/large-sizes";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/** A size far past today's names what to look at first: the writes of a store, or the traffic. */

const components = buildComponentRegistry();

const storeOf = (replicas: number): Design => ({
  title: "A store",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "db", componentId: "sql-store", replicas },
  ],
  edges: [
    {
      id: "client-db",
      from: { nodeId: "client" },
      to: { nodeId: "db" },
      mode: "sync",
      fanout: 1,
    },
  ],
});

const workloadOf = (kind: "read" | "write"): WorkloadInput => ({
  rps: 100,
  requestClasses: [
    { id: "orders", label: "Orders", entryNodeId: "client", kind, traffic: { share: 1 } },
  ],
});

const findOn = (from: number, to: number, kind: "read" | "write") => {
  const workload = workloadOf(kind);
  const design = storeOf(to);
  const solution = solve(
    { design, workload, registryVersion: "test", trafficFactor: 1 },
    { components },
  );
  return findLargeSizes(storeOf(from), design, solution, workload, components);
};

describe("findLargeSizes", () => {
  it("names the writes for a store that writes reach, and the traffic for one that they do not", () => {
    expect(findOn(2, 86, "write")).toEqual([{ nodeId: "db", times: 43, cause: "writes" }]);
    expect(findOn(2, 86, "read")).toEqual([{ nodeId: "db", times: 43, cause: "traffic" }]);
  });

  it("says nothing up to ten times, or where the size did not change", () => {
    expect(findOn(2, 20, "write")).toEqual([]);
    expect(findOn(50, 50, "write")).toEqual([]);
  });
});
