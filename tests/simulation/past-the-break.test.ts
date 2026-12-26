import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { findPastBreak, toPastBreakFigure, toPastBreakShare } from "kzkt/simulation/past-the-break";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import type { Edge } from "kzkt/design/design";
import type { LoadStatus, NodeStatus } from "kzkt/primitives";
import type { EdgeState, Finding, NodeState } from "kzkt/simulation/output";

const components = buildComponentRegistry();

const solveStarter = (scenarioId: string, trafficFactor: number) => {
  const scenario = buildScenarioRegistry().get(scenarioId);
  if (!scenario) throw new Error(`No scenario ${scenarioId}`);
  return solve(
    {
      design: buildScenarioStarterDesign(scenario),
      workload: scenario.workload,
      registryVersion: "test",
      trafficFactor,
    },
    { components },
  );
};

const nodeOf = (loadStatus: LoadStatus, status: NodeStatus = loadStatus) =>
  ({ loadStatus, status }) as NodeState;
const edgeStateOf = (amplification = 1, errorRate = 0) =>
  ({ amplification, errorRate }) as EdgeState;
const edgeOf = (id: string, from: string, to: string, mode: Edge["mode"] = "sync"): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode,
  fanout: 1,
});

/** api calls store and waits; api also queues a message for worker. */
const DESIGN_EDGES = [
  edgeOf("client-api", "client", "api"),
  edgeOf("api-store", "api", "store"),
  edgeOf("api-worker", "api", "worker", "async"),
  edgeOf("worker-mail", "worker", "mail"),
];

const findWith = (
  nodes: Record<string, NodeState>,
  edges: Record<string, EdgeState> = {},
  findings: Finding[] = [],
) => findPastBreak({ nodes, edges, designEdges: DESIGN_EDGES, entryNodeIds: ["client"], findings });

const HEALTHY_NODES = {
  client: nodeOf("healthy"),
  api: nodeOf("healthy"),
  store: nodeOf("healthy"),
  worker: nodeOf("healthy"),
  mail: nodeOf("healthy"),
};

describe("which figures are past the break", () => {
  it("leaves every figure exact where nothing refuses, fails or moves", () => {
    const pastBreak = findWith(HEALTHY_NODES);

    expect([...pastBreak.nodeIds, ...pastBreak.rateNodeIds, ...pastBreak.edgeIds]).toEqual([]);
    expect(pastBreak.isSystemPastBreak).toBe(false);
  });

  it("marks a node that refuses, and each node that waits on it through a sync call", () => {
    const pastBreak = findWith({ ...HEALTHY_NODES, store: nodeOf("shedding") });

    expect([...pastBreak.nodeIds].sort()).toEqual(["api", "client", "store"]);
    expect(pastBreak.isSystemPastBreak).toBe(true);
  });

  it("does not mark a node that only queues a message for one that refuses", () => {
    const pastBreak = findWith({ ...HEALTHY_NODES, mail: nodeOf("saturated") });

    expect([...pastBreak.nodeIds].sort()).toEqual(["mail", "worker"]);
    expect(pastBreak.isSystemPastBreak).toBe(false);
  });

  it("marks a node that fails or never settles, and keeps a node that queues exact", () => {
    const failing = findWith({ ...HEALTHY_NODES, worker: nodeOf("healthy", "failing") });
    const unsettled = findWith({ ...HEALTHY_NODES, mail: nodeOf("healthy", "unconverged") });
    const queueing = findWith({ ...HEALTHY_NODES, store: nodeOf("queueing") });

    expect([...failing.nodeIds]).toEqual(["worker"]);
    expect([...unsettled.nodeIds].sort()).toEqual(["mail", "worker"]);
    expect([...queueing.nodeIds]).toEqual([]);
  });

  it("marks the rate after a node that refuses, and of retries that add 1% of calls or more to a node past the break", () => {
    const failingStore = { ...HEALTHY_NODES, store: nodeOf("healthy", "failing") };
    const refusing = findWith({ ...HEALTHY_NODES, api: nodeOf("limited") });
    const retried = findWith(failingStore, { "api-store": edgeStateOf(1.2) });
    const barelyRetried = findWith(failingStore, { "api-store": edgeStateOf(1.001) });
    const retriedWithRoom = findWith(HEALTHY_NODES, { "api-store": edgeStateOf(1.2) });

    expect([...refusing.rateNodeIds].sort()).toEqual(["api", "mail", "store", "worker"]);
    expect([...retried.rateNodeIds]).toEqual(["store"]);
    expect([...retried.rateEdgeIds]).toEqual(["api-store"]);
    expect([...barelyRetried.rateNodeIds]).toEqual([]);
    expect([...retriedWithRoom.rateNodeIds, ...retriedWithRoom.rateEdgeIds]).toEqual([]);
  });

  it("marks an edge to a node past the break, and an edge where 1% of calls fail", () => {
    const pastBreak = findWith(HEALTHY_NODES, { "worker-mail": edgeStateOf(1, 0.01) });

    expect([...pastBreak.edgeIds]).toEqual(["worker-mail"]);
  });

  it("marks every figure where the solve found no final value", () => {
    const pastBreak = findWith(HEALTHY_NODES, { "api-store": edgeStateOf() }, [
      { ruleId: "solve.oscillates" } as Finding,
    ]);

    expect(pastBreak.nodeIds.size).toBe(5);
    expect(pastBreak.rateEdgeIds.size).toBe(1);
    expect(pastBreak.isSystemPastBreak).toBe(true);
  });
});

describe("the flag in a solve", () => {
  it("is absent at today's traffic on the checkout, and on the top bar at 5×", () => {
    const today = solveStarter("checkout.fan-out", 1);
    const atFive = solveStarter("checkout.fan-out", 5);

    expect(Object.values(today.nodes).some((node) => node.isPastBreak)).toBe(false);
    expect(today.system.isPastBreak).toBeUndefined();
    expect(atFive.system.isPastBreak).toBe(true);
    expect(atFive.nodes.ledger?.isPastBreak).toBe(true);
    expect(atFive.nodes.records?.isPastBreak).toBeUndefined();
  });
});

describe("rounding past the break", () => {
  it.each([
    [792, 800],
    [513, 500],
    [1400, 1400],
    [1960, 2000],
    [140, 140],
    [95, 100],
    [0.53, 0.5],
    [246, 250],
    [2380, 2500],
    [3640, 3500],
    [4800, 5000],
  ])("rounds the figure %d to %d", (value, rounded) => {
    expect(toPastBreakFigure(value)).toBe(rounded);
  });

  it.each([
    [0.201, 0.2],
    [0.14, 0.14],
    [0.73, 0.75],
    [0.95, 0.95],
    [0.996, 0.996],
    [0.012, 0.012],
  ])("rounds the error share %d to %d, on its smaller side", (share, rounded) => {
    expect(toPastBreakShare(share)).toBe(rounded);
  });

  it("adds at most 12.5% to a figure", () => {
    const figures = Array.from({ length: 4000 }, (_, index) => 1 + index * 0.0025);
    const errors = figures.map((figure) => Math.abs(toPastBreakFigure(figure) - figure) / figure);

    expect(Math.max(...errors)).toBeLessThanOrEqual(0.125);
  });

  it("leaves no failure and complete failure as they are", () => {
    expect(toPastBreakShare(0)).toBe(0);
    expect(toPastBreakShare(1)).toBe(1);
  });
});
