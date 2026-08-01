import { describe, expect, it } from "vitest";

import { QUEUEING_UTILISATION, solve } from "@/engine/solver";
import { solveKey } from "@/engine/solver/solve-key";
import { createDefaultWorkload } from "@/engine/workload";
import { loadComponentRegistry } from "@/lib/registry";

import type { ComponentDef, Edge, Scene, SolveInput } from "@/engine/schema";

const REGISTRY = loadComponentRegistry();
const components = { components: REGISTRY };

const edge = (id: string, from: string, to: string, fanout = 1): Edge => ({
  id,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout,
});

/**
 * The chain Milestone 1 exists to make behave: a client, an app server, and a
 * datastore the app server hits three times per request.
 *
 * The fan-out is the point. One request in is three queries out, which is what
 * makes the datastore the thing that gives way first — the ordinary case in a
 * real system, and the one a solver that only counted requests would miss.
 */
const chain = (replicas = { api: 6, db: 1 }): Scene => ({
  schema: "sdc/scene@1",
  id: "scene-1",
  title: "Chain",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: replicas.api },
    { id: "db", component: "storage.nosql", replicas: replicas.db },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", 3)],
});

const at = (trafficFactor: number, scene: Scene = chain()): SolveInput => ({
  scene,
  workload: createDefaultWorkload("client"),
  registryVersion: "test",
  trafficFactor,
});

describe("the milestone chain", () => {
  it("is green at 1×", () => {
    const result = solve(at(1), components);

    expect(result.converged).toBe(true);
    expect(result.nodes.api?.status).toBe("healthy");
    expect(result.nodes.db?.status).toBe("healthy");
    expect(result.nodes.client?.status).toBe("healthy");
  });

  it("puts the datastore in the red at 8×, with the app server queueing behind it", () => {
    // The acceptance criterion for step 5, and the whole reason the milestone
    // exists: turn the traffic up and watch the database give way first.
    const result = solve(at(8), components);

    expect(result.nodes.db?.status).toBe("saturated");
    expect(result.nodes.db?.utilisation).toBeGreaterThan(1);
    expect(result.nodes.api?.status).toBe("queueing");
  });

  it("carries the fan-out through, so the datastore sees three times the requests", () => {
    const result = solve(at(1), components);

    expect(result.nodes.api?.offeredRps).toBeCloseTo(2000, 6);
    expect(result.nodes.db?.offeredRps).toBeCloseTo(6000, 6);
  });

  it("scales share-based traffic with the slider", () => {
    expect(solve(at(4), components).nodes.api?.offeredRps).toBeCloseTo(8000, 6);
  });

  it("leaves an absolute rate alone when the slider moves", () => {
    // A batch job does not speed up because user traffic did.
    const batch: SolveInput = {
      ...at(8),
      workload: {
        rps: 2000,
        classes: [{ id: "batch", label: "Nightly batch", source: "api", rate: { rps: 500 } }],
      },
    };

    expect(solve(batch, components).nodes.api?.offeredRps).toBeCloseTo(500, 6);
  });
});

describe("saturation", () => {
  it("serves only what it can, and sheds the rest", () => {
    const result = solve(at(8), components);
    const db = result.nodes.db;
    if (!db) throw new Error("db should be in the result");

    expect(db.offeredRps).toBeGreaterThan(db.servedRps);
    expect(db.servedRps).toBeCloseTo(12000, 6);
    expect(db.errorRate).toBeGreaterThan(0);
  });

  it("inflates latency toward saturation rather than linearly", () => {
    // The property that makes a chart worth looking at: flat while there is
    // headroom, vertical as it runs out. A linear model would draw a database
    // at 99% as one percent worse than one at 98%.
    // All three below saturation, or the clamp flattens the curve and the test
    // measures nothing. The store saturates at 2×.
    const gentle = solve(at(0.5), components).nodes.db?.latencyMs ?? 0;
    const middling = solve(at(1), components).nodes.db?.latencyMs ?? 0;
    const hard = solve(at(1.5), components).nodes.db?.latencyMs ?? 0;

    expect(middling - gentle).toBeLessThan(hard - middling);
  });

  it("reports a node scaled to zero as down rather than merely busy", () => {
    const result = solve(at(1, chain({ api: 0, db: 1 })), components);

    expect(result.nodes.api?.status).toBe("down");
  });
});

describe("latency", () => {
  it("adds a synchronous callee's latency to its caller", () => {
    const result = solve(at(1), components);
    const api = result.nodes.api?.latencyMs ?? 0;
    const db = result.nodes.db?.latencyMs ?? 0;

    expect(api).toBeGreaterThan(db);
  });

  it("leaves an async callee out of the caller's budget, and says so", () => {
    // Compared against the same graph wired synchronously, because the caller
    // has its own service time either way — the question is whether the
    // callee's is added to it.
    const asyncScene: Scene = {
      ...chain(),
      edges: [
        edge("client-api", "client", "api"),
        { ...edge("api-db", "api", "db", 3), mode: "async" },
      ],
    };

    const synchronous = solve(at(1), components).nodes.api?.latencyMs ?? 0;
    const result = solve(at(1, asyncScene), components);
    const asynchronous = result.nodes.api?.latencyMs ?? 0;

    expect(asynchronous).toBeLessThan(synchronous);
    expect(synchronous - asynchronous).toBeCloseTo(result.nodes.db?.latencyMs ?? 0, 6);
    expect(result.findings.map((finding) => finding.ruleId)).toContain(
      "solve.async-latency-not-modelled",
    );
  });
});

describe("backpressure", () => {
  /**
   * Twenty replicas is far more throughput than the traffic needs, so this app
   * server is comfortable by every measure except the one that matters: every
   * worker is blocked on a synchronous call to something that is not.
   */
  const roomy = { api: 20, db: 1 };

  it("queues a node with throughput to spare when its callee is saturated", () => {
    const result = solve(at(8, chain(roomy)), components);
    const api = result.nodes.api;
    if (!api) throw new Error("api should be in the result");

    expect(result.nodes.db?.status).toBe("saturated");
    // Comfortable on its own account — well under the utilisation threshold.
    expect(api.utilisation).toBeLessThan(QUEUEING_UTILISATION);
    // And queueing anyway, because of what it is waiting for.
    expect(api.status).toBe("queueing");
    expect(api.queueDepth).toBeGreaterThan(0);
  });

  it("leaves the same node healthy once the callee has room", () => {
    // The control. Same app server, same traffic, same utilisation — only the
    // datastore changes, and that alone is what flips the caller. Without this
    // the test above would also pass if `queueing` came from somewhere else.
    const relieved = solve(at(8, chain({ api: 20, db: 10 })), components);
    const strained = solve(at(8, chain(roomy)), components);

    expect(relieved.nodes.api?.utilisation).toBeCloseTo(strained.nodes.api?.utilisation ?? 0, 6);
    expect(relieved.nodes.db?.status).not.toBe("saturated");
    expect(relieved.nodes.api?.status).toBe("healthy");
  });

  it("measures occupancy against replicas, not against one of them", () => {
    // `concurrency` is per replica — `CapacitySpec` says so — and using it raw
    // made a six-replica service look six times more crowded than it was.
    const few = solve(at(1, chain({ api: 1, db: 1 })), components);
    const many = solve(at(1, chain({ api: 12, db: 1 })), components);

    expect(few.nodes.api?.queueDepth ?? 0).toBeGreaterThan(many.nodes.api?.queueDepth ?? 0);
  });
});

describe("derivations", () => {
  it("shows its working for every node", () => {
    const result = solve(at(8), components);
    const trace = result.nodes.db?.trace;
    if (!trace) throw new Error("every node should carry a derivation");

    expect(trace.equation).toContain("utilisation");
    expect(trace.terms.map((term) => term.label)).toContain("rpsPerReplica");
    expect(trace.result).toBeCloseTo(result.nodes.db?.utilisation ?? 0, 6);
  });

  it("names the edges that brought the load, largest first", () => {
    const result = solve(at(8), components);
    const contributors = result.nodes.db?.trace?.contributors ?? [];

    expect(contributors[0]?.edgeId).toBe("api-db");
    expect(contributors[0]?.sharePct).toBeCloseTo(100, 6);
  });
});

describe("a cache in front of the store", () => {
  const cache: ComponentDef = {
    schema: "sdc/component@1",
    id: "cache.test",
    name: "Cache",
    archetype: "cache",
    category: "Storage",
    summary: "A cache, for testing that only misses reach the origin.",
    ports: { in: [{ key: "reads", label: "Reads" }], out: [{ key: "misses", label: "Misses" }] },
    params: [],
    capacity: {
      rpsPerReplica: 100000,
      hitRate: 0.9,
      confidence: {
        rpsPerReplica: { tier: "estimate" },
        hitRate: { tier: "estimate" },
      },
    },
  };

  it("passes only the misses through", () => {
    const withCache: Scene = {
      ...chain(),
      nodes: [...chain().nodes, { id: "cache", component: "cache.test", replicas: 1 }],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-cache", "api", "cache", 3),
        edge("cache-db", "cache", "db"),
      ],
    };

    const result = solve(
      { ...at(1), scene: withCache },
      { components: new Map([...REGISTRY, [cache.id, cache]]) },
    );

    expect(result.nodes.cache?.offeredRps).toBeCloseTo(6000, 6);
    // 90% hit rate, so the store sees a tenth of what the cache did.
    expect(result.nodes.db?.offeredRps).toBeCloseTo(600, 6);
  });
});

describe("a cycle", () => {
  it("settles into mutual saturation when both ends have a ceiling", () => {
    // Not what I expected writing this, and the model is right: each node can
    // only serve what it can serve, so the loop is bounded by capacity and
    // reaches a fixed point. A bad one — both ends pinned — but a real answer
    // rather than a runaway. Genuine non-convergence needs retry amplification,
    // which multiplies *attempts* past any capacity ceiling, and that is
    // Phase 2.
    const loop: Scene = {
      ...chain(),
      edges: [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", 2),
        edge("db-api", "db", "api", 2),
      ],
    };

    const result = solve(at(1, loop), components);

    expect(result.converged).toBe(true);
    expect(result.nodes.api?.status).toBe("saturated");
    expect(result.nodes.db?.status).toBe("saturated");
  });

  it("gives up rather than hanging when nothing in the loop has a ceiling", () => {
    // The guard earning its place. A client declares no `rpsPerReplica`, so it
    // forwards whatever it is given and the loop grows without bound.
    const uncapped: Scene = {
      ...chain(),
      nodes: [
        { id: "client", component: "traffic.client", replicas: 1 },
        { id: "echo", component: "traffic.client", replicas: 1 },
      ],
      edges: [edge("client-echo", "client", "echo", 2), edge("echo-client", "echo", "client", 2)],
    };

    const result = solve(at(1, uncapped), components);

    expect(result.converged).toBe(false);
    expect(result.findings.map((finding) => finding.ruleId)).toContain("solve.did-not-converge");
  });
});

describe("solveKey", () => {
  const snapshot = {};

  it("changes when the traffic does, unlike the content hash", () => {
    expect(solveKey(at(1), snapshot)).not.toBe(solveKey(at(8), snapshot));
  });

  it("is stable for the same inputs", () => {
    expect(solveKey(at(2), snapshot)).toBe(solveKey(at(2), snapshot));
  });
});
