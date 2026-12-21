import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const REGISTRY = buildComponentRegistry();

type CallPolicy = Partial<Pick<Edge, "retry" | "timeoutMs" | "circuitBreaker" | "fallback">>;

/** A client calls an api that fails on nothing of its own, and the api calls a store that does. */
const design = (call: CallPolicy): Design => ({
  title: "One call",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2, params: { errorRate: 0 } },
    { id: "db", componentId: "sql-store", replicas: 1, params: { errorRate: 0.02 } },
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
      id: "api-db",
      from: { nodeId: "api" },
      to: { nodeId: "db" },
      mode: "sync",
      fanout: 1,
      ...call,
    },
  ],
});

const WORKLOAD: WorkloadInput = {
  rps: 100,
  requestClasses: [
    { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 0.75 } },
    {
      id: "writes",
      label: "Writes",
      entryNodeId: "client",
      kind: "write",
      traffic: { share: 0.25 },
    },
  ],
};

const solveCall = (call: CallPolicy) =>
  solve(
    { design: design(call), workload: WORKLOAD, registryVersion: "test", trafficFactor: 1 },
    { components: REGISTRY },
  );

const readEdge = (call: CallPolicy) => {
  const solution = solveCall(call);
  const edge = solution.edges["api-db"];
  if (!edge) throw new Error("fixture: no edge api-db");
  return { solution, edge };
};

const RETRIED = { retry: { attempts: 3 } } as const;
const GUARDED = {
  retry: { attempts: 3 },
  timeoutMs: 20,
  circuitBreaker: { openShare: 0.1 },
} as const satisfies CallPolicy;

describe("an edge's errorRate", () => {
  it.each<[string, CallPolicy]>([
    ["with nothing declared", {}],
    ["with retries", RETRIED],
    ["with retries, a timeout and a breaker", GUARDED],
    ["with a retry budget", { retry: { attempts: 3, budgetShare: 0.1 } }],
  ])("is what the walk charges the caller, %s", (_, call) => {
    const { solution, edge } = readEdge(call);
    const caller = solution.nodes["api"];

    for (const requestClassId of ["reads", "writes"]) {
      const inherited = caller?.byRequestClass?.[requestClassId]?.errorRate;
      expect(edge.byRequestClass?.[requestClassId]?.errorRate).toBeCloseTo(inherited ?? -1, 12);
    }
  });

  it("is the target's own rate, to the bit, when nothing on the edge changes it", () => {
    const { solution, edge } = readEdge({});
    const target = solution.nodes["db"];

    expect(edge.byRequestClass?.["reads"]?.errorRate).toBe(
      target?.byRequestClass?.["reads"]?.errorRate,
    );
    expect(edge.derivations.errorRate.equation).toBe("fails = targetErrorRate");
  });

  it("is lower with retries than without, and the form says what made it", () => {
    const plain = readEdge({}).edge;
    const retried = readEdge(RETRIED).edge;

    expect(retried.errorRate).toBeLessThan(plain.errorRate);
    expect(retried.derivations.errorRate.equation).toBe("fails = targetFailedRate");
  });

  it("splits into parts that add up to it", () => {
    const { edge } = readEdge(GUARDED);
    const { breakerRejectedRate, targetFailedRate, timedOutRate } = edge.errorBreakdown;

    expect(breakerRejectedRate).toBe(0.1);
    expect(targetFailedRate).toBeGreaterThan(0);
    expect(timedOutRate).toBeGreaterThan(0);
    expect(breakerRejectedRate + targetFailedRate + timedOutRate).toBeCloseTo(edge.errorRate, 12);
    expect(edge.derivations.errorRate.equation).toBe(
      "fails = breakerRejectedRate + targetFailedRate + timedOutRate",
    );
  });

  it("is measured before the fallback, which answers in place of a failed call", () => {
    const without = readEdge(GUARDED);
    const withFallback = readEdge({ ...GUARDED, fallback: "stale-cache" });

    expect(withFallback.edge.errorRate).toBe(without.edge.errorRate);
    expect(withFallback.solution.nodes["api"]?.errorRate).toBe(0);
  });

  it("blends the request classes by their calls", () => {
    const { edge } = readEdge({ timeoutMs: { byRequestClass: { writes: 5 } } });
    const classes = Object.values(edge.byRequestClass ?? {});
    const calls = classes.reduce((sum, each) => sum + each.baseRps, 0);
    const blended = classes.reduce((sum, each) => sum + each.errorRate * each.baseRps, 0) / calls;

    expect(classes.map((each) => each.errorRate)).not.toEqual([
      classes[0]?.errorRate,
      classes[0]?.errorRate,
    ]);
    expect(edge.errorRate).toBeCloseTo(blended, 12);
  });

  it("is the breaker's whole share when the breaker refuses every call", () => {
    const { edge } = readEdge({ circuitBreaker: { openShare: 1 } });

    expect(edge.baseRps).toBe(0);
    expect(edge.errorRate).toBe(1);
  });
});

describe("an edge's caller wait p99", () => {
  it("is the closed form when no retry is live", () => {
    const { edge } = readEdge({ timeoutMs: 40 });

    expect(edge.derivations.callerWaitP99?.equation).toBe("callerWait = min(targetWait, timeout)");
    expect(edge.derivations.callerWaitP99?.result).toBe(edge.callerWaitMs?.p99);
  });

  it("is the inputs it was computed from when the wait is the retry mixture", () => {
    const { edge } = readEdge(GUARDED);
    const derivation = edge.derivations.callerWaitP99;

    expect(derivation?.equation).toBe("callerWait = computed numerically from the terms");
    expect(derivation?.terms.map((term) => term.label)).toEqual([
      "targetP50",
      "targetP99",
      "attemptErrorRate",
      "attempts",
      "timeout",
      "breakerOpenShare",
    ]);
    expect(derivation?.result).toBe(edge.callerWaitMs?.p99);
  });

  it("is absent with the wait on an edge the caller does not wait on", () => {
    const solution = solve(
      {
        design: {
          ...design({}),
          edges: design({}).edges.map((edge) =>
            edge.id === "api-db" ? { ...edge, mode: "async" as const } : edge,
          ),
        },
        workload: WORKLOAD,
        registryVersion: "test",
        trafficFactor: 1,
      },
      { components: REGISTRY },
    );

    expect(solution.edges["api-db"]?.derivations.callerWaitP99).toBeUndefined();
  });
});
