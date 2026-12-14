import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { NodeState } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

const COMPONENTS = buildComponentRegistry();

const chain = (gateway: Partial<NodeInstance> = {}): Design => ({
  title: "Rate limit",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "gateway", componentId: "api-gateway", replicas: 1, ...gateway },
    { id: "api", componentId: "app-server", replicas: 4 },
  ],
  edges: [
    { id: "in", from: { nodeId: "client" }, to: { nodeId: "gateway" }, mode: "sync", fanout: 1 },
    { id: "on", from: { nodeId: "gateway" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
  ],
});

const workload = (rps: number): WorkloadInput => ({
  rps,
  requestClasses: [
    { id: "checkout", label: "Checkout", entryNodeId: "client", traffic: { share: 0.2 } },
    { id: "browsing", label: "Browsing", entryNodeId: "client", traffic: { share: 0.8 } },
  ],
});

const solveNodes = (design: Design, rps: number): Record<string, NodeState> =>
  solve(
    { design, workload: workload(rps), registryVersion: "rate-limit" },
    { components: COMPONENTS },
  ).nodes;

const gatewayOf = (design: Design, rps: number): NodeState => {
  const gateway = solveNodes(design, rps)["gateway"];
  if (!gateway) throw new Error("the solve has no gateway");
  return gateway;
};

const BASE_ERROR_RATE = 0.0002;

describe("a node that states a rate limit", () => {
  it("changes nothing below its limit but the limit it reports", () => {
    const { gateway, ...rest } = solveNodes(chain({ rateLimitRps: 100 }), 80);
    const { gateway: unlimited, ...unlimitedRest } = solveNodes(chain(), 80);
    const { rateLimit, ...gatewayFigures } = gateway ?? unlimited ?? ({} as NodeState);

    expect(rateLimit).toEqual({ limitRps: 100, conformingRps: 80 });
    expect(gatewayFigures).toEqual(unlimited);
    expect(rest).toEqual(unlimitedRest);
  });

  it("reports no one total for a limit per request class", () => {
    const gateway = gatewayOf(chain({ rateLimitRps: { byRequestClass: { checkout: 10 } } }), 100);
    expect(gateway.rateLimit).toEqual({ conformingRps: 90 });
  });

  it("serves its limit and refuses the rest", () => {
    const gateway = gatewayOf(chain({ rateLimitRps: 100 }), 150);

    expect(gateway.throughputRps).toBeCloseTo(100, 6);
    expect(gateway.errorBreakdown?.nodeErrorRate).toBeCloseTo(
      1 - (100 / 150) * (1 - BASE_ERROR_RATE),
      6,
    );
    expect(gateway.status).toBe("limited");
  });

  it("adds no wait: the requests it admits wait as they would at its limit with no limit", () => {
    const limited = solveNodes(chain({ rateLimitRps: 100 }), 150);
    const atLimit = solveNodes(chain(), 100);

    expect(limited["gateway"]?.latencyP50Ms).toBeCloseTo(atLimit["gateway"]?.latencyP50Ms ?? 0, 9);
    expect(limited["gateway"]?.latencyP99Ms).toBeCloseTo(atLimit["gateway"]?.latencyP99Ms ?? 0, 9);
    expect(limited["api"]?.offeredRps).toBeCloseTo(atLimit["api"]?.offeredRps ?? 0, 6);
  });

  it("is busy with what it admits, and its working says so", () => {
    const gateway = gatewayOf(chain({ rateLimitRps: 100 }), 150);
    const labels = (gateway.derivation?.terms ?? []).map((term) => term.label);

    expect(gateway.utilisation).toBeCloseTo(100 / 15000, 9);
    expect(gateway.derivation?.equation).toContain("conforming");
    expect(labels).toEqual(expect.arrayContaining(["offered", "conforming"]));
  });

  it("limits only the request classes that a limit for each class names", () => {
    const gateway = gatewayOf(chain({ rateLimitRps: { byRequestClass: { checkout: 10 } } }), 100);

    expect(gateway.byRequestClass?.["checkout"]?.throughputRps).toBeCloseTo(10, 6);
    expect(gateway.byRequestClass?.["browsing"]?.throughputRps).toBeCloseTo(80, 6);
    expect(gateway.status).toBe("limited");
  });

  it("is saturated, not limited, where its fleet is full behind the limit", () => {
    expect(gatewayOf(chain({ rateLimitRps: 20000 }), 30000).status).toBe("saturated");
  });
});

describe("a third-party API", () => {
  const provider = (rateLimitRps?: number): Design => ({
    title: "Provider",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 4 },
      {
        id: "provider",
        componentId: "external-api",
        replicas: 1,
        ...(rateLimitRps === undefined ? {} : { rateLimitRps }),
      },
    ],
    edges: [
      { id: "in", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
      { id: "pay", from: { nodeId: "api" }, to: { nodeId: "provider" }, mode: "sync", fanout: 1 },
    ],
  });

  it("has no limit of its own until the design states one", () => {
    const state = solveNodes(provider(), 1000)["provider"];
    expect(state?.throughputRps).toBeCloseTo(1000, 6);
    expect(state?.status).toBe("healthy");
  });

  it("refuses above the limit that the design states, and is never saturated", () => {
    const state = solveNodes(provider(100), 150)["provider"];
    expect(state?.throughputRps).toBeCloseTo(100, 6);
    expect(state?.status).toBe("limited");
  });
});
