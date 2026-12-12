import { solve } from "kzkt/simulation/solver";
import {
  resolveCapacity,
  writeChargeMultiplier,
  writeServiceRatio,
} from "kzkt/simulation/solver/node";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/**
 * A write costing more than a read, which no component could say until now.
 *
 * The field is keyed on KIND rather than on a request class id, because a component
 * in the registry cannot know what this design calls its writes — so what it
 * reaches is read-versus-write and nothing finer. Two request classes of the same kind
 * still cannot differ, which is the larger half and a different feature.
 */
const store = (writeServiceTimeMs?: { p50: number; p99: number }): ComponentDefinition => ({
  schema: "kzkt/component@1",
  id: "test.store",
  title: "Store",
  archetype: "datastore",
  category: "storage",
  summary: "Under test",
  params: [],
  ports: { in: [{ key: "q", label: "Queries", required: true }] },
  baseline: {
    replicaCapacityRps: 1000,
    serviceTimeMs: { p50: 10, p99: 40 },
    concurrency: 256,
    queueCapacity: 512,
    shedAbove: 0.95,
    ...(writeServiceTimeMs ? { writeServiceTimeMs } : {}),
  },
});

const client: ComponentDefinition = {
  schema: "kzkt/component@1",
  id: "test.client",
  title: "Client",
  archetype: "client",
  category: "traffic-edge",
  summary: "Under test",
  params: [],
  ports: { out: [{ key: "o", label: "Out" }] },
  baseline: {},
};

const registry = (writeServiceTimeMs?: { p50: number; p99: number }) =>
  new Map([
    ["test.client", client],
    ["test.store", store(writeServiceTimeMs)],
  ]);

const design: Design = {
  title: "Reads and writes",
  nodes: [
    { id: "client", componentId: "test.client", replicas: 1 },
    { id: "store", componentId: "test.store", replicas: 1 },
  ],
  edges: [
    { id: "c-s", from: { nodeId: "client" }, to: { nodeId: "store" }, mode: "sync", fanout: 1 },
  ],
};

const workload = {
  rps: 100,
  requestClasses: [
    {
      id: "r",
      label: "Reads",
      entryNodeId: "client",
      kind: "read" as const,
      traffic: { share: 0.5 },
    },
    {
      id: "w",
      label: "Writes",
      entryNodeId: "client",
      kind: "write" as const,
      traffic: { share: 0.5 },
    },
  ],
};

const at = (writeServiceTimeMs?: { p50: number; p99: number }) =>
  solve(
    { design, workload, registryVersion: "test", trafficFactor: 1 },
    { components: registry(writeServiceTimeMs) },
  );

/**
 * The store's queue, driven full: 100 rps at 20x against 1,000 per replica is
 * past capacity for any fleet size here, so the wait it reports is the drain
 * plateau rather than the congestion factor.
 */
const fullQueueWaitMs = (
  replicas: number,
  writeServiceTimeMs?: { p50: number; p99: number },
): number => {
  const fleet = {
    ...design,
    nodes: design.nodes.map((node) => (node.id === "store" ? { ...node, replicas } : node)),
  };
  const state = solve(
    { design: fleet, workload, registryVersion: "test", trafficFactor: 20 },
    { components: registry(writeServiceTimeMs) },
  ).nodes.store;
  if (!state) throw new Error("the design should carry a `store`");
  if (state.status !== "saturated") throw new Error("the queue should be full");

  return state.latencyP99BreakdownMs?.queueingMs ?? 0;
};

/** The one node every assertion here is about, without an assertion operator. */
const storeNode = (writeServiceTimeMs?: { p50: number; p99: number }) => {
  const state = at(writeServiceTimeMs).nodes.store;
  if (!state) throw new Error("the design should carry a `store`");
  return state;
};

const storeInstance = (replicas = 1) => {
  const node = design.nodes.find((candidate) => candidate.id === "store");
  if (!node) throw new Error("the design should carry a `store`");
  return { ...node, replicas };
};

describe("a write that costs more than a read", () => {
  it("is one for a component that does not declare one", () => {
    const resolved = resolveCapacity(storeInstance(), store());

    expect(resolved.writeServiceTimeMs).toBeUndefined();
    expect(writeServiceRatio(resolved)).toBe(1);
  });

  it("changes nothing at all when undeclared", () => {
    // The property that makes the field additive: every figure in the corpus
    // is what it was, because every component is silent about writes.
    expect(at().system).toStrictEqual(at(undefined).system);
  });

  it("lengthens the latency the write path reports", () => {
    // `system.p99` is a max over request classes, so a slower write shows there while
    // the read request class is untouched — which the read-only case below fixes.
    expect(at({ p50: 30, p99: 120 }).system.p99).toBeGreaterThan(at().system.p99);
  });

  it("leaves a design with no write traffic exactly where it was", () => {
    const readsOnly = {
      rps: 100,
      requestClasses: [
        {
          id: "r",
          label: "Reads",
          entryNodeId: "client",
          kind: "read" as const,
          traffic: { share: 1 },
        },
      ],
    };
    const solveWith = (writeServiceTimeMs?: { p50: number; p99: number }) =>
      solve(
        { design, workload: readsOnly, registryVersion: "test", trafficFactor: 1 },
        { components: registry(writeServiceTimeMs) },
      );

    // The field is declared and says nothing, because nothing here is a write.
    expect(solveWith({ p50: 400, p99: 1600 }).system).toStrictEqual(solveWith().system);
  });

  it("charges the extra work to capacity, not only to the clock", () => {
    // The half a latency-only version would have missed, and the reason the
    // time-series lesson needs this: a slow request must also FILL the store
    // faster, or a few percent of expensive queries never saturate anything.
    expect(storeNode({ p50: 30, p99: 120 }).utilisation).toBeGreaterThan(storeNode().utilisation);
  });

  it("multiplies with replication rather than replacing it", () => {
    // Two independent axes: a write lands on every replica AND takes longer.
    const resolved = resolveCapacity(storeInstance(4), store({ p50: 30, p99: 120 }));
    const capacity = { shards: 1, hottestShardShare: 1, effectiveRps: 4000 };

    // 4 replicas / 1 shard = 4, times a 3x service ratio.
    expect(writeChargeMultiplier("datastore", 4, capacity as never, resolved)).toBeCloseTo(12, 6);
  });

  it("stretches a full queue's drain by how much longer its writes take", () => {
    // 512 slots at 1,000 a second is 512ms of reads. Half the queue is writes
    // at three times the service, so the average slot costs twice a read:
    // 1,024ms. A full store's request also waits for one of its 256 places,
    // 256ms less the mean of its own work: 11.94ms for a read, and 23.89ms
    // when half of the requests are writes.
    expect(fullQueueWaitMs(1)).toBeCloseTo(512 + 256 - 11.9429, 3);
    expect(fullQueueWaitMs(1, { p50: 30, p99: 120 })).toBeCloseTo(1024 + 256 - 23.8859, 3);
  });

  it("leaves the drain alone when the only charge is replication", () => {
    // Four copies of every write make the fleet four times as full — that is
    // `chargedLoad`'s job — and do nothing to how long one machine takes to
    // work through its own queue. Charging the copies here as well doubled
    // `checkout.fan-out`'s plateau on a store that declared no write time.
    expect(fullQueueWaitMs(4)).toBeCloseTo(fullQueueWaitMs(1), 6);
  });

  it("weights the queue by the copies that hold it, not by the offered mix", () => {
    // What replication DOES change is which requests one machine's queue is
    // made of: every write, and a quarter of the reads. Four fifths of the
    // slots are writes at three times the service — 1 + 2 × 0.8 = 2.6 reads
    // each — where the offered mix alone would have said half of them. The
    // wait for a place is the one above, on the offered mix.
    expect(fullQueueWaitMs(4, { p50: 30, p99: 120 })).toBeCloseTo(512 * 2.6 + 256 - 23.8859, 3);
  });

  it("reports the latency of the request classes that reach a node, not of every request class walked", () => {
    // `carries` keeps the writes off the only edge into the store, so the card
    // shows a read's service time. The walk still answers the write request class at
    // that node — a retry path may need it — and the maximum over every answer
    // put a 120ms tail on a store whose writes never arrive.
    const readsOnly = {
      ...design,
      edges: design.edges.map((edge) => ({ ...edge, carries: ["r"] })),
    };
    const state = solve(
      { design: readsOnly, workload, registryVersion: "test", trafficFactor: 1 },
      { components: registry({ p50: 30, p99: 120 }) },
    ).nodes.store;

    expect(state?.latencyP99Ms).toBeCloseTo(40, 6);
    expect(state?.latencyP99BreakdownMs?.serviceMs).toBe(40);
  });

  it("keeps the reported utilisation and the shed rate on the same number", () => {
    // They were computed in three places and two bypassed `chargedLoad`, so a
    // node could refuse traffic while its own derivation called it idle.
    const heavy = storeNode({ p50: 400, p99: 1600 });

    expect(heavy.utilisation).toBeGreaterThan(1);
    expect(heavy.errorRate).toBeGreaterThan(0);
  });
});
