import { loadComponentRegistry, loadRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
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

const COMPONENTS = loadComponentRegistry();
const RULES = loadRuleRegistry();

interface Harness {
  design: Design;
  workload: WorkloadInput;
}

const node = (
  id: string,
  component: string,
  replicas = 1,
  extra: Partial<NodeInstance> = {},
): NodeInstance => ({ id, component, replicas, ...extra });

const edge = (from: string, to: string, extra: Partial<Edge> = {}): Edge => ({
  id: `${from}->${to}`,
  from: { node: from },
  to: { node: to },
  mode: "sync",
  fanout: 1,
  ...extra,
});

const design = (nodes: NodeInstance[], edges: Edge[]): Design => ({
  schema: "sdc/design@1",
  title: "probe",
  nodes,
  edges,
});

const reads = (rps: number): WorkloadInput => ({
  rps,
  segments: [{ id: "reads", label: "Reads", source: "client", kind: "read", rate: { share: 1 } }],
});

const readsAndWrites = (rps: number, writeShare: number): WorkloadInput => ({
  rps,
  segments: [
    {
      id: "reads",
      label: "Reads",
      source: "client",
      kind: "read",
      rate: { share: 1 - writeShare },
    },
    { id: "writes", label: "Writes", source: "client", kind: "write", rate: { share: writeShare } },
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
  const solution = solve(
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
      node("client", "traffic.client"),
      node("app", "compute.app_server", 4, { autoscale: { maxReplicas: 20 } }),
      node("store", "storage.sql", 2),
    ],
    [edge("client", "app"), edge("app", "store", edgePatch)],
  ),
  workload: reads(rps),
});

const quietPair = (edgePatch: Partial<Edge> = {}): Harness => saturatingPair(edgePatch, 500);

const TRUST_ZONES: Group[] = [
  { id: "public", label: "Public", tags: ["trust_zone"], children: ["client", "app"] },
  { id: "private", label: "Private", tags: ["trust_zone"], children: ["store"] },
];

const appBlocked: Harness = {
  design: design(
    [
      node("client", "traffic.client"),
      node("app", "compute.app_server"),
      node("slow", "compute.app_server", 20, { params: { serviceTimeP50Ms: 200 } }),
    ],
    [edge("client", "app"), edge("app", "slow")],
  ),
  workload: reads(1000),
};

const realtimeAlone: Harness = {
  design: design(
    [node("client", "traffic.client"), node("socket", "compute.realtime")],
    [edge("client", "socket", { mode: "async" })],
  ),
  workload: reads(30),
};

const cacheInFront = (writeShare: number): Harness => ({
  design: design(
    [
      node("client", "traffic.client"),
      node("app", "compute.app_server", 20),
      node("cache", "cache.redis"),
      node("store", "storage.sql", 2),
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
      node("client", "traffic.client"),
      node("app", "compute.app_server", 40),
      node("store", storeComponent, replicas),
    ],
    [edge("client", "app"), edge("app", "store")],
  ),
  workload,
});

const nosql = (
  workload: WorkloadInput,
  replicas: number,
  params: NodeInstance["params"] = {},
): Harness => withParams(storeBehindApp("storage.nosql", workload, replicas), "store", { params });

const queueInFront = (workerReplicas: number): Harness => ({
  design: design(
    [
      node("client", "traffic.client"),
      node("app", "compute.app_server", 10),
      node("queue", "queue.broker", 2),
      node("worker", "compute.worker", workerReplicas),
    ],
    [edge("client", "app"), edge("app", "queue", { mode: "async" }), edge("queue", "worker")],
  ),
  workload: reads(3000),
});

const publishIntoFullQueue: Harness = {
  design: design(
    [
      node("client", "traffic.client"),
      node("app", "compute.app_server", 20),
      node("queue", "queue.broker"),
      node("worker", "compute.worker", 100),
    ],
    [edge("client", "app"), edge("app", "queue", { mode: "async" }), edge("queue", "worker")],
  ),
  workload: reads(40_000),
};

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
    ruleId: "breaker.would-be-tripping",
    fires: saturatingPair({
      timeoutMs: 10,
      circuitBreaker: { errorThreshold: 0.5, openMs: 30_000 },
    }),
    nearMiss: saturatingPair({ timeoutMs: 10 }),
    nearMissLabel: "the same, with no breaker",
  },
  {
    ruleId: "cache.is-the-store",
    fires: {
      design: design(
        [
          node("client", "traffic.client"),
          node("app", "compute.app_server", 4),
          node("cache", "cache.redis"),
        ],
        [edge("client", "app"), edge("app", "cache")],
      ),
      workload: readsAndWrites(2000, 0.2),
    },
    nearMiss: {
      design: design(
        [
          node("client", "traffic.client"),
          node("app", "compute.app_server", 4),
          node("cache", "cache.redis"),
        ],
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
    ruleId: "cache.single-instance",
    fires: cacheInFront(0),
    nearMiss: withParams(cacheInFront(0), "cache", { replicas: 2 }),
    nearMissLabel: "2 replicas",
  },
  {
    ruleId: "datastore.hot-partition",
    fires: nosql(reads(60_000), 4, { keySkew: 0.5 }),
    nearMiss: nosql(reads(60_000), 8, { keySkew: 0 }),
    nearMissLabel: "an even key, 8 replicas",
  },
  {
    ruleId: "fanout.into-loaded-dependency",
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
      { id: "team-a", label: "Team A", tags: ["ownership"], children: ["app"] },
      { id: "team-b", label: "Team B", tags: ["ownership"], children: ["store"] },
    ]),
    nearMiss: withGroups(quietPair(), [
      { id: "team-a", label: "Team A", tags: ["ownership"], children: ["app", "store"] },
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
    ruleId: "retry.storm",
    fires: saturatingPair({ retry: { attempts: 4 }, timeoutMs: 100 }, 8000),
    nearMiss: saturatingPair({ retry: { attempts: 4, budget: 0.1 }, timeoutMs: 100 }, 8000),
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
    fires: withParams(storeBehindApp("storage.nosql", reads(4000), 8), "app", { replicas: 1 }),
    nearMiss: withParams(storeBehindApp("storage.nosql", reads(4000), 8), "app", {
      replicas: 1,
      autoscale: { maxReplicas: 10 },
    }),
    nearMissLabel: "an autoscaler",
  },
  {
    ruleId: "service.blocked-not-busy",
    fires: appBlocked,
    nearMiss: withParams(appBlocked, "app", { params: { concurrency: 1024 } }),
    nearMissLabel: "1,024 threads",
  },
  {
    ruleId: "spof.replicas-share-deployment",
    fires: withGroups(storeBehindApp("storage.sql", reads(100), 3), [
      { id: "az-a", label: "zone a", tags: ["deployment"], children: ["store"] },
    ]),
    nearMiss: storeBehindApp("storage.sql", reads(100), 3),
    nearMissLabel: "no group",
  },
  {
    ruleId: "spof.single-instance-store",
    fires: storeBehindApp("storage.sql", reads(100)),
    nearMiss: storeBehindApp("storage.sql", reads(100), 2),
    nearMissLabel: "2 replicas",
  },
  {
    ruleId: "sync.no-timeout-into-saturated",
    // The store is held just below its rate: the app's threads are all held on
    // the call, so the app refuses first and the store reads "shedding".
    fires: saturatingPair({}, 9000),
    nearMiss: saturatingPair({ timeoutMs: 100 }, 9000),
    nearMissLabel: "a timeout",
  },
  {
    ruleId: "queue.no-consumer",
    fires: {
      design: design(
        [
          node("client", "traffic.client"),
          node("app", "compute.app_server", 4),
          node("queue", "queue.broker", 2),
        ],
        [edge("client", "app"), edge("app", "queue", { mode: "async" })],
      ),
      workload: reads(1000),
    },
    nearMiss: queueInFront(8),
    nearMissLabel: "workers behind it",
  },
  {
    ruleId: "scale.autoscaler-at-ceiling",
    fires: withParams(storeBehindApp("storage.nosql", reads(12_000), 8), "app", {
      replicas: 1,
      autoscale: { maxReplicas: 2 },
    }),
    nearMiss: withParams(storeBehindApp("storage.nosql", reads(12_000), 8), "app", {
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
          node("client", "traffic.client"),
          node("app", "compute.app_server", 4),
          node("orders", "storage.sql", 2),
          node("ledger", "storage.sql", 2),
        ],
        [
          edge("client", "app"),
          edge("app", "orders", { share: 0.8 }),
          edge("app", "ledger", { share: 0.8 }),
        ],
      ),
      workload: reads(1000),
    },
    nearMiss: {
      design: design(
        [
          node("client", "traffic.client"),
          node("app", "compute.app_server", 4),
          node("orders", "storage.sql", 2),
          node("ledger", "storage.sql", 2),
        ],
        [
          edge("client", "app"),
          edge("app", "orders", { share: 0.8 }),
          edge("app", "ledger", { share: 0.2 }),
        ],
      ),
      workload: reads(1000),
    },
    nearMissLabel: "a split of 80% and 20%",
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

describe("probe G: where a developer expects a warning", () => {
  it("A12: a queue that nothing consumes", () => {
    const queueWithNoConsumer: Harness = {
      design: design(
        [
          node("client", "traffic.client"),
          node("app", "compute.app_server", 4),
          node("queue", "queue.broker", 2),
        ],
        [edge("client", "app"), edge("app", "queue", { mode: "async" })],
      ),
      workload: reads(1000),
    };

    expect(firedRuleIds(queueWithNoConsumer)).toContain("queue.no-consumer");
  });

  it("A20: an autoscaler at its ceiling that still saturates", () => {
    const pinnedAutoscaler = withParams(storeBehindApp("storage.nosql", reads(12_000), 8), "app", {
      replicas: 1,
      autoscale: { maxReplicas: 2 },
    });

    expect(firedRuleIds(pinnedAutoscaler)).toContain("scale.autoscaler-at-ceiling");
  });

  it("A20: two branches whose shares sum to 160%", () => {
    const branchedWithShares: Harness = {
      design: design(
        [
          node("client", "traffic.client"),
          node("app", "compute.app_server", 4),
          node("orders", "storage.sql", 2),
          node("ledger", "storage.sql", 2),
        ],
        [
          edge("client", "app"),
          edge("app", "orders", { share: 0.8 }),
          edge("app", "ledger", { share: 0.8 }),
        ],
      ),
      workload: reads(1000),
    };

    expect(firedRuleIds(branchedWithShares)).toContain("traffic.shares-over-100");
  });
});

describe("probe G: where a developer expects no warning", () => {
  it("A19: a crossing whose hop has a price", () => {
    const pricedCrossing = withGroups(quietPair({ networkMs: 2, timeoutMs: 200 }), TRUST_ZONES);

    expect(firedRuleIds(pricedCrossing)).not.toContain("network.cross-zone-sync-call");
  });

  it("A11: a store in a subnet group inside the trust zone of its caller", () => {
    const nestedTrustZone = withGroups(quietPair(), [
      { id: "vpc", label: "VPC", tags: ["trust_zone"], children: ["client", "app", "subnet"] },
      { id: "subnet", label: "Data subnet", tags: ["logical"], children: ["store"], parent: "vpc" },
    ]);

    expect(firedRuleIds(nestedTrustZone)).not.toContain("network.cross-zone-sync-call");
  });
});
