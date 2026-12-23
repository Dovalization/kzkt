import { buildComponentRegistry, buildRuleRegistry } from "kzkt/registry/loader";
import { buildRuleContext } from "kzkt/simulation/rules/context";
import { collectFindings } from "kzkt/simulation/rules/findings-pipeline";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { benchWorkload } from "../bench/designs";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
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
    const { rateLimit, byRequestClass, ...gatewayFigures } =
      gateway ?? unlimited ?? ({} as NodeState);
    const conformingByRequestClass = Object.fromEntries(
      Object.entries(byRequestClass ?? {}).map(([requestClassId, figures]) => [
        requestClassId,
        figures.conformingRps,
      ]),
    );
    const figuresByRequestClass = Object.fromEntries(
      Object.entries(byRequestClass ?? {}).map(
        ([requestClassId, { conformingRps: _, ...figures }]) => [requestClassId, figures],
      ),
    );

    expect(rateLimit).toEqual({ limitRps: 100, conformingRps: 80 });
    expect(conformingByRequestClass).toEqual({ browsing: 64, checkout: 16 });
    expect({ ...gatewayFigures, byRequestClass: figuresByRequestClass }).toEqual(unlimited);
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

describe("a limit for each request class puts its refusals on the class it limits", () => {
  const limitedCheckout = { rateLimitRps: { byRequestClass: { checkout: 10 } } };
  const withEntry = (gateway: Partial<NodeInstance>, entry: Partial<Edge>): Design => {
    const base = chain(gateway);
    return {
      ...base,
      edges: base.edges.map((each) => (each.id === "in" ? { ...each, ...entry } : each)),
    };
  };
  const classOf = (node: NodeState, requestClassId: string) => {
    const figures = node.byRequestClass?.[requestClassId];
    if (!figures) throw new Error(`the gateway has no figures for ${requestClassId}`);
    return figures;
  };

  it("fails half of checkout at 10 of 20, and no browsing request", () => {
    const limited = gatewayOf(chain(limitedCheckout), 100);
    const unlimited = gatewayOf(chain(), 100);
    const unlimitedCheckoutError = classOf(unlimited, "checkout").errorRate;

    expect(classOf(limited, "checkout").errorRate).toBeCloseTo(
      1 - 0.5 * (1 - unlimitedCheckoutError),
      6,
    );
    expect(classOf(limited, "browsing").errorRate).toBeCloseTo(
      classOf(unlimited, "browsing").errorRate,
      9,
    );
  });

  it("retries no browsing request, because it refused none", () => {
    const retried = { retry: { attempts: 2 }, timeoutMs: 3000 };
    const limited = gatewayOf(withEntry(limitedCheckout, retried), 100);
    const unlimited = gatewayOf(withEntry({}, retried), 100);

    expect(classOf(limited, "browsing").offeredRps).toBeCloseTo(
      classOf(unlimited, "browsing").offeredRps,
      9,
    );
    expect(classOf(limited, "checkout").offeredRps).toBeGreaterThan(25);
  });

  it("retries on a browsing-only edge as if there were no limit, and the rule still finds the checkout edge", () => {
    const rules = buildRuleRegistry();
    const retried = { retry: { attempts: 3 }, timeoutMs: 3000 };
    const split = (gateway: Partial<NodeInstance>, browse: Partial<Edge>, buy: Partial<Edge>) => {
      const base = chain(gateway);
      const toGateway = {
        from: { nodeId: "client" },
        to: { nodeId: "gateway" },
        mode: "sync" as const,
        fanout: 1,
      };
      const design: Design = {
        ...base,
        edges: [
          { id: "browse", ...toGateway, carries: ["browsing"], ...browse },
          { id: "buy", ...toGateway, carries: ["checkout"], ...buy },
          ...base.edges.filter((each) => each.id !== "in"),
        ],
      };
      const solution = solve(
        { design, workload: workload(100), registryVersion: "rate-limit" },
        { components: COMPONENTS },
      );
      const findings = collectFindings(
        rules,
        buildRuleContext(design, solution, COMPONENTS, workload(100)),
      );
      return { solution, findings };
    };

    const browseAmplification = (gateway: Partial<NodeInstance>) =>
      split(gateway, retried, {}).solution.edges["browse"]?.amplification;
    const retryFindingSubjects = split(limitedCheckout, {}, retried)
      .findings.filter((finding) => finding.ruleId === "retry.into-rate-limit")
      .flatMap((finding) => finding.subjects.map((subject) => subject.id));

    expect(browseAmplification(limitedCheckout)).toBe(browseAmplification({}));
    expect(retryFindingSubjects).toEqual(["buy"]);

    const bothRetried = split(limitedCheckout, retried, retried);
    const bothRetriedSubjects = bothRetried.findings
      .filter((finding) => finding.ruleId === "retry.into-rate-limit")
      .flatMap((finding) => finding.subjects.map((subject) => subject.id));

    expect(bothRetried.solution.edges["browse"]?.amplification).toBeGreaterThan(1);
    expect(bothRetriedSubjects).toEqual(["buy"]);
  });
});

describe("a retry on one edge into a limit for each request class", () => {
  const rules = buildRuleRegistry();
  const findRetryIntoLimit = (retriedRequestClassId: string) => {
    const design: Design = {
      ...chain({ rateLimitRps: { byRequestClass: { checkout: 10 } } }),
    };
    const retried: Design = {
      ...design,
      edges: design.edges.map((each) =>
        each.id === "in"
          ? {
              ...each,
              timeoutMs: 3000,
              retry: { byRequestClass: { [retriedRequestClassId]: { attempts: 3 } } },
            }
          : each,
      ),
    };
    const solution = solve(
      { design: retried, workload: workload(100), registryVersion: "rate-limit" },
      { components: COMPONENTS },
    );
    return collectFindings(rules, buildRuleContext(retried, solution, COMPONENTS, workload(100)))
      .filter((finding) => finding.ruleId === "retry.into-rate-limit")
      .flatMap((finding) => finding.subjects.map((subject) => subject.id));
  };

  it("stays quiet where the edge retries only a class that the limit lets through", () => {
    expect(findRetryIntoLimit("browsing")).toEqual([]);
  });

  it("names the edge where it retries the class that the limit refuses", () => {
    expect(findRetryIntoLimit("checkout")).toEqual(["in"]);
  });
});

describe("an autoscaled fleet behind a rate limit", () => {
  const solveBehindLimit = (server: Partial<NodeInstance>, rps: number) => {
    const design: Design = {
      title: "Autoscaled behind a limit",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1, ...server },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      edges: [
        { id: "in", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
        {
          id: "query",
          from: { nodeId: "api" },
          to: { nodeId: "db" },
          mode: "sync",
          fanout: 1,
          timeoutMs: 800,
        },
      ],
    };
    const { api, db } = solveNodes(design, rps);
    if (!api || !db) throw new Error("the solve has no api or no db");
    return { api, db };
  };

  it("is sized on what the limit lets in, so a refused request buys no machine", () => {
    const autoscale = { autoscale: { maxReplicas: 20 } };
    const limited = solveBehindLimit({ ...autoscale, rateLimitRps: 4000 }, 100_000);
    const admittedOnly = solveBehindLimit(autoscale, 4000);

    expect(limited.api.replicas).toBe(admittedOnly.api.replicas);
    expect(limited.api.replicas).toBeLessThan(20);
    expect(limited.api.costUnits).toBe(admittedOnly.api.costUnits);
    expect(limited.api.utilisation).toBeCloseTo(admittedOnly.api.utilisation, 9);
    expect(limited.api.throughputRps).toBeCloseTo(admittedOnly.api.throughputRps, 6);
    expect(limited.api.latencyP99Ms).toBeCloseTo(admittedOnly.api.latencyP99Ms, 6);
    expect(limited.db).toEqual(admittedOnly.db);
  });
});

describe("a limited, autoscaled node solves as a fixed fleet of the size its scaler chose", () => {
  const solveDesign = (design: Design, workload: WorkloadInput, trafficFactor = 1) =>
    solve(
      { design, workload, registryVersion: "rate-limit", trafficFactor },
      { components: COMPONENTS },
    );
  const withFixedFleet = (design: Design, nodeId: string, replicas: number): Design => ({
    ...design,
    nodes: design.nodes.map((node) => {
      if (node.id !== nodeId) return node;
      const { autoscale: _autoscale, ...fixed } = node;
      return { ...fixed, replicas };
    }),
  });
  const expectSolvesAsItsFleet = (
    design: Design,
    workload: WorkloadInput,
    nodeId: string,
    trafficFactor = 1,
  ) => {
    const scaled = solveDesign(design, workload, trafficFactor);
    const replicas = scaled.nodes[nodeId]?.replicas ?? 0;
    const fixed = solveDesign(withFixedFleet(design, nodeId, replicas), workload, trafficFactor);

    expect(scaled.status).toBe(fixed.status);
    expect(scaled.divergence).toEqual(fixed.divergence);
    expect(scaled.nodes).toEqual(fixed.nodes);
    expect(scaled.edges).toEqual(fixed.edges);
    return scaled;
  };
  const link = (id: string, from: string, to: string, extra: Partial<Edge> = {}): Edge => ({
    id,
    from: { nodeId: from },
    to: { nodeId: to },
    mode: "sync",
    fanout: 1,
    ...extra,
  });
  const sharedStore = (
    store: Partial<NodeInstance> & Pick<NodeInstance, "componentId">,
    threads: [number, number],
    shares: [Edge["trafficShare"], Edge["trafficShare"]],
  ): Design => ({
    title: "Two pooled callers share a limited store",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "a", componentId: "app-server", replicas: 1, params: { concurrency: threads[0] } },
      { id: "b", componentId: "app-server", replicas: 1, params: { concurrency: threads[1] } },
      { id: "db", replicas: 1, ...store },
    ],
    edges: [
      link("to-a", "client", "a", { trafficShare: shares[0] }),
      link("to-b", "client", "b", { trafficShare: shares[1] }),
      link("a-db", "a", "db"),
      link("b-db", "b", "db", { fanout: 2 }),
    ],
  });

  it("names the node that is furthest past the capacity its admitted load buys", () => {
    const runaway: Design = {
      title: "A runaway loop into two capped nodes",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "echo", componentId: "client", replicas: 1 },
        {
          id: "limited",
          componentId: "app-server",
          replicas: 1,
          autoscale: { maxReplicas: 20 },
          rateLimitRps: 4000,
        },
        { id: "plain", componentId: "app-server", replicas: 1 },
      ],
      edges: [
        link("out", "client", "echo", { fanout: 2 }),
        link("back", "echo", "client", { fanout: 2 }),
        link("to-limited", "client", "limited", { fanout: 4 }),
        link("to-plain", "client", "plain"),
      ],
    };
    const solved = expectSolvesAsItsFleet(
      runaway,
      { ...buildDefaultWorkload("client"), rps: 100 },
      "limited",
    );

    expect(solved.divergence?.nodeId).toBe("limited");
  });

  it("keeps the floor of a store that its retries make oscillate", () => {
    const chain: Design = {
      title: "An autoscaled chain with retries into a limited store",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 2, autoscale: { maxReplicas: 16 } },
        {
          id: "db",
          componentId: "sql-store",
          replicas: 1,
          autoscale: { maxReplicas: 8 },
          rateLimitRps: 2800,
        },
      ],
      edges: [
        link("in", "client", "api"),
        link("query", "api", "db", { timeoutMs: 40, retry: { attempts: 3 } }),
      ],
    };
    const solved = solveDesign(chain, benchWorkload, 0.54);

    expect(solved.status).toBe("converged");
    expect(solved.nodes["db"]?.replicas).toBe(2);
    expect(solved.nodes["db"]?.status).toBe("healthy");
  });

  it("shares the wait of a store at its limit between two pooled callers", () => {
    const store = {
      componentId: "sql-store",
      autoscale: { maxReplicas: 3 },
      rateLimitRps: 600,
    };
    expectSolvesAsItsFleet(sharedStore(store, [64, 16], [0.6, 0.4]), benchWorkload, "db", 0.8);
  });

  it("finds the ceiling of a pooled caller on the fleet its store admits", () => {
    const store = { componentId: "app-server", autoscale: { maxReplicas: 12 }, rateLimitRps: 2000 };
    const shares: [Edge["trafficShare"], Edge["trafficShare"]] = [
      { byRequestClass: { default: 0.6 } },
      { byRequestClass: { default: 0.4 } },
    ];
    expectSolvesAsItsFleet(
      sharedStore(store, [256, 32], shares),
      { ...buildDefaultWorkload("client"), rps: 4000 },
      "db",
    );
  });

  it("fills no queue with the requests its limit refuses", () => {
    const shares: [Edge["trafficShare"], Edge["trafficShare"]] = [
      { byRequestClass: { default: 0.6 } },
      { byRequestClass: { default: 0.4 } },
    ];
    const callersOf = (replicaCapacityRps: number) => {
      const store = {
        componentId: "app-server",
        rateLimitRps: 1000,
        params: { replicaCapacityRps },
      };
      const { nodes } = solveDesign(sharedStore(store, [256, 32], shares), {
        ...buildDefaultWorkload("client"),
        rps: 8000,
      });
      return { a: nodes["a"], b: nodes["b"] };
    };
    const filled = callersOf(3000);
    const tooLargeToFill = callersOf(1_000_000);

    (["a", "b"] as const).forEach((caller) => {
      expect(filled[caller]?.throughputRps).toBeCloseTo(
        tooLargeToFill[caller]?.throughputRps ?? 0,
        -1,
      );
      expect(filled[caller]?.errorRate).toBeCloseTo(tooLargeToFill[caller]?.errorRate ?? 0, 2);
    });
  });
});
