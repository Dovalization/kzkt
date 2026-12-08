import { loadComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { describe, expect, it } from "vitest";

import { benchWorkload, fullPoolTree, retriedTree, tree } from "./bench/designs";

import type { Design } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Metamorphic relations on whole solves: a change to the input whose effect on
 * the answer is known without knowing the answer. `MODEL.md` §10.1.
 *
 * Each relation here is true of a real system, not only of intuition. Two that
 * look obvious are left out because they are false: more replicas in the
 * middle of a synchronous tree can raise the error share, because a served
 * call holds the caller's thread longer than a fast refusal does, and more
 * replicas upstream can raise the p99 by moving the bottleneck down. The
 * answered rate can fall as traffic rises too, through wasted work and retries.
 *
 * A relation that the solver breaks today is `it.fails` with its item in
 * `MODEL.md` §8, so the suite flags itself the day the repair lands.
 */

const components = loadComponentRegistry();
const RELATIVE_TOLERANCE = 1e-9;
/** The ceiling search stops within this of its step, which is noise to a relation. */
const MONOTONE_TOLERANCE = 1e-6;

const SHAPES = { tree, retriedTree, fullPoolTree } as const;
const SIZES = [13, 40] as const;
const TRAFFIC_RATIOS = [0.5, 1, 2, 4, 8, 16] as const;

const solveAt = (
  design: Design,
  trafficFactor: number,
  workload: WorkloadInput = benchWorkload,
): SolveResult =>
  solve({ design, workload, registryVersion: "relations", trafficFactor }, { components });

/** The figures of the headline that each relation compares, `costUnits` aside. */
const headline = (result: SolveResult): number[] => [
  result.system.totalRps,
  result.system.errorRate,
  result.system.p50,
  result.system.p95,
  result.system.p99,
];

const expectClose = (actual: number[], expected: number[]): void => {
  actual.forEach((value, index) => {
    const reference = expected[index] ?? Number.NaN;
    expect(Math.abs(value - reference)).toBeLessThanOrEqual(
      RELATIVE_TOLERANCE * Math.max(1, Math.abs(reference)),
    );
  });
};

const isRenamed = (id: string): string => (id === "client" ? id : `renamed-${id}`);

const renamed = (design: Design): Design => ({
  ...design,
  nodes: design.nodes.map((node) => ({ ...node, id: isRenamed(node.id) })),
  edges: design.edges.map((edge) => ({
    ...edge,
    id: `renamed-${edge.id}`,
    from: { ...edge.from, node: isRenamed(edge.from.node) },
    to: { ...edge.to, node: isRenamed(edge.to.node) },
  })),
});

const reordered = (design: Design): Design => ({
  ...design,
  nodes: [...design.nodes].reverse(),
  edges: [...design.edges].reverse(),
});

const laidOut = (design: Design): Design => ({
  ...design,
  layout: Object.fromEntries(
    design.nodes.map((node, index) => [node.id, { x: index * 240, y: (index % 7) * 160 }]),
  ),
});

const withIsolatedNode = (design: Design): Design => ({
  ...design,
  nodes: [...design.nodes, { id: "isolated", component: "storage.sql", replicas: 1 }],
});

/** The read segment as two halves that are the same in each other respect. */
const splitWorkload: WorkloadInput = {
  rps: benchWorkload.rps,
  segments: [
    { id: "reads-a", label: "Reads A", source: "client", kind: "read", rate: { share: 0.35 } },
    { id: "reads-b", label: "Reads B", source: "client", kind: "read", rate: { share: 0.35 } },
    { id: "writes", label: "Writes", source: "client", kind: "write", rate: { share: 0.3 } },
  ],
};

const withSilentSegment: WorkloadInput = {
  ...benchWorkload,
  segments: [
    ...benchWorkload.segments,
    { id: "silent", label: "Silent", source: "client", kind: "read", rate: { share: 0 } },
  ],
};

const cases = Object.entries(SHAPES).flatMap(([shape, make]) =>
  SIZES.map((size) => ({ name: `${shape} of ${String(size)}`, design: make(size) })),
);

describe("a change that names nothing new changes no figure", () => {
  describe.each(cases)("$name", ({ design }) => {
    it.each([1, 4])("at %s×, for new ids", (trafficFactor) => {
      const base = solveAt(design, trafficFactor);
      const other = solveAt(renamed(design), trafficFactor);

      expectClose(headline(other), headline(base));
      design.nodes.forEach((node) => {
        const before = base.nodes[node.id];
        const after = other.nodes[isRenamed(node.id)];
        expectClose([after?.servedRps ?? Number.NaN], [before?.servedRps ?? Number.NaN]);
      });
    });

    it.each([1, 4])("at %s×, for another order of nodes and edges", (trafficFactor) => {
      expectClose(
        headline(solveAt(reordered(design), trafficFactor)),
        headline(solveAt(design, trafficFactor)),
      );
    });

    it.each([1, 4])("at %s×, for a layout", (trafficFactor) => {
      expectClose(
        headline(solveAt(laidOut(design), trafficFactor)),
        headline(solveAt(design, trafficFactor)),
      );
    });

    it.each([1, 4])("at %s×, for a node that nothing calls", (trafficFactor) => {
      expectClose(
        headline(solveAt(withIsolatedNode(design), trafficFactor)),
        headline(solveAt(design, trafficFactor)),
      );
    });

    it.each([1, 4])("at %s×, for a segment split into two equal halves", (trafficFactor) => {
      expectClose(
        headline(solveAt(design, trafficFactor, splitWorkload)),
        headline(solveAt(design, trafficFactor)),
      );
    });

    it.each([1, 4])("at %s×, for a segment with no traffic", (trafficFactor) => {
      expectClose(
        headline(solveAt(design, trafficFactor, withSilentSegment)),
        headline(solveAt(design, trafficFactor)),
      );
    });
  });
});

/** Each step up the ladder whose figure falls by more than the tolerance. */
const fallsAcross = (
  design: Design,
  read: (result: SolveResult) => number,
  trafficRatios: readonly number[] = TRAFFIC_RATIOS,
): string[] => {
  const figures = trafficRatios.map((trafficFactor) => read(solveAt(design, trafficFactor)));
  return figures.slice(1).flatMap((figure, index) => {
    const previous = figures[index] ?? Number.NaN;
    const isFall = figure < previous - MONOTONE_TOLERANCE * Math.max(1, Math.abs(previous));
    return isFall
      ? [`${String(trafficRatios[index])}× → ${String(trafficRatios[index + 1])}×`]
      : [];
  });
};

describe("more traffic never lowers the error share or the latency", () => {
  describe.each(cases)("$name", ({ design }) => {
    it("for the error share", () => {
      expect(fallsAcross(design, (result) => result.system.errorRate)).toEqual([]);
    });

    it("for the p50", () => {
      expect(fallsAcross(design, (result) => result.system.p50)).toEqual([]);
    });

    it("for the p99", () => {
      expect(fallsAcross(design, (result) => result.system.p99)).toEqual([]);
    });
  });
});

/** One App Server with 4 threads and a mean service time of 30 ms: item 24 of §8. */
const NARROW_SERVICE_SIGMA = Math.sqrt(Math.log(1 + 0.6 ** 2));
const NARROW_P50_MS = 30 / Math.exp(NARROW_SERVICE_SIGMA ** 2 / 2);
const NARROW_RATE_RPS = 4000 / 30;

const narrowPool: Design = {
  schema: "sdc/design@1",
  title: "A narrow pool",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    {
      id: "app",
      component: "compute.app_server",
      replicas: 1,
      params: {
        serviceTimeP50Ms: NARROW_P50_MS,
        serviceTimeP99Ms: NARROW_P50_MS * Math.exp(2.3263478740408408 * NARROW_SERVICE_SIGMA),
        concurrency: 4,
        rpsPerReplica: NARROW_RATE_RPS,
      },
    },
  ],
  edges: [{ id: "in", from: { node: "client" }, to: { node: "app" }, mode: "sync", fanout: 1 }],
};

const narrowWorkload: WorkloadInput = {
  rps: NARROW_RATE_RPS,
  segments: [{ id: "all", label: "All", source: "client", kind: "read", rate: { share: 1 } }],
};

const NARROW_RATIOS = [0.5, 0.75, 0.9, 1, 1.2] as const;

const narrowFallsAcross = (read: (result: SolveResult) => number): string[] => {
  const figures = NARROW_RATIOS.map((trafficFactor) =>
    read(solveAt(narrowPool, trafficFactor, narrowWorkload)),
  );
  return figures.slice(1).flatMap((figure, index) => {
    const previous = figures[index] ?? Number.NaN;
    return figure < previous - MONOTONE_TOLERANCE * Math.max(1, previous)
      ? [`${String(NARROW_RATIOS[index])}× → ${String(NARROW_RATIOS[index + 1])}×`]
      : [];
  });
};

describe("a pool with no more threads than servers (item 24 of MODEL.md §8)", () => {
  it.fails("never lowers the error share as traffic rises", () => {
    expect(narrowFallsAcross((result) => result.system.errorRate)).toEqual([]);
  });

  it.fails("never lowers the p50 as traffic rises", () => {
    expect(narrowFallsAcross((result) => result.system.p50)).toEqual([]);
  });

  it("breaks each relation between 0.9× and 1×, where item 24 says", () => {
    expect(narrowFallsAcross((result) => result.system.errorRate)).toEqual(["0.9× → 1×"]);
    expect(narrowFallsAcross((result) => result.system.p50)).toEqual(["0.9× → 1×"]);
  });
});
