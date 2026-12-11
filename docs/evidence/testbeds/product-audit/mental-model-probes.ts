// The probes behind `scope-product-audit.md`, lens 2: does each setting move the numbers the way
// the real product does, and does each rule fire where a developer expects a warning. Each probe
// prints what the model does; nothing asserts. The note says what a developer expects.
//
//   pnpm exec tsx docs/evidence/testbeds/product-audit/mental-model-probes.ts
//
// M-probes vary one setting on one component. R-probes put each rule in a design where it
// should fire and in a near miss where it should stay silent. G-probes are cases where a
// developer expects a warning and no rule exists.
import { readFileSync } from "node:fs";

import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { loadComponentRegistry, loadRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { solveBreakingPoints } from "kzkt/simulation/traffic-sweep";

import type { Design, Edge, Group, NodeInstance } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { TrafficSegment, WorkloadInput } from "kzkt/simulation/workload";

const components = loadComponentRegistry();
const rules = loadRuleRegistry();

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

const design = (nodes: NodeInstance[], edges: Edge[], groups: Group[] = []): Design => ({
  schema: "sdc/design@1",
  title: "probe",
  nodes,
  edges,
  ...(groups.length > 0 ? { groups } : {}),
});

const reads = (rps: number, source = "client"): WorkloadInput => ({
  rps,
  segments: [{ id: "reads", label: "Reads", source, kind: "read", rate: { share: 1 } }],
});

const readsAndWrites = (rps: number, writeShare: number, source = "client"): WorkloadInput => {
  const segments: TrafficSegment[] = [
    { id: "reads", label: "Reads", source, kind: "read", rate: { share: 1 - writeShare } },
    { id: "writes", label: "Writes", source, kind: "write", rate: { share: writeShare } },
  ];
  return { rps, segments };
};

const solveAt = ({ design: probed, workload }: Harness, trafficFactor = 1): SolveResult =>
  solve({ design: probed, workload, registryVersion: "probe", trafficFactor }, { components });

const percent = (fraction: number): string => `${(fraction * 100).toFixed(1)}%`;
const milliseconds = (value: number): string =>
  value >= 60_000 ? `${(value / 60_000).toFixed(1)}min` : `${value.toFixed(1)}ms`;

/** One row: the target node at 1×, the headline, and where the target first gives way. */
const reading = (harness: Harness, targetId: string): string => {
  const solution = solveAt(harness);
  const target = solution.nodes[targetId];
  if (!target) return `no node ${targetId}`;

  const ladder = solveBreakingPoints(
    { design: harness.design, workload: harness.workload, registryVersion: "probe" },
    components,
  );
  const targetBreak = ladder.find((point) => point.nodeId === targetId);
  const firstBreak = ladder[0];
  const shed = target.offeredRps > 0 ? 1 - target.throughputRps / target.offeredRps : 0;

  return [
    `util ${percent(target.utilisation)}`,
    `${target.status}`,
    `node p99 ${milliseconds(target.latencyMs)}`,
    `queue ${milliseconds(target.latencyBreakdownMs?.queueingMs ?? 0)}`,
    `shed ${percent(shed)}`,
    `replicas ${target.replicas.toString()}`,
    `cost ${target.costUnits.toFixed(2)}`,
    `| headline p50 ${milliseconds(solution.system.p50)} p99 ${milliseconds(solution.system.p99)}`,
    `err ${percent(solution.system.errorRate)}`,
    `| target gives way at ${targetBreak ? `${targetBreak.atTrafficFactor.toString()}×` : "never (≤16×)"}`,
    `first ${firstBreak ? `${firstBreak.nodeId}@${firstBreak.atTrafficFactor.toString()}×` : "none"}`,
  ].join("  ");
};

const nodeReading = (harness: Harness, nodeId: string, trafficFactor = 1): string => {
  const state = solveAt(harness, trafficFactor).nodes[nodeId];
  if (!state) return `no node ${nodeId}`;
  const shed = state.offeredRps > 0 ? 1 - state.throughputRps / state.offeredRps : 0;
  return `${nodeId}: offered ${state.offeredRps.toFixed(0)} rps, util ${percent(state.utilisation)}, ${state.status}, p99 ${milliseconds(state.latencyMs)}, shed ${percent(shed)}, backlog ${state.queueDepth.toFixed(0)}, replicas ${state.replicas.toString()}`;
};

const headline = (harness: Harness, watchedNodeId: string): string => {
  const solution = solveAt(harness);
  const watched = solution.nodes[watchedNodeId];
  return `headline p50 ${milliseconds(solution.system.p50)} p99 ${milliseconds(solution.system.p99)} err ${percent(solution.system.errorRate)} | ${watchedNodeId} offered ${(watched?.offeredRps ?? 0).toFixed(0)} rps`;
};

const firedRuleIds = (harness: Harness): string[] => {
  const solution = solveAt(harness);
  const findings = collectFindings(
    rules,
    buildRuleContext(harness.design, solution, components, harness.workload),
  );
  return [...new Set(findings.map((finding) => finding.ruleId))].sort();
};

const probe = (id: string, question: string, rows: [string, string][]): void => {
  console.log(`\n${id}  ${question}`);
  const width = Math.max(...rows.map(([label]) => label.length));
  rows.forEach(([label, value]) => {
    console.log(`  ${label.padEnd(width)}  ${value}`);
  });
};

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

const variants = (
  harness: Harness,
  targetId: string,
  cases: [string, Partial<NodeInstance>][],
): [string, string][] =>
  cases.map(([label, patch]) => [label, reading(withParams(harness, targetId, patch), targetId)]);

// ── Which settings reach the solver at all ─────────────────────────────────────

console.log("M0  Which solver fields a user can set, per component (from the registry params)");
const everyField = new Set<string>();
components.forEach((component) => {
  const settable = component.params.flatMap((param) =>
    param.kind === "text"
      ? []
      : [`${param.key}${param.affects ? ` → ${param.affects.join(",")}` : " → (nothing)"}`],
  );
  component.params.forEach((param) => param.affects?.forEach((field) => everyField.add(field)));
  console.log(`  ${component.id.padEnd(20)} ${settable.join("; ") || "(no numeric setting)"}`);
});
console.log(
  `  solver fields no component exposes: ${["rpsPerReplica", "serviceTimeP50Ms", "serviceTimeP99Ms", "concurrency", "queueDepth", "errorRate", "hitRate", "shardCount", "keySkew"].filter((field) => !everyField.has(field)).join(", ")}`,
);

// ── Compute ────────────────────────────────────────────────────────────────────

const appAlone: Harness = {
  design: design(
    [node("client", "traffic.client"), node("app", "compute.app_server")],
    [edge("client", "app")],
  ),
  workload: reads(1000),
};

probe(
  "M1",
  "App server: does own service time move the throughput ceiling? (1,000 rps, one replica)",
  variants(appAlone, "app", [
    ["default (p50 12, p99 45)", {}],
    ["p50 120 (10× the work)", { params: { serviceTimeP50Ms: 120 } }],
    ["p50 1200 (100× the work)", { params: { serviceTimeP50Ms: 1200 } }],
    ["concurrency 16", { params: { concurrency: 16 } }],
    ["replicas 2", { replicas: 2 }],
    ["autoscale to 8", { autoscale: { maxReplicas: 8 } }],
  ]),
);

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

probe(
  "M2",
  "App server waiting on a 200 ms dependency: does a full thread pool cap throughput? (1,000 rps; 128 threads hold ~600 rps)",
  [
    ["concurrency 128 (default)", reading(appBlocked, "app")],
    [
      "concurrency 32",
      reading(withParams(appBlocked, "app", { params: { concurrency: 32 } }), "app"),
    ],
    [
      "concurrency 1024",
      reading(withParams(appBlocked, "app", { params: { concurrency: 1024 } }), "app"),
    ],
    ["concurrency 128, replicas 2", reading(withParams(appBlocked, "app", { replicas: 2 }), "app")],
    ["at 1×, 128", nodeReading(appBlocked, "app")],
    ["at 2× (2,000 rps), 128", nodeReading(appBlocked, "app", 2)],
    ["rules at 1×, 128", firedRuleIds(appBlocked).join(", ")],
    [
      "rules at 1×, 128, replicas 2",
      firedRuleIds(withParams(appBlocked, "app", { replicas: 2 })).join(", ") || "nothing",
    ],
  ],
);

const workerBehindQueue: Harness = {
  design: design(
    [
      node("client", "traffic.client"),
      node("queue", "queue.broker", 2),
      node("worker", "compute.worker"),
    ],
    [edge("client", "queue", { mode: "async" }), edge("queue", "worker")],
  ),
  workload: reads(200),
};

probe("M3", "Worker behind a queue (200 msg/s, one worker of 500)", [
  ...variants(workerBehindQueue, "worker", [
    ["default (p50 50)", {}],
    ["p50 500", { params: { serviceTimeP50Ms: 500 } }],
    ["concurrency 8", { params: { concurrency: 8 } }],
    ["replicas 2", { replicas: 2 }],
  ]),
  ["at 4× (800 msg/s): worker", nodeReading(workerBehindQueue, "worker", 4)],
  ["at 4× (800 msg/s): queue", nodeReading(workerBehindQueue, "queue", 4)],
  [
    "at 4×, queue depth 100",
    nodeReading(
      withParams(workerBehindQueue, "queue", { params: { queueDepth: 100 } }),
      "worker",
      4,
    ),
  ],
]);

const realtimeAlone: Harness = {
  design: design(
    [node("client", "traffic.client"), node("socket", "compute.realtime")],
    [edge("client", "socket", { mode: "async" })],
  ),
  workload: reads(30),
};

probe("M4", "Realtime server: 30 new connections/s, 50,000 held for 15 min (ceiling ~56/s)", [
  ...variants(realtimeAlone, "socket", [
    ["default", {}],
    ["connections 100,000", { params: { concurrency: 100_000 } }],
    ["lifetime 30 min", { params: { serviceTimeP50Ms: 1_800_000 } }],
    ["replicas 2", { replicas: 2 }],
  ]),
  [
    "sync edge from client",
    reading(withEdge(realtimeAlone, "client->socket", { mode: "sync" }), "socket"),
  ],
]);

// ── Proxies ────────────────────────────────────────────────────────────────────

const proxyInFront = (proxyComponent: string, upstreamP50 = 12): Harness => ({
  design: design(
    [
      node("client", "traffic.client"),
      node("proxy", proxyComponent),
      node("app", "compute.app_server", 20, { params: { serviceTimeP50Ms: upstreamP50 } }),
    ],
    [edge("client", "proxy"), edge("proxy", "app")],
  ),
  workload: reads(10_000),
});

probe(
  "M5",
  "Load balancer (10,000 rps into 20 app servers)",
  variants(proxyInFront("net.load_balancer"), "proxy", [
    ["default", {}],
    ["added latency 20", { params: { serviceTimeP50Ms: 20 } }],
    ["replicas 2", { replicas: 2 }],
  ]),
);

probe(
  "M6",
  "Load balancer and API gateway with a 200 ms upstream: do their connections run out? (2,000 in flight)",
  [
    ...variants(proxyInFront("net.load_balancer", 200), "proxy", [
      ["connections 8,192 (default)", {}],
      ["connections 1,024", { params: { concurrency: 1024 } }],
      ["connections 256", { params: { concurrency: 256 } }],
    ]),
    ...variants(proxyInFront("net.api_gateway", 200), "proxy", [
      ["gateway, connections 4,096 (default)", {}],
      ["gateway, connections 256", { params: { concurrency: 256 } }],
    ]),
  ],
);

probe(
  "M7",
  "API gateway (10,000 rps; ceiling 15,000 per replica)",
  variants(proxyInFront("net.api_gateway"), "proxy", [
    ["default", {}],
    ["added latency 30", { params: { serviceTimeP50Ms: 30 } }],
    ["replicas 2", { replicas: 2 }],
  ]),
);

const meshChain = (
  hops: number,
  sidecarP50: number,
  appReplicas = 4,
  sidecarReplicas = 4,
): Harness => {
  const nodes: NodeInstance[] = [node("client", "traffic.client")];
  const edges: Edge[] = [];
  let previous = "client";
  Array.from({ length: hops }, (_, index) => {
    const sidecarId = `mesh${index.toString()}`;
    const appId = `svc${index.toString()}`;
    nodes.push(
      node(sidecarId, "net.sidecar", sidecarReplicas, { params: { serviceTimeP50Ms: sidecarP50 } }),
      node(appId, "compute.app_server", appReplicas),
    );
    edges.push(edge(previous, sidecarId), edge(sidecarId, appId));
    previous = appId;
  });
  return { design: design(nodes, edges), workload: reads(5000) };
};

probe("M8", "Sidecar: five hops of app + sidecar (5,000 rps)", [
  ["1 hop, 1 ms each", reading(meshChain(1, 1), "mesh0")],
  ["5 hops, 1 ms each", reading(meshChain(5, 1), "mesh0")],
  ["5 hops, 5 ms each", reading(meshChain(5, 5), "mesh0")],
  [
    "1 hop, 16 app replicas, 1 sidecar replica, 30,000 rps",
    reading({ ...meshChain(1, 1, 16, 1), workload: reads(30_000) }, "mesh0"),
  ],
]);

// ── Caches ─────────────────────────────────────────────────────────────────────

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

const storeUnder = (harness: Harness, cachePatch: Partial<NodeInstance>): string =>
  nodeReading(withParams(harness, "cache", cachePatch), "store");

probe("M9", "Cache in front of a SQL store (20,000 reads/s): what reaches the store?", [
  ["hit rate 0.85 (default)", storeUnder(cacheInFront(0), {})],
  ["hit rate 0.50", storeUnder(cacheInFront(0), { params: { hitRate: 0.5 } })],
  ["hit rate 0.95", storeUnder(cacheInFront(0), { params: { hitRate: 0.95 } })],
  ["10% writes, hit rate 0.85", storeUnder(cacheInFront(0.1), {})],
  ["the cache itself at 2× (40,000/s)", nodeReading(cacheInFront(0), "cache", 2)],
  [
    "the cache, 2 replicas, at 2×",
    nodeReading(withParams(cacheInFront(0), "cache", { replicas: 2 }), "cache", 2),
  ],
]);

const cdnInFront: Harness = {
  design: design(
    [
      node("client", "traffic.client"),
      node("cdn", "cache.cdn"),
      node("origin", "compute.app_server", 10),
    ],
    [edge("client", "cdn"), edge("cdn", "origin")],
  ),
  workload: reads(50_000),
};

probe("M10", "CDN in front of 10 app servers (50,000 req/s): what reaches the origin?", [
  ["hit rate 0.60 (default)", nodeReading(cdnInFront, "origin")],
  [
    "hit rate 0.30",
    nodeReading(withParams(cdnInFront, "cdn", { params: { hitRate: 0.3 } }), "origin"),
  ],
  [
    "hit rate 0.90",
    nodeReading(withParams(cdnInFront, "cdn", { params: { hitRate: 0.9 } }), "origin"),
  ],
]);

// ── Datastores ─────────────────────────────────────────────────────────────────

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

probe("M11", "SQL store: reads scale with replicas, writes do not (3,000 rps)", [
  ["reads only, 1 replica", reading(storeBehindApp("storage.sql", reads(3000)), "store")],
  ["reads only, 2 replicas", reading(storeBehindApp("storage.sql", reads(3000), 2), "store")],
  [
    "30% writes, 1 replica",
    reading(storeBehindApp("storage.sql", readsAndWrites(3000, 0.3)), "store"),
  ],
  [
    "30% writes, 2 replicas",
    reading(storeBehindApp("storage.sql", readsAndWrites(3000, 0.3), 2), "store"),
  ],
  [
    "30% writes, 4 replicas",
    reading(storeBehindApp("storage.sql", readsAndWrites(3000, 0.3), 4), "store"),
  ],
]);

const nosql = (
  workload: WorkloadInput,
  replicas: number,
  params: NodeInstance["params"] = {},
): Harness => withParams(storeBehindApp("storage.nosql", workload, replicas), "store", { params });

probe("M12", "NoSQL store (4 shards by default)", [
  ["30,000 reads, 4 replicas", reading(nosql(reads(30_000), 4), "store")],
  [
    "30,000 reads, 4 replicas, 16 shards",
    reading(nosql(reads(30_000), 4, { shardCount: 16 }), "store"),
  ],
  [
    "30,000 reads, 4 replicas, skew 0.3",
    reading(nosql(reads(30_000), 4, { keySkew: 0.3 }), "store"),
  ],
  [
    "30,000 reads, 8 replicas, skew 0.3",
    reading(nosql(reads(30_000), 8, { keySkew: 0.3 }), "store"),
  ],
  [
    "30,000 reads, 4 replicas, strategy range",
    reading(nosql(reads(30_000), 4, { strategy: "range" }), "store"),
  ],
  ["30,000 at 50% writes, 4 replicas", reading(nosql(readsAndWrites(30_000, 0.5), 4), "store")],
  [
    "30,000 at 50% writes, 12 replicas (3 copies)",
    reading(nosql(readsAndWrites(30_000, 0.5), 12), "store"),
  ],
  [
    "30,000 at 50% writes, 12 replicas, 12 shards",
    reading(nosql(readsAndWrites(30_000, 0.5), 12, { shardCount: 12 }), "store"),
  ],
]);

const keyvalue = (
  workload: WorkloadInput,
  replicas: number,
  params: NodeInstance["params"] = {},
): Harness =>
  withParams(storeBehindApp("storage.keyvalue", workload, replicas), "store", { params });

probe("M13", "Key-value store (40,000 ops/s at 50% writes)", [
  ["1 replica, 1 partition", reading(keyvalue(readsAndWrites(40_000, 0.5), 1), "store")],
  ["2 replicas, 1 partition", reading(keyvalue(readsAndWrites(40_000, 0.5), 2), "store")],
  [
    "2 replicas, 2 partitions",
    reading(keyvalue(readsAndWrites(40_000, 0.5), 2, { shardCount: 2 }), "store"),
  ],
]);

probe("M14", "Search index and vector store (reads, then 20% index writes)", [
  [
    "search, 3,000 queries, 2 replicas",
    reading(storeBehindApp("storage.search", reads(3000), 2), "store"),
  ],
  [
    "search, 3,000 at 20% writes, 4 replicas, 4 shards",
    reading(storeBehindApp("storage.search", readsAndWrites(3000, 0.2), 4), "store"),
  ],
  [
    "search, same, 1 shard",
    reading(
      withParams(storeBehindApp("storage.search", readsAndWrites(3000, 0.2), 4), "store", {
        params: { shardCount: 1 },
      }),
      "store",
    ),
  ],
  [
    "vector, 2,000 queries, 2 replicas",
    reading(storeBehindApp("storage.vector", reads(2000), 2), "store"),
  ],
]);

probe("M15", "Object store: a replica is a prefix (5,500 GET/s and 3,500 PUT/s per prefix in S3)", [
  ["4,000 GET/s, 1 prefix", reading(storeBehindApp("storage.object", reads(4000)), "store")],
  [
    "5,200 GET/s, 1 prefix (below 5,500)",
    reading(storeBehindApp("storage.object", reads(5200)), "store"),
  ],
  [
    "3,000 PUT/s, 1 prefix",
    reading(storeBehindApp("storage.object", readsAndWrites(3000, 1)), "store"),
  ],
  [
    "3,000 PUT/s, 4 prefixes",
    reading(storeBehindApp("storage.object", readsAndWrites(3000, 1), 4), "store"),
  ],
  [
    "12,000 PUT/s, 4 prefixes",
    reading(storeBehindApp("storage.object", readsAndWrites(12_000, 1), 4), "store"),
  ],
]);

const archiveBehindQueue: Harness = {
  design: design(
    [
      node("client", "traffic.client"),
      node("queue", "queue.broker", 2),
      node("worker", "compute.worker"),
      node("store", "storage.archive"),
    ],
    [edge("client", "queue", { mode: "async" }), edge("queue", "worker"), edge("worker", "store")],
  ),
  workload: reads(0.2),
};

probe("M16", "Cold storage: 0.2 restores/s; a restore quota of 64 jobs at 3 min each (~0.36/s)", [
  ...variants(archiveBehindQueue, "store", [
    ["1 replica", {}],
    ["10 replicas", { replicas: 10 }],
  ]),
  ["on a sync user path", reading(storeBehindApp("storage.archive", reads(0.2)), "store")],
  [
    "1 archive write/s (an S3 PUT to Glacier)",
    reading({ ...archiveBehindQueue, workload: readsAndWrites(1, 1) }, "store"),
  ],
]);

// ── Async ──────────────────────────────────────────────────────────────────────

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

probe("M17", "Message queue in front of 4 workers (3,000 msg/s; the workers hold 2,000)", [
  ["queue: depth 100,000 (default)", nodeReading(queueInFront(4), "queue")],
  ["worker: depth 100,000", nodeReading(queueInFront(4), "worker")],
  [
    "worker: depth 100",
    nodeReading(withParams(queueInFront(4), "queue", { params: { queueDepth: 100 } }), "worker"),
  ],
  [
    "worker: depth 10,000,000",
    nodeReading(
      withParams(queueInFront(4), "queue", { params: { queueDepth: 10_000_000 } }),
      "worker",
    ),
  ],
  ["headline, enqueue 3 ms", reading(queueInFront(8), "queue")],
  [
    "headline, enqueue 50 ms",
    reading(withParams(queueInFront(8), "queue", { params: { serviceTimeP50Ms: 50 } }), "queue"),
  ],
  [
    "headline, awaited edge",
    reading(withEdge(queueInFront(8), "app->queue", { awaited: true }), "queue"),
  ],
]);

const streamToConsumers = (partitions: number, consumerReplicas: number): Harness => ({
  design: design(
    [
      node("client", "traffic.client"),
      node("app", "compute.app_server", 10),
      node("stream", "stream.log", 1, { params: { partitions } }),
      node("consumer", "compute.worker", consumerReplicas),
      node("second", "compute.worker", 8),
    ],
    [
      edge("client", "app"),
      edge("app", "stream", { mode: "async" }),
      edge("stream", "consumer"),
      edge("stream", "second"),
    ],
  ),
  workload: reads(3000),
});

probe(
  "M18",
  "Event stream: do consumers stop at the partition count? (3,000 msg/s; 500 per worker)",
  [
    ["12 partitions, 8 consumers", nodeReading(streamToConsumers(12, 8), "consumer")],
    ["2 partitions, 8 consumers", nodeReading(streamToConsumers(2, 8), "consumer")],
    ["2 partitions, 2 consumers", nodeReading(streamToConsumers(2, 2), "consumer")],
    ["second consumer group, 8 workers", nodeReading(streamToConsumers(12, 8), "second")],
    [
      "the stream, key skew 0.9, 3,000/s",
      nodeReading(
        withParams(streamToConsumers(12, 8), "stream", { params: { keySkew: 0.9 } }),
        "stream",
      ),
    ],
  ],
);

const topicFanout: Harness = {
  design: design(
    [
      node("client", "traffic.client"),
      node("app", "compute.app_server", 10),
      node("topic", "stream.topic"),
      node("email", "compute.worker", 4),
      node("audit", "compute.worker", 4),
      node("search", "compute.worker", 4),
    ],
    [
      edge("client", "app"),
      edge("app", "topic", { mode: "async" }),
      edge("topic", "email"),
      edge("topic", "audit"),
      edge("topic", "search"),
    ],
  ),
  workload: reads(1500),
};

probe("M19", "Pub/sub topic with three subscribers (1,500 publishes/s)", [
  ["email", nodeReading(topicFanout, "email")],
  ["audit", nodeReading(topicFanout, "audit")],
  ["search", nodeReading(topicFanout, "search")],
  ["publisher headline", reading(topicFanout, "topic")],
  [
    "search, filtered to 20% by the edge share",
    nodeReading(withEdge(topicFanout, "topic->search", { share: 0.2 }), "search"),
  ],
]);

probe("M20", "Branching without a share: two stores behind one app (1,000 rps)", [
  [
    "two edges, no share",
    nodeReading(
      {
        design: design(
          [
            node("client", "traffic.client"),
            node("app", "compute.app_server", 4),
            node("orders", "storage.sql"),
            node("ledger", "storage.sql"),
          ],
          [edge("client", "app"), edge("app", "orders"), edge("app", "ledger")],
        ),
        workload: reads(1000),
      },
      "orders",
    ),
  ],
]);

// ── Edge settings ──────────────────────────────────────────────────────────────

const overloadedStore = (edgePatch: Partial<Edge>): Harness => ({
  design: design(
    [
      node("client", "traffic.client"),
      node("app", "compute.app_server", 10),
      node("store", "storage.sql", 2),
    ],
    [edge("client", "app"), edge("app", "store", edgePatch)],
  ),
  workload: reads(9000),
});

probe("M21", "Edge settings on a call into a SQL store at 112% (9,000 reads/s into 8,000)", [
  ["nothing declared", headline(overloadedStore({}), "store")],
  ["fan-out 2", headline(overloadedStore({ fanout: 2 }), "store")],
  ["timeout 20 ms", headline(overloadedStore({ timeoutMs: 20 }), "store")],
  [
    "3 attempts, timeout 20 ms",
    headline(overloadedStore({ retry: { attempts: 3 }, timeoutMs: 20 }), "store"),
  ],
  [
    "3 attempts, budget 10%, timeout 20 ms",
    headline(overloadedStore({ retry: { attempts: 3, budget: 0.1 }, timeoutMs: 20 }), "store"),
  ],
  [
    "3 attempts, exponential backoff, jitter",
    headline(
      overloadedStore({
        retry: { attempts: 3, backoff: "exponential", jitter: true },
        timeoutMs: 20,
      }),
      "store",
    ),
  ],
  ["networkMs 40", headline(overloadedStore({ networkMs: 40 }), "store")],
  [
    "networkMs 40, timeout 60 ms",
    headline(overloadedStore({ networkMs: 40, timeoutMs: 60 }), "store"),
  ],
  ["fallback stale_cache", headline(overloadedStore({ fallback: "stale_cache" }), "store")],
  ["fallback shed", headline(overloadedStore({ fallback: "shed" }), "store")],
  [
    "breaker, openFraction 0.3",
    headline(
      overloadedStore({
        circuitBreaker: { errorThreshold: 0.5, openMs: 30_000, openFraction: 0.3 },
      }),
      "store",
    ),
  ],
  [
    "breaker, no openFraction",
    headline(overloadedStore({ circuitBreaker: { errorThreshold: 0.5, openMs: 30_000 } }), "store"),
  ],
  ["async", headline(overloadedStore({ mode: "async" }), "store")],
  ["async, awaited", headline(overloadedStore({ mode: "async", awaited: true }), "store")],
]);

// ── Rules: where each one should fire, and a near miss where it should not ──────

const ruleProbe = (
  ruleId: string,
  fires: Harness,
  nearMiss: Harness,
  nearMissLabel: string,
): [string, string] => {
  const onFire = firedRuleIds(fires);
  const onMiss = firedRuleIds(nearMiss);
  return [
    ruleId,
    `fires: ${onFire.includes(ruleId) ? "yes" : "NO"}   near miss (${nearMissLabel}): ${onMiss.includes(ruleId) ? "FIRES" : "silent"}   also fired: ${onFire.filter((id) => id !== ruleId).join(", ") || "—"}`,
  ];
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

const trustZones: Group[] = [
  { id: "public", label: "Public", tags: ["trust_zone"], children: ["client", "app"] },
  { id: "private", label: "Private", tags: ["trust_zone"], children: ["store"] },
];

const withGroups = (harness: Harness, groups: Group[]): Harness => ({
  ...harness,
  design: { ...harness.design, groups },
});

const quietPair = (edgePatch: Partial<Edge> = {}): Harness => saturatingPair(edgePatch, 500);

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

const rows: [string, string][] = [
  ruleProbe(
    "async.silent-loss",
    publishIntoFullQueue,
    withEdge(publishIntoFullQueue, "app->queue", { awaited: true }),
    "same, edge awaited",
  ),
  ruleProbe(
    "breaker.would-be-tripping",
    saturatingPair({ timeoutMs: 10, circuitBreaker: { errorThreshold: 0.5, openMs: 30_000 } }),
    saturatingPair({ timeoutMs: 10 }),
    "same, no breaker",
  ),
  ruleProbe(
    "cache.is-the-store",
    {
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
    {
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
    "reads only",
  ),
  ruleProbe(
    "cache.on-write-path",
    cacheInFront(0.1),
    withEdge(cacheInFront(0.1), "app->cache", { carries: ["reads"] }),
    "writes routed past",
  ),
  ruleProbe(
    "cache.single-instance",
    cacheInFront(0),
    withParams(cacheInFront(0), "cache", { replicas: 2 }),
    "2 replicas",
  ),
  ruleProbe(
    "datastore.hot-partition",
    nosql(reads(60_000), 4, { keySkew: 0.5 }),
    nosql(reads(60_000), 8, { keySkew: 0 }),
    "even key, 8 replicas",
  ),
  ruleProbe(
    "fanout.into-loaded-dependency",
    saturatingPair({ fanout: 3 }, 2500),
    saturatingPair({ fanout: 3 }, 500),
    "same fan-out, light load",
  ),
  ruleProbe(
    "network.cross-zone-sync-call",
    withGroups(quietPair(), trustZones),
    withGroups(quietPair({ mode: "async" }), trustZones),
    "async",
  ),
  ruleProbe(
    "network.timeout-inside-the-round-trip",
    quietPair({ networkMs: 80, timeoutMs: 70 }),
    quietPair({ networkMs: 80, timeoutMs: 200 }),
    "timeout 200",
  ),
  ruleProbe(
    "ownership.crosses-into-datastore",
    withGroups(quietPair(), [
      { id: "team-a", label: "Team A", tags: ["ownership"], children: ["app"] },
      { id: "team-b", label: "Team B", tags: ["ownership"], children: ["store"] },
    ]),
    withGroups(quietPair(), [
      { id: "team-a", label: "Team A", tags: ["ownership"], children: ["app", "store"] },
    ]),
    "one team owns both",
  ),
  ruleProbe("queue.consumer-cannot-keep-up", queueInFront(4), queueInFront(8), "8 workers"),
  ruleProbe(
    "realtime.held-connection-sync",
    withEdge(realtimeAlone, "client->socket", { mode: "sync" }),
    realtimeAlone,
    "async",
  ),
  ruleProbe(
    "retry.storm",
    saturatingPair({ retry: { attempts: 4 }, timeoutMs: 100 }, 8000),
    saturatingPair({ retry: { attempts: 4, budget: 0.1 }, timeoutMs: 100 }, 8000),
    "retry budget 10%",
  ),
  ruleProbe(
    "retry.without-timeout",
    quietPair({ retry: { attempts: 3 } }),
    quietPair({ retry: { attempts: 3 }, timeoutMs: 100 }),
    "with a timeout",
  ),
  ruleProbe(
    "scale.fixed-fleet-saturated",
    withParams(storeBehindApp("storage.nosql", reads(4000), 8), "app", { replicas: 1 }),
    withParams(storeBehindApp("storage.nosql", reads(4000), 8), "app", {
      replicas: 1,
      autoscale: { maxReplicas: 10 },
    }),
    "autoscales",
  ),
  ruleProbe(
    "service.blocked-not-busy",
    appBlocked,
    withParams(appBlocked, "app", { params: { concurrency: 1024 } }),
    "1,024 threads",
  ),
  ruleProbe(
    "spof.replicas-share-deployment",
    withGroups(storeBehindApp("storage.sql", reads(100), 3), [
      { id: "az-a", label: "zone a", tags: ["deployment"], children: ["store"] },
    ]),
    storeBehindApp("storage.sql", reads(100), 3),
    "no group",
  ),
  ruleProbe(
    "spof.single-instance-store",
    storeBehindApp("storage.sql", reads(100)),
    storeBehindApp("storage.sql", reads(100), 2),
    "2 replicas",
  ),
  ruleProbe(
    "sync.no-timeout-into-saturated",
    saturatingPair({}, 9000),
    saturatingPair({ timeoutMs: 100 }, 9000),
    "with a timeout",
  ),
];
probe("R", "Each rule: fires where it should, stays silent in the near miss", rows);

// ── Where a developer expects a warning ────────────────────────────────────────

const managedAtOne = (component: string): string =>
  `${component}: ${firedRuleIds(storeBehindApp(component, reads(100))).join(", ") || "nothing"}`;

const singleLoadBalancer: Harness = {
  design: design(
    [
      node("client", "traffic.client"),
      node("lb", "net.load_balancer"),
      node("app", "compute.app_server", 4),
    ],
    [edge("client", "lb"), edge("lb", "app")],
  ),
  workload: reads(1000),
};

const pinnedAutoscaler = withParams(storeBehindApp("storage.nosql", reads(12_000), 8), "app", {
  replicas: 1,
  autoscale: { maxReplicas: 2 },
});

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

const queueWithOneReplica = withParams(queueInFront(8), "queue", { replicas: 1 });

const pricedCrossing = withGroups(quietPair({ networkMs: 2, timeoutMs: 200 }), trustZones);

const nestedTrustZone = withGroups(quietPair(), [
  { id: "vpc", label: "VPC", tags: ["trust_zone"], children: ["client", "app", "subnet"] },
  { id: "subnet", label: "Data subnet", tags: ["logical"], children: ["store"], parent: "vpc" },
]);

const writeRetried = saturatingPair({ retry: { attempts: 3 }, timeoutMs: 100 }, 500);

probe("G", "Where a developer expects a warning (rules that fire, or nothing)", [
  ["SPOF on a managed product at replicas 1", managedAtOne("storage.object")],
  ["", managedAtOne("storage.archive")],
  ["", managedAtOne("storage.keyvalue")],
  ["", `queue.broker: ${firedRuleIds(queueWithOneReplica).join(", ") || "nothing"}`],
  [
    "",
    `stream.topic: ${firedRuleIds({ design: design([node("client", "traffic.client"), node("app", "compute.app_server", 2), node("topic", "stream.topic"), node("sub", "compute.worker", 2)], [edge("client", "app"), edge("app", "topic", { mode: "async" }), edge("topic", "sub")]), workload: reads(100) }).join(", ") || "nothing"}`,
  ],
  [
    "single load balancer in front of 4 app servers",
    firedRuleIds(singleLoadBalancer).join(", ") || "nothing",
  ],
  [
    "autoscaler pinned at its ceiling, saturated",
    `${firedRuleIds(pinnedAutoscaler).join(", ") || "nothing"} — ${nodeReading(pinnedAutoscaler, "app")}`,
  ],
  [
    "queue with no consumer",
    `${firedRuleIds(queueWithNoConsumer).join(", ") || "nothing"} — ${nodeReading(queueWithNoConsumer, "queue")}`,
  ],
  [
    "two branches with shares summing to 160%",
    `${firedRuleIds(branchedWithShares).join(", ") || "nothing"}`,
  ],
  [
    "trust-zone crossing, networkMs priced at 2 ms",
    firedRuleIds(pricedCrossing).join(", ") || "nothing",
  ],
  [
    "retries on a write-carrying edge",
    firedRuleIds({ ...writeRetried, workload: readsAndWrites(500, 0.5) }).join(", ") || "nothing",
  ],
  [
    "app and store in one trust zone, store in a nested subnet group",
    firedRuleIds(nestedTrustZone).join(", ") || "nothing",
  ],
]);

// ── The filler design, solved ──────────────────────────────────────────────────

const fillerText = readFileSync(new URL("./filler.design.yaml", import.meta.url), "utf8");
const fillerDocument = parseDesignText(fillerText).document;
const fillerWorkload = toWorkload(fillerDocument);
if (!fillerWorkload) throw new Error("the filler declares no workload");
const filler: Harness = { design: fromDesignDocument(fillerDocument), workload: fillerWorkload };
const fillerSolution = solveAt(filler);

probe(
  "F",
  `The filler design at 1× — headline p50 ${milliseconds(fillerSolution.system.p50)}, p99 ${milliseconds(fillerSolution.system.p99)}, errors ${percent(fillerSolution.system.errorRate)}, cost ${fillerSolution.system.costUnits.toFixed(1)}`,
  [
    ...filler.design.nodes.map((each): [string, string] => [each.id, nodeReading(filler, each.id)]),
    ["rules", firedRuleIds(filler).join(", ")],
  ],
);
