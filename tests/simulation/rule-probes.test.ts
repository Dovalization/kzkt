import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solveWithRetryStorm } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import type { Design, Edge, Group, NodeInstance } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Probes R and G of the product audit, as tests. `docs/evidence/scope-product-audit.md`, step 2,
 * has the table each one came from, and `mental-model-probes.ts` beside the audit's designs is
 * the script that printed them.
 *
 * A G case that phase 54 has not repaired yet is `it.fails` with its observation, so the suite
 * passes today and fails on the day the repair lands with the mark still on.
 */

const COMPONENTS = buildComponentRegistry();
const RULES = buildRuleRegistry();

interface Harness {
  design: Design;
  workload: WorkloadInput;
}

const node = (
  id: string,
  component: string,
  replicas = 1,
  extra: Partial<NodeInstance> = {},
): NodeInstance => ({ id, componentId: component, replicas, ...extra });

const edge = (from: string, to: string, extra: Partial<Edge> = {}): Edge => ({
  id: `${from}->${to}`,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...extra,
});

const design = (nodes: NodeInstance[], edges: Edge[]): Design => ({
  title: "probe",
  nodes,
  edges,
});

const reads = (rps: number): WorkloadInput => ({
  rps,
  requestClasses: [
    { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
  ],
});

const readsAndWrites = (rps: number, writeShare: number): WorkloadInput => ({
  rps,
  requestClasses: [
    {
      id: "reads",
      label: "Reads",
      entryNodeId: "client",
      kind: "read",
      traffic: { share: 1 - writeShare },
    },
    {
      id: "writes",
      label: "Writes",
      entryNodeId: "client",
      kind: "write",
      traffic: { share: writeShare },
    },
  ],
});

const withParams = (harness: Harness, nodeId: string, patch: Partial<NodeInstance>): Harness => ({
  ...harness,
  design: {
    ...harness.design,
    nodes: harness.design.nodes.map((each) =>
      each.id === nodeId
        ? { ...each, ...patch, params: { ...each.params, ...patch.params } }
        : each,
    ),
  },
});

const withEdge = (harness: Harness, edgeId: string, patch: Partial<Edge>): Harness => ({
  ...harness,
  design: {
    ...harness.design,
    edges: harness.design.edges.map((each) => (each.id === edgeId ? { ...each, ...patch } : each)),
  },
});

const withGroups = (harness: Harness, groups: Group[]): Harness => ({
  ...harness,
  design: { ...harness.design, groups },
});

/** The app's own path: the solve, then every rule, then the supersession between them. */
const firedRuleIds = ({ design: probed, workload }: Harness): string[] => {
  const solution = solveWithRetryStorm(
    { design: probed, workload, registryVersion: "test", trafficFactor: 1 },
    { components: COMPONENTS },
  );

  return collectFindings(RULES, buildRuleContext(probed, solution, COMPONENTS, workload)).map(
    (finding) => finding.ruleId,
  );
};

const saturatingPair = (edgePatch: Partial<Edge>, rps = 5000): Harness => ({
  design: design(
    [
      node("client", "client"),
      node("app", "app-server", 4, { autoscale: { maxReplicas: 20 } }),
      node("store", "sql-store", 2),
    ],
    [edge("client", "app"), edge("app", "store", edgePatch)],
  ),
  workload: reads(rps),
});

const quietPair = (edgePatch: Partial<Edge> = {}): Harness => saturatingPair(edgePatch, 500);

/** One app server with 16 threads and no call, so its own work fills its pool. */
const smallPoolNoCall = (rps: number): Harness => ({
  design: design(
    [node("client", "client"), node("app", "app-server", 1, { params: { concurrency: 16 } })],
    [edge("client", "app")],
  ),
  workload: reads(rps),
});

/** One app server that calls a store with room, across a hop and with no timeout. */
const appAcrossHop = (networkMs: number, rps: number): Harness => ({
  design: design(
    [node("client", "client"), node("app", "app-server"), node("store", "sql-store", 8)],
    [edge("client", "app"), edge("app", "store", { networkMs })],
  ),
  workload: reads(rps),
});

const TRUST_ZONES: Group[] = [
  { id: "public", label: "Public", tags: ["trust-zone"], childIds: ["client", "app"] },
  { id: "private", label: "Private", tags: ["trust-zone"], childIds: ["store"] },
];

const appBlocked: Harness = {
  design: design(
    [
      node("client", "client"),
      node("app", "app-server"),
      node("slow", "app-server", 20, { params: { serviceTimeP50Ms: 200 } }),
    ],
    [edge("client", "app"), edge("app", "slow")],
  ),
  workload: reads(1000),
};

const realtimeAlone: Harness = {
  design: design(
    [node("client", "client"), node("socket", "realtime-server")],
    [edge("client", "socket", { mode: "async" })],
  ),
  workload: reads(30),
};

const cacheInFront = (writeShare: number): Harness => ({
  design: design(
    [
      node("client", "client"),
      node("app", "app-server", 20),
      node("cache", "cache"),
      node("store", "sql-store", 2),
    ],
    [edge("client", "app"), edge("app", "cache"), edge("cache", "store")],
  ),
  workload: writeShare > 0 ? readsAndWrites(20_000, writeShare) : reads(20_000),
});

const storeBehindApp = (
  storeComponent: string,
  workload: WorkloadInput,
  replicas = 1,
): Harness => ({
  design: design(
    [
      node("client", "client"),
      node("app", "app-server", 40),
      node("store", storeComponent, replicas),
    ],
    [edge("client", "app"), edge("app", "store")],
  ),
  workload,
});

/** The same design, with a timeout on the call to the store. */
const withStoreTimeout = (harness: Harness, timeoutMs: number): Harness => ({
  ...harness,
  design: {
    ...harness.design,
    edges: harness.design.edges.map((edge) =>
      edge.to.nodeId === "store" ? { ...edge, timeoutMs } : edge,
    ),
  },
});

const nosql = (
  workload: WorkloadInput,
  replicas: number,
  params: NodeInstance["params"] = {},
): Harness => withParams(storeBehindApp("nosql-store", workload, replicas), "store", { params });

const queueInFront = (workerReplicas: number): Harness => ({
  design: design(
    [
      node("client", "client"),
      node("app", "app-server", 10),
      node("queue", "queue", 2),
      node("worker", "worker", workerReplicas),
    ],
    [edge("client", "app"), edge("app", "queue", { mode: "async" }), edge("queue", "worker")],
  ),
  workload: reads(3000),
});

const publishIntoFullQueue: Harness = {
  design: design(
    [
      node("client", "client"),
      node("app", "app-server", 20),
      node("queue", "queue"),
      node("worker", "worker", 100),
    ],
    [edge("client", "app"), edge("app", "queue", { mode: "async" }), edge("queue", "worker")],
  ),
  workload: reads(40_000),
};

/** Card payments into a third-party API whose rate limit is below them. */
const intoRateLimit = (edgePatch: Partial<Edge>): Harness => ({
  design: design(
    [
      node("client", "client"),
      node("app", "app-server", 8),
      node("provider", "external-api", 1, { rateLimitRps: 100 }),
    ],
    [edge("client", "app"), edge("app", "provider", { timeoutMs: 3000, ...edgePatch })],
  ),
  workload: reads(150),
});

interface RuleProbe {
  ruleId: string;
  fires: Harness;
  nearMiss: Harness;
  nearMissLabel: string;
}

const R_PROBES: RuleProbe[] = [
  {
    ruleId: "async.silent-loss",
    fires: publishIntoFullQueue,
    nearMiss: withEdge(publishIntoFullQueue, "app->queue", { awaited: true }),
    nearMissLabel: "the same, with the edge awaited",
  },
  {
    ruleId: "circuit-breaker.would-be-tripping",
    fires: saturatingPair({
      timeoutMs: 10,
      circuitBreaker: { errorRateThreshold: 0.5, openMs: 30_000 },
    }),
    nearMiss: saturatingPair({ timeoutMs: 10 }),
    nearMissLabel: "the same, with no breaker",
  },
  {
    ruleId: "cache.is-the-store",
    fires: {
      design: design(
        [node("client", "client"), node("app", "app-server", 4), node("cache", "cache")],
        [edge("client", "app"), edge("app", "cache")],
      ),
      workload: readsAndWrites(2000, 0.2),
    },
    nearMiss: {
      design: design(
        [node("client", "client"), node("app", "app-server", 4), node("cache", "cache")],
        [edge("client", "app"), edge("app", "cache")],
      ),
      workload: reads(2000),
    },
    nearMissLabel: "reads only",
  },
  {
    ruleId: "cache.on-write-path",
    fires: cacheInFront(0.1),
    nearMiss: withEdge(cacheInFront(0.1), "app->cache", { carries: ["reads"] }),
    nearMissLabel: "the writes routed past the cache",
  },
  {
    ruleId: "datastore.too-small-without-its-cache",
    fires: cacheInFront(0),
    nearMiss: withParams(cacheInFront(0), "store", { replicas: 8 }),
    nearMissLabel: "8 replicas of the store",
  },
  {
    ruleId: "datastore.writes-fill-every-replica",
    fires: storeBehindApp("sql-store", readsAndWrites(20_000, 0.5), 2),
    nearMiss: storeBehindApp("sql-store", reads(20_000), 2),
    nearMissLabel: "reads only",
  },
  {
    ruleId: "call.many-calls-add-up",
    // 20 reads a second, so 150 calls for each are load that the cache can take.
    fires: withEdge({ ...cacheInFront(0), workload: reads(20) }, "app->cache", { fanout: 150 }),
    nearMiss: withEdge({ ...cacheInFront(0), workload: reads(20) }, "app->cache", { fanout: 1 }),
    nearMissLabel: "one call for each request",
  },
  {
    ruleId: "node.fails-by-its-own-error-rate",
    fires: withParams(storeBehindApp("external-api", reads(100), 40), "store", {
      params: { errorRate: 0.02 },
    }),
    nearMiss: storeBehindApp("external-api", reads(100), 40),
    nearMissLabel: "the default rate",
  },
  {
    ruleId: "timeout.close-to-the-response-time",
    fires: withEdge(storeBehindApp("sql-store", reads(2000), 3), "app->store", { timeoutMs: 20 }),
    nearMiss: withEdge(storeBehindApp("sql-store", reads(2000), 3), "app->store", {
      timeoutMs: 200,
    }),
    nearMissLabel: "a timeout of 200 ms",
  },
  {
    ruleId: "circuit-breaker.open",
    fires: withEdge(storeBehindApp("sql-store", reads(2000), 3), "app->store", {
      circuitBreaker: { openShare: 0.5 },
    }),
    nearMiss: withEdge(storeBehindApp("sql-store", reads(2000), 3), "app->store", {
      circuitBreaker: { openShare: 0 },
    }),
    nearMissLabel: "a breaker that is closed",
  },
  {
    ruleId: "datastore.hot-shard",
    fires: nosql(reads(60_000), 4, { keySkew: 0.5 }),
    nearMiss: nosql(reads(60_000), 8, { keySkew: 0 }),
    nearMissLabel: "an even key, 8 replicas",
  },
  {
    ruleId: "fan-out.into-loaded-dependency",
    fires: saturatingPair({ fanout: 3 }, 2500),
    nearMiss: saturatingPair({ fanout: 3 }, 500),
    nearMissLabel: "the same fan-out, at light load",
  },
  {
    ruleId: "network.cross-zone-sync-call",
    fires: withGroups(quietPair(), TRUST_ZONES),
    nearMiss: withGroups(quietPair({ mode: "async" }), TRUST_ZONES),
    nearMissLabel: "async",
  },
  {
    ruleId: "network.timeout-inside-the-round-trip",
    fires: quietPair({ networkMs: 80, timeoutMs: 70 }),
    nearMiss: quietPair({ networkMs: 80, timeoutMs: 200 }),
    nearMissLabel: "a timeout of 200 ms",
  },
  {
    ruleId: "ownership.crosses-into-datastore",
    fires: withGroups(quietPair(), [
      { id: "team-a", label: "Team A", tags: [], owners: ["Team A"], childIds: ["app"] },
      { id: "team-b", label: "Team B", tags: [], owners: ["Team B"], childIds: ["store"] },
    ]),
    nearMiss: withGroups(quietPair(), [
      { id: "team-a", label: "Team A", tags: [], owners: ["Team A"], childIds: ["app", "store"] },
    ]),
    nearMissLabel: "one team owns both",
  },
  {
    ruleId: "queue.consumer-cannot-keep-up",
    fires: queueInFront(4),
    nearMiss: queueInFront(8),
    nearMissLabel: "8 workers",
  },
  {
    ruleId: "realtime.held-connection-sync",
    fires: withEdge(realtimeAlone, "client->socket", { mode: "sync" }),
    nearMiss: realtimeAlone,
    nearMissLabel: "async",
  },
  {
    ruleId: "retry.into-rate-limit",
    fires: intoRateLimit({ retry: { attempts: 2 } }),
    nearMiss: intoRateLimit({}),
    nearMissLabel: "no retry",
  },
  {
    ruleId: "retry.storm",
    fires: saturatingPair({ retry: { attempts: 4 }, timeoutMs: 100 }, 8000),
    nearMiss: saturatingPair({ retry: { attempts: 4, budgetShare: 0.1 }, timeoutMs: 100 }, 8000),
    nearMissLabel: "a retry budget of 10%",
  },
  {
    ruleId: "retry.storm-can-start",
    fires: saturatingPair({ retry: { attempts: 3 }, timeoutMs: 40 }, 3000),
    nearMiss: saturatingPair({ retry: { attempts: 3, budgetShare: 0.1 }, timeoutMs: 40 }, 3000),
    nearMissLabel: "a retry budget of 10%",
  },
  {
    ruleId: "retry.without-timeout",
    fires: quietPair({ retry: { attempts: 3 } }),
    nearMiss: quietPair({ retry: { attempts: 3 }, timeoutMs: 100 }),
    nearMissLabel: "a timeout",
  },
  {
    ruleId: "scale.fixed-fleet-saturated",
    fires: withParams(storeBehindApp("nosql-store", reads(4000), 8), "app", { replicas: 1 }),
    nearMiss: withParams(storeBehindApp("nosql-store", reads(4000), 8), "app", {
      replicas: 1,
      autoscale: { maxReplicas: 10 },
    }),
    nearMissLabel: "an autoscaler",
  },
  {
    ruleId: "service.thread-pool-full",
    fires: appBlocked,
    nearMiss: withParams(appBlocked, "app", { params: { concurrency: 1024 } }),
    nearMissLabel: "1,024 threads",
  },
  {
    ruleId: "timeout.shorter-than-the-response-time",
    fires: withStoreTimeout(storeBehindApp("sql-store", reads(100), 2), 1),
    nearMiss: withStoreTimeout(storeBehindApp("sql-store", reads(100), 2), 1000),
    nearMissLabel: "1000 ms",
  },
  {
    ruleId: "scale.little-capacity-left",
    fires: storeBehindApp("sql-store", reads(3400)),
    nearMiss: storeBehindApp("sql-store", reads(3000)),
    nearMissLabel: "75% of the capacity",
  },
  {
    ruleId: "call.without-timeout",
    fires: storeBehindApp("sql-store", reads(100), 2),
    nearMiss: withStoreTimeout(storeBehindApp("sql-store", reads(100), 2), 1000),
    nearMissLabel: "a timeout",
  },
  {
    ruleId: "capacity.at-limit",
    fires: storeBehindApp("sql-store", reads(8000)),
    nearMiss: storeBehindApp("sql-store", reads(8000), 4),
    nearMissLabel: "4 replicas",
  },
  {
    ruleId: "capacity.no-replicas",
    fires: storeBehindApp("sql-store", reads(100), 0),
    nearMiss: storeBehindApp("sql-store", reads(100), 1),
    nearMissLabel: "1 replica",
  },
  {
    ruleId: "spof.single-instance-store",
    fires: storeBehindApp("sql-store", reads(100)),
    nearMiss: storeBehindApp("sql-store", reads(100), 2),
    nearMissLabel: "2 replicas",
  },
  {
    ruleId: "queue.no-consumer",
    fires: {
      design: design(
        [node("client", "client"), node("app", "app-server", 4), node("queue", "queue", 2)],
        [edge("client", "app"), edge("app", "queue", { mode: "async" })],
      ),
      workload: reads(1000),
    },
    nearMiss: queueInFront(8),
    nearMissLabel: "workers behind it",
  },
  {
    ruleId: "scale.autoscaler-at-max-replicas",
    fires: withParams(storeBehindApp("nosql-store", reads(12_000), 8), "app", {
      replicas: 1,
      autoscale: { maxReplicas: 2 },
    }),
    nearMiss: withParams(storeBehindApp("nosql-store", reads(12_000), 8), "app", {
      replicas: 1,
      autoscale: { maxReplicas: 40 },
    }),
    nearMissLabel: "a ceiling of 40",
  },
  {
    ruleId: "traffic.shares-over-100",
    fires: {
      design: design(
        [
          node("client", "client"),
          node("app", "app-server", 4),
          node("orders", "sql-store", 2),
          node("ledger", "sql-store", 2),
        ],
        [
          edge("client", "app"),
          edge("app", "orders", { trafficShare: 0.8 }),
          edge("app", "ledger", { trafficShare: 0.8 }),
        ],
      ),
      workload: reads(1000),
    },
    nearMiss: {
      design: design(
        [
          node("client", "client"),
          node("app", "app-server", 4),
          node("orders", "sql-store", 2),
          node("ledger", "sql-store", 2),
        ],
        [
          edge("client", "app"),
          edge("app", "orders", { trafficShare: 0.8 }),
          edge("app", "ledger", { trafficShare: 0.2 }),
        ],
      ),
      workload: reads(1000),
    },
    nearMissLabel: "a split of 80% and 20%",
  },
  {
    ruleId: "traffic.same-call-twice",
    fires: {
      design: design(
        [node("client", "client"), node("app", "app-server", 4), node("ledger", "sql-store", 2)],
        [
          edge("client", "app"),
          { ...edge("app", "ledger"), id: "first" },
          { ...edge("app", "ledger"), id: "second" },
        ],
      ),
      workload: reads(1000),
    },
    nearMiss: {
      design: design(
        [node("client", "client"), node("app", "app-server", 4), node("ledger", "sql-store", 2)],
        [
          edge("client", "app"),
          { ...edge("app", "ledger", { trafficShare: 0.5 }), id: "first" },
          { ...edge("app", "ledger", { trafficShare: 0.5 }), id: "second" },
        ],
      ),
      workload: reads(1000),
    },
    nearMissLabel: "one call split into two halves",
  },
];

describe("probe R: each rule fires where it should, and stays silent in its near miss", () => {
  it("has a probe for each rule", () => {
    expect(R_PROBES.map((probe) => probe.ruleId).sort()).toEqual(
      RULES.map((rule) => rule.id).sort(),
    );
  });

  describe.each(R_PROBES)("$ruleId", ({ ruleId, fires, nearMiss, nearMissLabel }) => {
    it("fires", () => {
      expect(firedRuleIds(fires)).toContain(ruleId);
    });

    it(`stays silent with ${nearMissLabel}`, () => {
      expect(firedRuleIds(nearMiss)).not.toContain(ruleId);
    });
  });
});

describe("retry.into-rate-limit behind a fleet that is also full", () => {
  /*
   * The backend admits 5,000 a second and serves 3,000, so it reads `saturated`, which outranks
   * `limited`. Its limit still refuses, so a retry into it still spends the limit.
   */
  const fullBehindItsLimit = (edgePatch: Partial<Edge>): Harness => ({
    design: design(
      [
        node("client", "client"),
        node("app", "app-server", 8),
        node("backend", "app-server", 1, { rateLimitRps: 5000 }),
      ],
      [edge("client", "app"), edge("app", "backend", { timeoutMs: 3000, ...edgePatch })],
    ),
    workload: reads(8000),
  });

  it("fires on the retried edge", () => {
    const retried = fullBehindItsLimit({ retry: { attempts: 2 } });
    const solution = solveWithRetryStorm(
      {
        design: retried.design,
        workload: retried.workload,
        registryVersion: "test",
        trafficFactor: 1,
      },
      { components: COMPONENTS },
    );
    expect(solution.nodes.backend?.status).toBe("saturated");

    expect(firedRuleIds(retried)).toContain("retry.into-rate-limit");
  });

  it("stays silent with no retry", () => {
    expect(firedRuleIds(fullBehindItsLimit({}))).not.toContain("retry.into-rate-limit");
  });
});

describe("probe G: where a developer expects a warning", () => {
  it("A12: a queue that nothing consumes", () => {
    const queueWithNoConsumer: Harness = {
      design: design(
        [node("client", "client"), node("app", "app-server", 4), node("queue", "queue", 2)],
        [edge("client", "app"), edge("app", "queue", { mode: "async" })],
      ),
      workload: reads(1000),
    };

    expect(firedRuleIds(queueWithNoConsumer)).toContain("queue.no-consumer");
  });

  it("a caller whose threads all wait on a store below its rate", () => {
    // The app refuses first and the store reads "shedding". The caller is the node to
    // repair, so the finding names it, and the call into a store with room is not one.
    const heldPool = saturatingPair({}, 9000);

    expect(firedRuleIds(heldPool)).toContain("service.thread-pool-full");
  });

  it.each([
    { networkMs: 80, rps: 1500, rule: "service.thread-pool-full" },
    { networkMs: 80, rps: 2000, rule: "service.thread-pool-full" },
    { networkMs: 40, rps: 2400, rule: "service.thread-pool-full" },
    { networkMs: 40, rps: 2700, rule: "service.thread-pool-full" },
    { networkMs: 80, rps: 2400, rule: "service.thread-pool-full" },
    { networkMs: 80, rps: 2700, rule: "service.thread-pool-full" },
  ])(
    "a full thread pool across a $networkMs ms hop at $rps rps is $rule, and only that",
    ({ networkMs, rps, rule }) => {
      // The store has room, so the call into it is not the finding. One rule speaks for the
      // full pool, below 70% utilisation and above it.
      const fired = firedRuleIds(appAcrossHop(networkMs, rps));

      expect(fired.filter((ruleId) => ruleId.startsWith("service."))).toEqual([rule]);
    },
  );

  it("names no call for a small pool that its own work fills", () => {
    // The rule says that threads wait on a call. This node calls nothing.
    for (const rps of [1500, 2400, 2850]) {
      const fired = firedRuleIds(smallPoolNoCall(rps));

      expect(fired).not.toContain("service.thread-pool-full");
    }
  });

  it.each(["object-store", "cold-storage"])(
    "does not count one replica of %s as one copy of the data",
    (componentId) => {
      expect(firedRuleIds(storeBehindApp(componentId, reads(100)))).not.toContain(
        "spof.single-instance-store",
      );
    },
  );

  it("A20: an autoscaler at its ceiling that still saturates", () => {
    const pinnedAutoscaler = withParams(storeBehindApp("nosql-store", reads(12_000), 8), "app", {
      replicas: 1,
      autoscale: { maxReplicas: 2 },
    });

    expect(firedRuleIds(pinnedAutoscaler)).toContain("scale.autoscaler-at-max-replicas");
  });

  it("A20: two branches whose shares sum to 160%", () => {
    const branchedWithShares: Harness = {
      design: design(
        [
          node("client", "client"),
          node("app", "app-server", 4),
          node("orders", "sql-store", 2),
          node("ledger", "sql-store", 2),
        ],
        [
          edge("client", "app"),
          edge("app", "orders", { trafficShare: 0.8 }),
          edge("app", "ledger", { trafficShare: 0.8 }),
        ],
      ),
      workload: reads(1000),
    };

    expect(firedRuleIds(branchedWithShares)).toContain("traffic.shares-over-100");
  });
});

describe("probe G: where a developer expects no warning", () => {
  it("A1: a third-party API at its rate limit, which the team cannot scale", () => {
    const fired = firedRuleIds(intoRateLimit({}));

    expect(fired).not.toContain("scale.fixed-fleet-saturated");
    expect(fired).not.toContain("scale.autoscaler-at-max-replicas");
    expect(fired.filter((ruleId) => ruleId.startsWith("spof."))).toEqual([]);
  });

  it("A19: a crossing whose hop has a price", () => {
    const pricedCrossing = withGroups(quietPair({ networkMs: 2, timeoutMs: 200 }), TRUST_ZONES);

    expect(firedRuleIds(pricedCrossing)).not.toContain("network.cross-zone-sync-call");
  });

  it("A11: a store in a subnet group inside the trust zone of its caller", () => {
    const nestedTrustZone = withGroups(quietPair(), [
      { id: "vpc", label: "VPC", tags: ["trust-zone"], childIds: ["client", "app", "subnet"] },
      {
        id: "subnet",
        label: "Data subnet",
        tags: ["logical"],
        childIds: ["store"],
        parentId: "vpc",
      },
    ]);

    expect(firedRuleIds(nestedTrustZone)).not.toContain("network.cross-zone-sync-call");
  });
});
