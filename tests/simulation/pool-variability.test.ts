import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { type ClosedNetwork, getClosedNetworkRps } from "kzkt/simulation/solver/closed-network";
import { buildDesignIndex } from "kzkt/simulation/solver/design-index";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { tree } from "../bench/designs";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";

const REGISTRY = buildComponentRegistry();
const MEASURED: NodeInstance["provenance"] = {
  serviceTimeP50Ms: { source: "measured" },
  serviceTimeP99Ms: { source: "measured" },
};

interface PoolCase {
  p99OverP50: number;
  provenance?: NodeInstance["provenance"];
  call?: Partial<Edge>;
}

/** 12 threads with 10 ms of own work and one call of 5 ms. The rate alone allows 800 rps. */
const buildPool = ({ p99OverP50, provenance, call }: PoolCase): Design => {
  const withServiceTime = (medianMs: number) => ({
    serviceTimeP50Ms: medianMs,
    serviceTimeP99Ms: medianMs * p99OverP50,
    errorRate: 0,
  });
  return {
    title: "Pool",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      {
        id: "api",
        componentId: "app-server",
        replicas: 1,
        params: { concurrency: 12, replicaCapacityRps: 800, ...withServiceTime(10) },
        ...(provenance && { provenance }),
      },
      {
        id: "callee",
        componentId: "app-server",
        replicas: 4,
        params: { concurrency: 4096, replicaCapacityRps: 100_000, ...withServiceTime(5) },
        ...(provenance && { provenance }),
      },
    ],
    edges: [
      {
        id: "client-api",
        from: { nodeId: "client" },
        to: { nodeId: "api" },
        mode: "sync",
        fanout: 1,
      },
      {
        id: "api-callee",
        from: { nodeId: "api" },
        to: { nodeId: "callee" },
        mode: "sync",
        fanout: 1,
        ...call,
      },
    ],
  };
};

const getVariability = (design: Design): number | undefined =>
  buildDesignIndex(design, REGISTRY, new Set()).poolVariabilityRatios.get("api");

describe("the limit of a pool by the spread of its work", () => {
  const network = (meanScale: number): ClosedNetwork => ({
    threadCount: 12,
    serverCount: 8 * meanScale,
    serviceDemandMeanMs: 10 * meanScale,
    callWaitMeanMs: 5 * meanScale,
    ownWorkMeanMs: 10 * meanScale,
  });

  it("reaches the bound where the work is constant, which exponential work does not", () => {
    expect(getClosedNetworkRps(network(1))).toBeCloseTo(744, 0);
    expect(getClosedNetworkRps({ ...network(1), variabilityRatio: 0 })).toBeCloseTo(800, 0);
  });

  it("never reads below the limit of exponential work, and falls as the spread grows", () => {
    const limits = [0, 0.01, 0.05, 0.2, 0.5, 0.99].map((variabilityRatio) =>
      getClosedNetworkRps({ ...network(1), variabilityRatio }),
    );
    expect(limits).toEqual([...limits].sort((left, right) => right - left));
    expect(Math.min(...limits)).toBeGreaterThanOrEqual(getClosedNetworkRps(network(1)));
  });
});

describe("the spread that a pool reads", () => {
  it("is exponential unless the service times are measured", () => {
    expect(getVariability(buildPool({ p99OverP50: 1.2 }))).toBeUndefined();
    expect(getVariability(buildPool({ p99OverP50: 1.2, provenance: MEASURED }))).toBeLessThan(0.01);
  });

  it.each<[string, Partial<Edge>]>([
    ["is retried", { timeoutMs: 100, retry: { attempts: 3 } }],
    ["is made by a part of the requests", { trafficShare: 0.5 }],
    ["is made more than once", { fanout: 2 }],
  ])("takes a call as exponential where it %s", (_case, call) => {
    expect(getVariability(buildPool({ p99OverP50: 1, provenance: MEASURED, call }))).toBe(0.5);
  });

  const solvePool = (pool: PoolCase, rps: number) =>
    solve(
      {
        design: buildPool(pool),
        workload: { ...buildDefaultWorkload("client"), rps },
        registryVersion: "test",
      },
      { components: REGISTRY },
    ).nodes.api;

  it("moves what a measured pool serves toward the event simulation, and no other", () => {
    // The event simulation serves 748.9 rps: 900 s, 5 seeds. MODEL.md §8 item 35.
    expect(solvePool({ p99OverP50: 1.5 }, 1040)?.throughputRps).toBeCloseTo(737.6, 0);
    expect(solvePool({ p99OverP50: 1.5, provenance: MEASURED }, 1040)?.throughputRps).toBeCloseTo(
      751.8,
      0,
    );
  });

  it("shows a working that gives the limit, with the shorter wait in its pool wait", () => {
    const readWorking = (provenance: NodeInstance["provenance"]) => {
      const working = solvePool({ p99OverP50: 1.5, provenance }, 1040)?.ceilingDerivation;
      const read = (label: string): number =>
        working?.terms.find((term) => term.label === label)?.value ?? 0;
      const holdMs = read("ownWork") + read("callWait") + read("poolWait");
      return {
        limitRps: working?.result,
        workedRps: (read("threads") / holdMs) * 1000,
        poolWaitMs: read("poolWait"),
      };
    };
    const exponential = readWorking(undefined);
    const measured = readWorking(MEASURED);

    expect(measured.workedRps).toBeCloseTo(measured.limitRps ?? 0, 6);
    expect(measured.limitRps).toBeCloseTo(751.8, 0);
    expect(measured.poolWaitMs).toBeLessThan(exponential.poolWaitMs);
  });

  /**
   * Below the limit the event simulation gives a p99 of 89.4 ms at 740 rps, and 683.3 ms at 1,040.
   * A pool that is not measured reads more than 700 ms at 740 rps. MODEL.md §8 item 35.
   */
  it("reads a shorter wait below its limit, and empties a full queue at its limit", () => {
    const pool = { p99OverP50: 1.2, provenance: MEASURED };
    expect(solvePool(pool, 740)?.latencyP99Ms).toBeCloseTo(96, 0);
    expect(solvePool({ p99OverP50: 1.2 }, 740)?.latencyP99Ms).toBeGreaterThan(700);
    expect(solvePool(pool, 1040)?.latencyP99Ms).toBeCloseTo(674.5, 0);
  });

  /** With the wait for exponential work, n1 reads 94.3 ms at 20,000 rps and 92.9 ms at 11,300. */
  it("keeps the wait for exponential work past the shed threshold of a node", () => {
    const readP99 = (rps: number): number => {
      const bench = tree(13);
      const nodes = bench.nodes.map((node) => {
        const medianMs = REGISTRY.get(node.componentId)?.baseline?.serviceTimeMs?.p50;
        if (node.id === "client" || medianMs === undefined) return node;
        const params = { serviceTimeP50Ms: medianMs, serviceTimeP99Ms: medianMs * 1.2 };
        return { ...node, params, provenance: MEASURED };
      });
      const result = solve(
        {
          design: { ...bench, nodes },
          workload: { ...buildDefaultWorkload("client"), rps },
          registryVersion: "test",
        },
        { components: REGISTRY },
      );
      return result.nodes.n1?.latencyP99Ms ?? 0;
    };

    expect(readP99(20_000)).toBeCloseTo(94.3, 1);
    expect(readP99(11_300)).toBeCloseTo(70.3, 1);
  });

  it("answers for a full node in a loop of calls that wait on each other", () => {
    const measuredTimes = { serviceTimeP50Ms: 180_000, serviceTimeP99Ms: 900_000 };
    const loopEdge = (id: string, from: string, to: string, more: Partial<Edge> = {}): Edge => ({
      id,
      from: { nodeId: from },
      to: { nodeId: to },
      mode: "sync",
      fanout: 1,
      ...more,
    });
    const design: Design = {
      title: "Loop",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 2 },
        {
          id: "archive",
          componentId: "cold-storage",
          replicas: 1,
          params: measuredTimes,
          provenance: MEASURED,
        },
      ],
      edges: [
        loopEdge("client-api", "client", "api"),
        loopEdge("api-archive", "api", "archive", { timeoutMs: 1e9 }),
        loopEdge("archive-api", "archive", "api", { timeoutMs: 1e9, trafficShare: 0.2 }),
      ],
    };
    const solveLoop = (rps: number) =>
      solve(
        {
          design,
          workload: { ...buildDefaultWorkload("client"), rps },
          registryVersion: "test",
        },
        { components: REGISTRY, from: "storm" },
      );

    [0.01, 0.02, 0.1, 1, 10].forEach((rps) => {
      expect(() => solveLoop(rps)).not.toThrow();
    });
  });

  /** MODEL.md §8 item 44. The shortcut for a pool with room read another hold than the search. */
  it.each([
    ["not measured", undefined],
    ["measured", MEASURED],
  ])("never serves less at more traffic where constant work is %s", (_case, provenance) => {
    const served = Array.from(
      { length: 51 },
      (_, index) => solvePool({ p99OverP50: 1, provenance }, 700 + index * 18)?.throughputRps ?? 0,
    );
    const falls = served.filter((rps, index) => rps < (served[index - 1] ?? 0) - 1e-6);
    expect(falls).toEqual([]);
  });
});
