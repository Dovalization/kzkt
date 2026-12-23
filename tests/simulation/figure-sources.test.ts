import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { findErrorSources, findWaitSources } from "kzkt/simulation/figure-sources";
import { solve } from "kzkt/simulation/solver";
import { combineErrorRates } from "kzkt/simulation/solver/edge";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";

const components = buildComponentRegistry();
const scenarios = buildScenarioRegistry();

const inputOf = (scenarioId: string, trafficFactor: number): SolveInput => {
  const scenario = scenarios.get(scenarioId);
  if (!scenario) throw new Error(`the corpus should carry ${scenarioId}`);
  return {
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
    registryVersion: "test",
    trafficFactor,
  };
};

const solveStarter = (scenarioId: string, trafficFactor: number) => {
  const input = inputOf(scenarioId, trafficFactor);
  return { input, result: solve(input, { components }) };
};

const EDGE_VARIANTS: [string, Partial<Edge>][] = [
  ["as the starter has it", {}],
  ["with a timeout", { timeoutMs: 250 }],
  ["with a fallback", { fallback: "stale-cache" }],
  ["with a fan-out", { fanout: 3 }],
  ["with a breaker that is open for some calls", { circuitBreaker: { openShare: 0.2 } }],
  ["with a breaker that is always open", { circuitBreaker: { openShare: 1 } }],
  ["with a share and part of a call", { trafficShare: 0.4, fanout: 2.5 }],
];

describe("the errors that a node inherits, by the node that it calls", () => {
  it.each(EDGE_VARIANTS)("make up the figure of the solver, %s", (_name, patch) => {
    [...scenarios.keys()].forEach((scenarioId) => {
      [1, 4, 8].forEach((trafficFactor) => {
        const starter = inputOf(scenarioId, trafficFactor);
        const design: Design = {
          ...starter.design,
          edges: starter.design.edges.map((edge, index) =>
            index % 2 === 1 ? { ...edge, ...patch } : edge,
          ),
        };
        const input = { ...starter, design };
        const result = solve(input, { components });
        if (result.status !== "converged") return;

        design.nodes.forEach((node) => {
          const state = result.nodes[node.id];
          const inherited = state?.errorBreakdown?.inheritedErrorRate ?? 0;
          const rates = findErrorSources(node.id, input, result).calls.map(
            (call) => call.errorRate,
          );
          const hasOneClass = Object.keys(state?.byRequestClass ?? {}).length <= 1;

          // Over several classes the combination does not distribute, so the figure is in between.
          if (rates.length <= 1 || hasOneClass) {
            expect(combineErrorRates(...rates)).toBeCloseTo(inherited, 10);
          } else {
            const sum = rates.reduce((total, rate) => total + rate, 0);
            expect(inherited).toBeGreaterThanOrEqual(Math.max(...rates) - 1e-10);
            expect(inherited).toBeLessThanOrEqual(sum + 1e-10);
          }
        });
      });
    });
  });

  it("leaves out a call that nobody waits on", () => {
    const { input, result } = solveStarter("timeline.fan-out", 4);

    expect(result.edges["fanout-delivery"]?.errorRate).toBeGreaterThan(0.3);
    expect(findErrorSources("fanout", input, result).calls).toEqual([]);
  });
});

/** A caller of three nodes that fail at the given rates, with an error rate of its own. */
const solvedWith = (nodeErrorRate: number, callErrorRates: number[]) => {
  const edges = callErrorRates.map((_rate, index): Edge => ({
    id: `edge-${String(index)}`,
    from: { nodeId: "caller" },
    to: { nodeId: `target-${String(index)}` },
    mode: "sync",
    fanout: 1,
  }));
  const input = {
    design: { title: "Three calls", nodes: [], edges },
    workload: { sourceNodeId: "client", rps: 100, requestClasses: [] },
  } as unknown as SolveInput;
  const solved = {
    nodes: {
      caller: {
        offeredRps: 100,
        byRequestClass: { all: { offeredRps: 100, throughputRps: 100, errorRate: 0 } },
        errorBreakdown: {
          nodeErrorRate: nodeErrorRate,
          inheritedErrorRate: 0,
          breakerRejectedRate: 0,
        },
      },
    },
    edges: Object.fromEntries(
      callErrorRates.map((errorRate, index) => [
        `edge-${String(index)}`,
        { callerWaitMs: { p50: 1, p99: 1 }, byRequestClass: { all: { errorRate } } },
      ]),
    ),
  } as unknown as SolveResult;
  return findErrorSources("caller", input, solved);
};

describe("the main source of the errors", () => {
  it("is the node itself, or one call, from half of all the errors", () => {
    expect(solvedWith(0.3, [0.2]).main).toEqual({ kind: "own" });
    expect(solvedWith(0.1, [0.2]).main).toEqual({ kind: "call", nodeId: "target-0" });
    expect(solvedWith(0, [0.02, 0.01, 0.01]).main).toEqual({ kind: "call", nodeId: "target-0" });
  });

  it("is several when no source has half, and counts those of a tenth or more", () => {
    expect(solvedWith(0.01, [0.1, 0.095]).main).toEqual({
      kind: "several",
      callCount: 2,
      isOwnOneOfThem: false,
    });
    expect(solvedWith(0.04, [0.04, 0.03]).main).toEqual({
      kind: "several",
      callCount: 2,
      isOwnOneOfThem: true,
    });
  });

  it("is absent for a node with no errors", () => {
    expect(solvedWith(0, [0, 0])).toEqual({ nodeErrorRate: 0, calls: [], main: undefined });
  });

  it("adds two calls to one node together", () => {
    const { input, result } = solveStarter("ingest.write-path", 4);
    const [first] = input.design.edges.filter((edge) => edge.id === "ingest-events");
    if (!first) throw new Error("the starter should carry ingest-events");
    const twice: SolveInput = {
      ...input,
      design: { ...input.design, edges: [...input.design.edges, { ...first, id: "again" }] },
    };
    const solvedTwice = solve(twice, { components });

    expect(findErrorSources("ingest", input, result).calls).toHaveLength(1);
    expect(findErrorSources("ingest", twice, solvedTwice).calls).toHaveLength(1);
  });
});

describe("what makes a p99 long", () => {
  it("names the call with the longest wait, not the first one that sets a class's wait", () => {
    const { input, result } = solveStarter("checkout.fan-out", 8);
    const flagged = input.design.edges.filter(
      (edge) => edge.from.nodeId === "orders" && result.edges[edge.id]?.setsCallerWait?.p99,
    );
    expect(flagged.map((edge) => edge.id)).toEqual(["orders-history", "orders-ledger"]);

    const sources = findWaitSources("orders", input.design, result);
    expect(sources.slowestCall?.nodeId).toBe("ledger");
    expect(sources).toMatchObject({ isQueueASource: true, isCallASource: true });
  });

  it("is nothing when the node waits on a healthy one, however long", () => {
    const { input, result } = solveStarter("checkout.fan-out", 1);
    const sources = findWaitSources("orders", input.design, result);

    expect(sources.slowestCall?.nodeId).toBe("ledger");
    expect(sources).toMatchObject({ isQueueASource: false, isCallASource: false });
  });

  it("leaves out a queue under a tenth of the p99", () => {
    const { input, result } = solveStarter("ingest.write-path", 4);
    const split = result.nodes.ingest?.latencyP99BreakdownMs;

    expect(split?.queueingMs).toBeGreaterThan(1);
    expect(findWaitSources("ingest", input.design, result)).toMatchObject({
      isQueueASource: false,
      isCallASource: true,
    });
  });
});
