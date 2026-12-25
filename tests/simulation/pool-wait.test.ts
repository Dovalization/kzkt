import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import {
  type ClosedNetwork,
  getClosedNetworkRps,
  getPoolWait,
} from "kzkt/simulation/solver/closed-network";
import { describe, expect, it } from "vitest";

import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const THREAD_COUNTS = [1, 15, 128, 1024];
const SERVER_COUNTS = [1, 20, 587];
const SERVICE_DEMANDS_MS = [8.5, 30];
const CALL_WAITS_MS = [0, 52, 2000];
/** No queue, a short queue, a queue long enough to overflow a sum of its places, and no limit. */
const QUEUE_CAPACITY_COUNTS = [0, 128, 100_000, Infinity];
const SHARES_BELOW_THE_LIMIT = [0.1, 0.5, 0.9, 0.99, 0.999999];
const SHARES_FROM_THE_LIMIT = [1, 1.000001, 1.5, 20, 1000];
/** Two sums of the same weights differ by this much in their last bits. */
const ROUNDING_MS = 1e-9;

interface Pool {
  network: ClosedNetwork;
  queueCapacityCount: number;
}

const POOLS: Pool[] = THREAD_COUNTS.flatMap((threadCount) =>
  SERVER_COUNTS.flatMap((serverCount) =>
    SERVICE_DEMANDS_MS.flatMap((serviceDemandMeanMs) =>
      CALL_WAITS_MS.flatMap((callWaitMeanMs) =>
        QUEUE_CAPACITY_COUNTS.map((queueCapacityCount) => ({
          network: {
            threadCount,
            serverCount,
            serviceDemandMeanMs,
            callWaitMeanMs,
            ownWorkMeanMs: serviceDemandMeanMs,
          },
          queueCapacityCount,
        })),
      ),
    ),
  ),
);

const poolWaitsAt = (pool: Pool, sharesOfLimit: readonly number[]) =>
  sharesOfLimit.map((share) =>
    getPoolWait(pool.network, {
      offeredRps: getClosedNetworkRps(pool.network) * share,
      queueCapacityCount: pool.queueCapacityCount,
    }),
  );

const waitsAt = (pool: Pool, sharesOfLimit: readonly number[]): number[] =>
  poolWaitsAt(pool, sharesOfLimit).map(({ poolWaitMeanMs }) => poolWaitMeanMs);

describe("getPoolWait", () => {
  it("is 0 at the limit of the pool and above it, with a queue and with none", () => {
    const waits = POOLS.flatMap((pool) => waitsAt(pool, SHARES_FROM_THE_LIMIT));

    expect(waits.filter((waitMs) => waitMs !== 0)).toEqual([]);
  });

  it("is a finite wait, and not a negative one, at each arrival rate below the limit", () => {
    const waits = POOLS.flatMap((pool) => waitsAt(pool, SHARES_BELOW_THE_LIMIT));

    expect(waits.filter((waitMs) => !Number.isFinite(waitMs) || waitMs < 0)).toEqual([]);
    expect(waits.some((waitMs) => waitMs > 0)).toBe(true);
  });

  it("does not fall while the arrivals rise to the limit", () => {
    const falls = POOLS.flatMap((pool) => {
      const waits = waitsAt(pool, SHARES_BELOW_THE_LIMIT);
      return waits.filter(
        (waitMs, index) => index > 0 && waitMs < (waits[index - 1] ?? 0) - ROUNDING_MS,
      );
    });

    expect(falls).toEqual([]);
  });

  it("gives a share of the requests that wait for a thread from 0 to 1", () => {
    const poolWaits = POOLS.flatMap((pool) => poolWaitsAt(pool, SHARES_BELOW_THE_LIMIT));

    expect(
      poolWaits.filter(({ poolWaitShare }) => !(poolWaitShare >= 0 && poolWaitShare <= 1)),
    ).toEqual([]);
    expect(poolWaits.some(({ poolWaitShare }) => poolWaitShare > 0)).toBe(true);
  });
});

/** Each figure that is below the figure before it by more than `tolerance` of that figure. */
const figuresThatFall = (figures: readonly number[], tolerance: number): number[] =>
  figures.filter(
    (figure, index) => index > 0 && figure < (figures[index - 1] ?? 0) * (1 - tolerance),
  );

const oneRequestClassOfReads = (rps: number): WorkloadInput => ({
  rps,
  requestClasses: [
    { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
  ],
});

const solvedNode = (
  design: Design,
  workload: WorkloadInput,
  nodeId: string,
  trafficFactor: number,
) => {
  const node = solve(
    { design, workload, registryVersion: "pool-wait", trafficFactor },
    { components: buildComponentRegistry() },
  ).nodes[nodeId];
  if (!node) throw new Error(`the solve has no ${nodeId}`);

  return node;
};

describe("a caller of a store that declares its servers", () => {
  /** The cache of timelines has 2 replicas of 50,000 rps, so its rate is 12.5× of the starter. */
  const LEVELS_ACROSS_THE_RATE_OF_THE_STORE = [12, 12.25, 12.5, 12.75, 13];

  it("does not serve less as traffic rises past the rate of the store", () => {
    const scenario = buildScenarioRegistry().get("timeline.fan-out");
    if (!scenario) throw new Error("the registry has no timeline.fan-out");
    const starter = buildScenarioStarterDesign(scenario);
    const design = {
      ...starter,
      nodes: starter.nodes.map((node) =>
        node.id === "api" ? { ...node, replicas: node.replicas * 8 } : node,
      ),
    };

    const servedRates = LEVELS_ACROSS_THE_RATE_OF_THE_STORE.map(
      (trafficFactor) => solvedNode(design, scenario.workload, "api", trafficFactor).throughputRps,
    );

    expect(servedRates.every((throughputRps) => throughputRps > 0)).toBe(true);
    expect(figuresThatFall(servedRates, 0.01)).toEqual([]);
  });
});

describe("a store whose rate comes from its threads", () => {
  /**
   * 64 threads and a median of 2 s give 32 rps. The mean is 3.94 s, so 16.2 rps
   * fill the threads.
   */
  const design: Design = {
    title: "An archive with a wide measured pair",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 2 },
      {
        id: "archive",
        componentId: "cold-storage",
        replicas: 1,
        params: { serviceTimeP50Ms: 2000, serviceTimeP99Ms: 30_000 },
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
        id: "api-archive",
        from: { nodeId: "api" },
        to: { nodeId: "archive" },
        mode: "sync",
        fanout: 1,
      },
    ],
  };
  const workload = oneRequestClassOfReads(10);
  const LEVELS_ACROSS_THE_THREADS = [1, 1.25, 1.5, 1.75, 2, 2.25];

  it("does not get a shorter latency as traffic rises past its threads", () => {
    const medians = LEVELS_ACROSS_THE_THREADS.map(
      (trafficFactor) => solvedNode(design, workload, "archive", trafficFactor).latencyP50Ms,
    );

    expect(figuresThatFall(medians, 0.001)).toEqual([]);
  });

  it("is queueing when the work that it holds reaches its threads", () => {
    expect(solvedNode(design, workload, "archive", 1.5).status).toBe("healthy");
    expect(solvedNode(design, workload, "archive", 1.75).status).toBe("queueing");
  });
});

describe("a node in a cycle of waits", () => {
  /**
   * A request holds a thread of `front` for 0.506 s at the mean, so 253 rps
   * fill its 128 threads.
   */
  const design: Design = {
    title: "A cycle of waits with a timeout",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "front", componentId: "app-server", replicas: 1 },
      { id: "back", componentId: "app-server", replicas: 1 },
      { id: "db", componentId: "sql-store", replicas: 4, params: { serviceTimeP50Ms: 300 } },
    ],
    edges: [
      {
        id: "client-front",
        from: { nodeId: "client" },
        to: { nodeId: "front" },
        mode: "sync",
        fanout: 1,
      },
      {
        id: "front-back",
        from: { nodeId: "front" },
        to: { nodeId: "back" },
        mode: "sync",
        fanout: 1,
      },
      {
        id: "back-front",
        from: { nodeId: "back" },
        to: { nodeId: "front" },
        mode: "sync",
        fanout: 0.3,
        timeoutMs: 400,
      },
      { id: "back-db", from: { nodeId: "back" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
    ],
  };
  const workload = oneRequestClassOfReads(100);
  const LEVELS_ACROSS_THE_THREADS = [1.25, 1.5, 1.75, 2, 2.25, 2.5];

  it("does not get a shorter latency as traffic rises past its threads", () => {
    const medians = LEVELS_ACROSS_THE_THREADS.map(
      (trafficFactor) => solvedNode(design, workload, "front", trafficFactor).latencyP50Ms,
    );

    expect(figuresThatFall(medians, 0.001)).toEqual([]);
  });

  it("is queueing when the work that it holds reaches its threads", () => {
    expect(solvedNode(design, workload, "front", 1.5).loadStatus).toBe("healthy");
    expect(solvedNode(design, workload, "front", 2).loadStatus).toBe("queueing");
  });
});

describe("a node with threads to spare, whose rate gives it a part of a server", () => {
  /** The work of the gateway has a mean of 6.9 ms, so these rates give it 0.7, 1.4, 2.4 and 3.4 servers. */
  const RATES_RPS = [100, 200, 350, 500];

  it.each(RATES_RPS)("is healthy at nine tenths of its rate of %d rps", (rateRps) => {
    const design: Design = {
      title: "A gateway with a low rate",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        {
          id: "gateway",
          componentId: "api-gateway",
          replicas: 1,
          params: { replicaCapacityRps: rateRps },
        },
        { id: "api", componentId: "app-server", replicas: 1 },
      ],
      edges: [
        {
          id: "client-gateway",
          from: { nodeId: "client" },
          to: { nodeId: "gateway" },
          mode: "sync",
          fanout: 1,
        },
        {
          id: "gateway-api",
          from: { nodeId: "gateway" },
          to: { nodeId: "api" },
          mode: "sync",
          fanout: 1,
        },
      ],
    };
    const arrivalRps = rateRps * 0.9;

    const gateway = solvedNode(design, oneRequestClassOfReads(arrivalRps), "gateway", 1);

    expect(gateway.status).toBe("healthy");
    expect(gateway.throughputRps).toBeGreaterThan(arrivalRps * 0.99);
  });
});

describe("a full node with a shallow buffer", () => {
  const NO_QUEUE_COMPONENT_ID = "pool-wait.no-queue";
  const STORE_RATE_RPS = 400 / 3;
  const STORE_P50_MS = 25.7;
  /** The 32 threads above the 4 servers of the store drain in 240 ms at its rate. */
  const WAIT_FOR_A_SERVER_MS = 240;
  const design: Design = {
    title: "A store with 4 servers, 36 threads and no queue",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 1 },
      {
        id: "store",
        componentId: NO_QUEUE_COMPONENT_ID,
        replicas: 1,
        params: {
          replicaCapacityRps: STORE_RATE_RPS,
          serviceTimeP50Ms: STORE_P50_MS,
          serviceTimeP99Ms: 93.5,
          concurrency: 36,
        },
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
        id: "api-store",
        from: { nodeId: "api" },
        to: { nodeId: "store" },
        mode: "sync",
        fanout: 1,
      },
    ],
  };

  const solvedAt = (shareOfTheStoreRate: number) => {
    const registry = buildComponentRegistry();
    const appServer = registry.get("app-server");
    if (!appServer) throw new Error("the registry has no app-server");
    const noQueue = {
      ...appServer,
      id: NO_QUEUE_COMPONENT_ID,
      baseline: { ...appServer.baseline, queueCapacity: 0, shedAbove: 1 },
    };

    return solve(
      {
        design,
        workload: oneRequestClassOfReads(STORE_RATE_RPS * shareOfTheStoreRate),
        registryVersion: "pool-wait",
      },
      { components: new Map([...registry, [NO_QUEUE_COMPONENT_ID, noQueue]]) },
    ).nodes;
  };

  it("counts each thread where a request waits for a server one time", () => {
    expect(solvedAt(1.5).store?.latencyP50Ms).toBeCloseTo(STORE_P50_MS + WAIT_FOR_A_SERVER_MS, 0);
  });

  it("does not fill the threads of its caller at twice its rate", () => {
    expect(solvedAt(2).api?.loadStatus).toBe("healthy");
  });
});
