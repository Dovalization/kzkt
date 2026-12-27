import { readLastIterations } from "kzkt/simulation/solver/last-iterations";
import { describeFix, describeMovement } from "kzkt/simulation/solver/last-iterations-words";
import { describe, expect, it } from "vitest";

import type { Edge } from "kzkt/design/design";
import type { IterationRecord } from "kzkt/simulation/solver/graph";
import type { StallDesign, StallReading } from "kzkt/simulation/solver/last-iterations";

interface NodeIteration {
  rps: number;
  askedRps?: number;
  p50Ms?: number;
  p99Ms?: number;
  errorRate?: number;
  replicas?: number;
}

const ITERATION_COUNT = 16;
const NAMES: Record<string, string> = {
  edge: "Edge",
  api: "Orders",
  store: "Records",
  cart: "Cart",
  stock: "Stock",
};
const nameOf = (nodeId: string): string => NAMES[nodeId] ?? nodeId;

const byNode = (
  nodes: Record<string, NodeIteration>,
  read: (node: NodeIteration) => number | undefined,
): Map<string, Map<string, number>> =>
  new Map(
    Object.entries(nodes).flatMap(([nodeId, node]) => {
      const value = read(node);
      return value === undefined ? [] : [[nodeId, new Map([["default", value]])]];
    }),
  );

const toIteration = (nodes: Record<string, NodeIteration>): IterationRecord => ({
  offered: byNode(nodes, (node) => node.rps),
  undamped: byNode(nodes, (node) => node.askedRps ?? node.rps),
  facts: {
    latencyByNodeRequestClass: byNode(nodes, (node) => node.p99Ms ?? 10),
    latencySplitByNodeRequestClass: new Map(),
    latencyP50ByNodeRequestClass: byNode(nodes, (node) => node.p50Ms ?? 5),
    errorRateByNodeRequestClass: byNode(nodes, (node) => node.errorRate ?? 0),
    errorBreakdownByNodeRequestClass: new Map(),
    cycleNodeIds: [],
    fullPoolNodeIds: [],
    cycleSeeds: new Map(),
  },
  replicas: new Map(
    Object.entries(nodes).flatMap(([nodeId, node]) =>
      node.replicas === undefined ? [] : [[nodeId, node.replicas]],
    ),
  ),
});

const iterationsOf = (
  atRound: (index: number) => Record<string, NodeIteration>,
): IterationRecord[] =>
  Array.from({ length: ITERATION_COUNT }, (_, index) => toIteration(atRound(index)));

const edgeOf = (id: string, from: string, to: string, isRetried = false): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...(isRetried && { retry: { attempts: 3 } }),
});

const designOf = (nodeIds: readonly string[], edges: readonly Edge[] = []): StallDesign => ({
  nodeIds,
  edges,
  clientNodeIds: new Set(["edge"]),
});

const alternate = (index: number, low: number, high: number): number =>
  index % 2 === 0 ? low : high;

describe("the last iterations of a solve that stops at the iteration cap", () => {
  it("are close where every figure moves by 1% or less and the next iteration asks for no more", () => {
    const reading = readLastIterations(
      iterationsOf((index) => ({ edge: { rps: 1000 + index * 0.5 }, api: { rps: 500 } })),
      designOf(["edge", "api"]),
    );

    expect(reading.isClose).toBe(true);
  });

  it("are not close where the next iteration asks for 2% more, even with every load still", () => {
    const reading = readLastIterations(
      iterationsOf(() => ({ edge: { rps: 1000, askedRps: 1020 } })),
      designOf(["edge"]),
    );

    expect(reading.isClose).toBe(false);
  });

  it("name two values where each iteration repeats the one two before it", () => {
    const reading = readLastIterations(
      iterationsOf((index) => ({ edge: { rps: alternate(index, 900, 1400) } })),
      designOf(["edge"]),
    );

    expect(reading).toMatchObject({
      isClose: false,
      movement: { kind: "load-jumps", nodeId: "edge", lowestRps: 900, highestRps: 1400 },
    });
  });

  it("name the latency where no load moves by 1% and a latency does", () => {
    const reading = readLastIterations(
      iterationsOf((index) => ({ edge: { rps: 1000, p50Ms: alternate(index, 12, 14) } })),
      designOf(["edge"]),
    );

    expect(reading.movement).toMatchObject({
      kind: "latency",
      quantile: "p50",
      lowestMs: 12,
      highestMs: 14,
    });
    expect(reading.cause).toEqual({ kind: "most-moving", nodeId: "edge", figure: "p50" });
  });

  it("name the errors where neither a load nor a latency moves by 1%", () => {
    const reading = readLastIterations(
      iterationsOf((index) => ({ edge: { rps: 1000, errorRate: alternate(index, 0.02, 0.04) } })),
      designOf(["edge"]),
    );

    expect(reading.movement).toMatchObject({
      kind: "errors",
      lowestErrorShare: 0.02,
      highestErrorShare: 0.04,
    });
  });

  it("give the answered share of the clients only where it moves by 1 point or more", () => {
    const moving = readLastIterations(
      iterationsOf((index) => ({
        edge: { rps: alternate(index, 900, 1400), errorRate: alternate(index, 0.28, 0.53) },
      })),
      designOf(["edge"]),
    );
    const still = readLastIterations(
      iterationsOf((index) => ({ edge: { rps: alternate(index, 900, 1400), errorRate: 0.1 } })),
      designOf(["edge"]),
    );

    expect(moving.answeredShare?.lowestShare).toBeCloseTo(0.47, 9);
    expect(moving.answeredShare?.highestShare).toBeCloseTo(0.72, 9);
    expect(still.answeredShare).toBeUndefined();
  });

  it("find a scaler first, then a retried call into a node that refuses, then a loop", () => {
    const scaling = (index: number) => ({
      edge: { rps: 100 },
      cart: { rps: alternate(index, 900, 1400), replicas: alternate(index, 2, 3) },
      stock: { rps: alternate(index, 900, 1400) },
    });
    const loop = [edgeOf("e1", "cart", "stock"), edgeOf("e2", "stock", "cart")];
    const retried = edgeOf("e3", "api", "store", true);
    const refusing = (index: number) => ({
      ...scaling(index),
      cart: { rps: alternate(index, 900, 1400) },
      api: { rps: alternate(index, 900, 1400) },
      store: { rps: 600, errorRate: 0.3 },
    });

    const withScaler = readLastIterations(
      iterationsOf(scaling),
      designOf(["edge", "cart", "stock"], loop),
    );
    const withRetry = readLastIterations(
      iterationsOf(refusing),
      designOf(["edge", "cart", "stock", "api", "store"], [...loop, retried]),
    );
    const withLoop = readLastIterations(
      iterationsOf((index) => ({ ...scaling(index), cart: { rps: alternate(index, 900, 1400) } })),
      designOf(["edge", "cart", "stock"], loop),
    );

    expect(withScaler.cause).toEqual({ kind: "scaler", nodeId: "cart" });
    expect(withRetry.cause).toEqual({
      kind: "retried-into-refusing",
      callerId: "api",
      targetId: "store",
    });
    expect(withLoop.cause).toEqual({ kind: "loop", nodeIds: ["cart", "stock"] });
  });
});

const readingOf = (over: Partial<StallReading>): StallReading => ({
  isClose: false,
  movement: { kind: "load-moves", nodeId: "edge", lowestRps: 900, highestRps: 1400 },
  answeredShare: { lowestShare: 0.47, highestShare: 0.72 },
  cause: undefined,
  ...over,
});

describe("the words of figures that keep moving", () => {
  it("say where the load still moved, and the share of requests served", () => {
    expect(describeMovement(readingOf({}), nameOf)).toBe(
      "Edge still moved between 900 and 1,400 requests per second at the end. Between 47% and 72% of requests are served.",
    );
  });

  it("say that the load jumps between two values", () => {
    const reading = readingOf({
      movement: { kind: "load-jumps", nodeId: "edge", lowestRps: 25_387, highestRps: 26_031 },
      answeredShare: undefined,
    });

    expect(describeMovement(reading, nameOf)).toBe(
      "Edge jumps between 25,387 and 26,031 requests per second.",
    );
  });

  it("name the latency or the errors where that is what moved", () => {
    const latency = readingOf({
      movement: { kind: "latency", nodeId: "edge", quantile: "p50", lowestMs: 12, highestMs: 14 },
      answeredShare: undefined,
    });
    const errors = readingOf({
      movement: { kind: "errors", nodeId: "edge", lowestErrorShare: 0.02, highestErrorShare: 0.04 },
      answeredShare: undefined,
    });

    expect(describeMovement(latency, nameOf)).toBe(
      "The p50 latency of Edge still moved between 12 ms and 14 ms at the end.",
    );
    expect(describeMovement(errors, nameOf)).toBe(
      "Edge still failed between 2% and 4% of its requests at the end.",
    );
  });

  it("print one more digit where two figures would print as the same number", () => {
    const reading = readingOf({
      movement: { kind: "load-moves", nodeId: "edge", lowestRps: 25_387.2, highestRps: 25_387.4 },
      answeredShare: { lowestShare: 0.4712, highestShare: 0.4748 },
    });

    expect(describeMovement(reading, nameOf)).toBe(
      "Edge still moved between 25,387.2 and 25,387.4 requests per second at the end. Between 47.1% and 47.5% of requests are served.",
    );
  });

  it("give the fix for each cause, with the names of the design", () => {
    expect(describeFix({ kind: "scaler", nodeId: "edge" }, nameOf)).toBe(
      "Edge keeps adding and removing replicas. Give it a fixed number of replicas, and see if the figures settle.",
    );
    expect(
      describeFix({ kind: "retried-into-refusing", callerId: "api", targetId: "store" }, nameOf),
    ).toBe(
      "Orders calls Records again while Records refuses calls. Give Records more capacity, or let Orders try fewer times.",
    );
    expect(describeFix({ kind: "loop", nodeIds: ["cart", "stock"] }, nameOf)).toBe(
      "Cart and Stock call each other. Remove one of these calls, or limit the rate of one of them.",
    );
    expect(describeFix({ kind: "loop", nodeIds: ["cart"] }, nameOf)).toBe(
      "Cart calls itself. Remove this call, or limit its rate.",
    );
    expect(describeFix({ kind: "most-moving", nodeId: "edge", figure: "load" }, nameOf)).toBe(
      "Start with Edge, because its load moves the most. Give it more capacity, or lower the traffic.",
    );
    expect(describeFix({ kind: "most-moving", nodeId: "edge", figure: "errors" }, nameOf)).toBe(
      "Start with Edge, because its errors move the most. Give it more capacity, or lower the traffic.",
    );
  });
});
