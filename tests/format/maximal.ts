import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * One design and one workload that state every optional field, because the
 * corpus does not.
 *
 * A round trip over three scenario starters proves very little about
 * `circuitBreaker`, `provenance` or a `byRequestClass` fanout — none of them appear
 * there.
 *
 * It is also a design that HOLDS TOGETHER, which it was not at first: the port
 * keys were invented, so `findIntegrityProblems` refused it and `kzkt check`
 * could not check the one file that states every field. A fixture the tool
 * rejects is a fixture half the suites cannot use. `tests/format/document.test.ts` asserts that this states every key the
 * schema declares, which is what stops it rotting into a fixture that covers
 * less than it claims.
 */
export const MAXIMAL: Design = {
  meta: {
    title: "Maximal",
    description: "Every field at once, as a starter would state it",
    author: "the corpus",
    license: "CC0",
    tags: ["b", "a"],
  },
  title: "Every field at once",
  scenarioId: "checkout.fan-out",
  // One entry for each of the two forms.
  ignore: [{ rule: "cache.is-the-store" }, { rule: "call.without-timeout", at: "e1" }],
  nodes: [
    {
      id: "zeta",
      componentId: "app-server",
      label: "API",
      notes: "Capacity from the load test of March.\nThe p99 is from the dashboard.",
      replicas: 3,
      // Deliberately not alphabetical, so the sort has something to do.
      autoscale: { maxReplicas: 24, targetUtilisation: 0.6 },
      // Deliberately not alphabetical, so the sort has something to do.
      rateLimitRps: { byRequestClass: { write: 50, read: 400 }, default: 100 },
      params: {
        serviceTimeP50Ms: 40,
        serviceTimeP99Ms: 120,
        replicaCapacityRps: 800,
        autoscale: true,
        note: "hot path",
      },
      provenance: {
        replicaCapacityRps: { source: "derived" },
        serviceTimeP50Ms: { source: "measured" },
        serviceTimeP99Ms: { source: "measured" },
        componentId: { source: "assumed" },
      },
      // Deliberately not in declaration order, as `params` is not.
      observed: {
        requestCount: 240,
        latencyP99Ms: 95.9,
        latencyP50HighMs: 13.4,
        rps: 8.75,
        latencyP50LowMs: 11.8,
        latencyP50Ms: 12.5,
      },
      owners: ["payments", "platform"],
    },
    { id: "alpha", componentId: "client", replicas: 1 },
  ],
  edges: [
    {
      id: "e1",
      from: { nodeId: "alpha", port: "requests" },
      to: { nodeId: "zeta", port: "requests" },
      mode: "async",
      awaited: true,
      carries: ["write", "read"],
      fanout: { byRequestClass: { write: 150, read: 1 }, default: 1 },
      trafficShare: 0.5,
      networkMs: 12,
      timeoutMs: { byRequestClass: { read: 200 } },
      retry: {
        byRequestClass: {
          write: { attempts: 2, backoff: "exponential", jitter: true, budgetShare: 0.1 },
        },
        default: { attempts: 1 },
      },
      circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000, halfOpenProbes: 3, openShare: 0.2 },
      fallback: "stale-cache",
      label: "checkout → api",
      notes: "The timeout is the client default.",
      provenance: { mode: { source: "assumed" }, fanout: { source: "measured" } },
    },
  ],
  groups: [
    {
      id: "g1",
      label: "Payments",
      tags: ["trust-zone"],
      childIds: ["zeta"],
      owners: ["Payments"],
    },
    { id: "g0", label: "Edge", tags: [], childIds: ["alpha"], parentId: "g1" },
  ],
  layout: {
    zeta: { x: 10, y: 20, layer: 2, collapsed: true, gridCell: "b2" },
    alpha: { x: 0, y: 0 },
  },
  // Every part of a route at once, on the one edge there is: a chosen port, the
  // board's side and a bend. The two entries here named edges this design never had,
  // which `kzkt fmt` now removes (F1 in the Phase 52 record).
  routes: {
    e1: { from: { side: "bottom", slot: 1 }, to: { side: "top" }, waypoints: [{ x: 48, y: -24 }] },
  },
};

export const MAXIMAL_WORKLOAD: WorkloadInput = {
  rps: 2000,
  requestClasses: [
    { id: "write", label: "Writes", entryNodeId: "alpha", traffic: { share: 0.2 }, kind: "write" },
    {
      id: "read",
      label: "Reads",
      entryNodeId: "alpha",
      traffic: { rps: 50 },
      kind: "read",
      payloadBytes: 2048,
      color: "#0ff",
    },
  ],
  profiles: [
    {
      id: "peak",
      label: "Black Friday",
      rps: 20_000,
      requestClasses: [{ id: "write", traffic: { share: 0.4 } }],
    },
  ],
  provenance: { rps: { source: "assumed" } },
};
