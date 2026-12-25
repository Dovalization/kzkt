import { fromDesignDocument, toWorkload } from "kzkt/design/format/document";
import { parseDesignText } from "kzkt/design/format/text";
import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { benchWorkload, fullPoolTree, retriedTree, tree } from "../bench/designs";

import type { Design, Edge, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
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

const components = buildComponentRegistry();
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
    from: { ...edge.from, nodeId: isRenamed(edge.from.nodeId) },
    to: { ...edge.to, nodeId: isRenamed(edge.to.nodeId) },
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
  nodes: [...design.nodes, { id: "isolated", componentId: "sql-store", replicas: 1 }],
});

/** The read request class as two halves that are the same in each other respect. */
const splitWorkload: WorkloadInput = {
  rps: benchWorkload.rps,
  requestClasses: [
    {
      id: "reads-a",
      label: "Reads A",
      entryNodeId: "client",
      kind: "read",
      traffic: { share: 0.35 },
    },
    {
      id: "reads-b",
      label: "Reads B",
      entryNodeId: "client",
      kind: "read",
      traffic: { share: 0.35 },
    },
    {
      id: "writes",
      label: "Writes",
      entryNodeId: "client",
      kind: "write",
      traffic: { share: 0.3 },
    },
  ],
};

const withSilentRequestClass: WorkloadInput = {
  ...benchWorkload,
  requestClasses: [
    ...benchWorkload.requestClasses,
    { id: "silent", label: "Silent", entryNodeId: "client", kind: "read", traffic: { share: 0 } },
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
        expectClose([after?.throughputRps ?? Number.NaN], [before?.throughputRps ?? Number.NaN]);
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

    it.each([1, 4])("at %s×, for a request class split into two equal halves", (trafficFactor) => {
      expectClose(
        headline(solveAt(design, trafficFactor, splitWorkload)),
        headline(solveAt(design, trafficFactor)),
      );
    });

    it.each([1, 4])("at %s×, for a request class with no traffic", (trafficFactor) => {
      expectClose(
        headline(solveAt(design, trafficFactor, withSilentRequestClass)),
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

/** A client in front of one App Server, with the fleet either fixed at 3 replicas or autoscaled from 1. */
const appServerFleet = (fleet: Pick<NodeInstance, "replicas" | "autoscale">): Design => ({
  title: "An App Server fleet",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "app", componentId: "app-server", ...fleet },
  ],
  edges: [{ id: "in", from: { nodeId: "client" }, to: { nodeId: "app" }, mode: "sync", fanout: 1 }],
});

const FLEET_WORKLOAD: WorkloadInput = {
  rps: 2000,
  requestClasses: [
    { id: "all", label: "All", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
  ],
};

const FLEET_TRAFFIC_RATIOS = Array.from({ length: 151 }, (_, step) => 0.5 + step * 0.05);

interface FleetReading {
  p50: number;
  replicas: number;
  queueingMs: number;
}

const readFleet = (design: Design): FleetReading[] =>
  FLEET_TRAFFIC_RATIOS.map((trafficFactor) => {
    const result = solveAt(design, trafficFactor, FLEET_WORKLOAD);
    const app = result.nodes["app"];
    return {
      p50: result.system.p50,
      replicas: app?.replicas ?? Number.NaN,
      queueingMs: app?.latencyP99BreakdownMs?.queueingMs ?? Number.NaN,
    };
  });

/** Each step where the p50 falls by more than the tolerance, with what the step did. */
const fleetFalls = (readings: FleetReading[]) =>
  readings.slice(1).flatMap((after, index) => {
    const before = readings[index];
    if (before === undefined) return [];
    const fall = before.p50 - after.p50;
    const isFall = fall > MONOTONE_TOLERANCE * Math.max(1, Math.abs(before.p50));
    return isFall ? [{ fall, addedReplicas: after.replicas - before.replicas, before }] : [];
  });

describe("an autoscaled fleet (MODEL.md §10.3)", () => {
  it("lowers the p50 only at a replica step, and by no more than the queueing wait it removes", () => {
    const falls = fleetFalls(
      readFleet(appServerFleet({ replicas: 1, autoscale: { maxReplicas: 8 } })),
    );

    expect(falls.length).toBeGreaterThan(0);
    falls.forEach(({ fall, addedReplicas, before }) => {
      expect(addedReplicas).toBeGreaterThan(0);
      expect(fall).toBeLessThanOrEqual(before.queueingMs);
    });
  });

  it("lowers no p50 when the fleet is fixed", () => {
    expect(fleetFalls(readFleet(appServerFleet({ replicas: 3 })))).toEqual([]);
  });
});

/** One App Server with 4 threads and a mean service time of 30 ms: item 24 of §8. */
const NARROW_SERVICE_SIGMA = Math.sqrt(Math.log(1 + 0.6 ** 2));
const NARROW_P50_MS = 30 / Math.exp(NARROW_SERVICE_SIGMA ** 2 / 2);
const NARROW_RATE_RPS = 4000 / 30;

const narrowPool: Design = {
  title: "A narrow pool",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    {
      id: "app",
      componentId: "app-server",
      replicas: 1,
      params: {
        serviceTimeP50Ms: NARROW_P50_MS,
        serviceTimeP99Ms: NARROW_P50_MS * Math.exp(2.3263478740408408 * NARROW_SERVICE_SIGMA),
        concurrency: 4,
        replicaCapacityRps: NARROW_RATE_RPS,
      },
    },
  ],
  edges: [{ id: "in", from: { nodeId: "client" }, to: { nodeId: "app" }, mode: "sync", fanout: 1 }],
};

const narrowWorkload: WorkloadInput = {
  rps: NARROW_RATE_RPS,
  requestClasses: [
    { id: "all", label: "All", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
  ],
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
  it("never lowers the error share as traffic rises", () => {
    expect(narrowFallsAcross((result) => result.system.errorRate)).toEqual([]);
  });

  it("never lowers the p50 as traffic rises", () => {
    expect(narrowFallsAcross((result) => result.system.p50)).toEqual([]);
  });
});

/** A caller with room for what a target admits, and a target that fills at 200 rps: item 26 of §8. */
const STANDARD_NORMAL_P99 = 2.3263478740408408;

const appServer = components.get("app-server");
if (!appServer) throw new Error("no App Server in the registry");

const withShape = (
  id: string,
  shape: {
    replicaCapacityRps: number;
    meanMs: number;
    cv: number;
    queueDepth: number;
    concurrency: number;
  },
): ComponentDefinition => {
  const sigma = Math.sqrt(Math.log(1 + shape.cv ** 2));
  const p50 = shape.meanMs / Math.exp(sigma ** 2 / 2);
  return {
    ...appServer,
    id,
    params: [],
    baseline: {
      ...appServer.baseline,
      replicaCapacityRps: shape.replicaCapacityRps,
      serviceTimeMs: { p50, p99: p50 * Math.exp(STANDARD_NORMAL_P99 * sigma) },
      queueCapacity: shape.queueDepth,
      concurrency: shape.concurrency,
      shedAbove: 1,
      baseErrorRate: 0,
    },
  };
};

const fullTargetComponents = new Map(components);
fullTargetComponents.set(
  "relations.caller",
  withShape("relations.caller", {
    replicaCapacityRps: 2560,
    meanMs: 25,
    cv: 0.6,
    queueDepth: 64,
    concurrency: 64,
  }),
);
fullTargetComponents.set(
  "relations.target",
  withShape("relations.target", {
    replicaCapacityRps: 200,
    meanMs: 30,
    cv: 0.7,
    queueDepth: 24,
    concurrency: 30,
  }),
);

const callerOfFullTarget: Design = {
  title: "A caller in front of a full target",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "caller", componentId: "relations.caller", replicas: 1 },
    { id: "target", componentId: "relations.target", replicas: 1 },
  ],
  edges: [
    { id: "in", from: { nodeId: "client" }, to: { nodeId: "caller" }, mode: "sync", fanout: 1 },
    { id: "call", from: { nodeId: "caller" }, to: { nodeId: "target" }, mode: "sync", fanout: 1 },
  ],
};

/**
 * Past 200 rps the target is full and admits about 200 rps. The threads of the
 * caller then hold `rate × 25 ms` of its own work and the requests the target
 * admits, which is at most the 54 places of the target: below 64 up to 400 rps.
 */
const PAST_THE_FILL_RPS = [225, 300, 375] as const;

const solveFullTarget = (rps: number): SolveResult =>
  solve(
    {
      design: callerOfFullTarget,
      workload: { ...buildDefaultWorkload("client"), rps },
      registryVersion: "relations",
    },
    { components: fullTargetComponents },
  );

describe("a caller in front of a full target, with one attempt (item 26 of MODEL.md §8)", () => {
  it.each(PAST_THE_FILL_RPS)(
    "at %s rps, refuses nothing at its own door while its threads hold what the target admits",
    (rps) => {
      const caller = solveFullTarget(rps).nodes.caller;
      expect(caller?.throughputRps).toBeCloseTo(rps, 6);
    },
  );
});

/**
 * The headline of each starter at 1×, captured on `776d95da`. No node refuses at that level. The
 * error rates of four starters moved with their timeouts, which cut off a few calls.
 */
const STARTER_HEADLINES_AT_1X: Readonly<Record<string, number[]>> = {
  "checkout.fan-out": [
    1200, 0.000674654182670098, 26.0009353120065, 75.31029801018833, 117.00758459628109,
  ],
  "feed.read-path": [4000, 0.00048555055739232247, 17, 46.708371411707596, 91],
  "ingest.write-path": [
    6000, 0.0007968325272492171, 21.000000607487525, 55.49204456156221, 83.0000036437506,
  ],
  "region.split": [6000, 0.0008963277605901266, 91, 131.39782000491797, 153],
  "timeline.fan-out": [
    8000, 0.0006017009139001195, 24.000000000522025, 69.96775400235134, 109.0000000019576,
  ],
};

describe("with no target that refuses, a refused call changes no figure", () => {
  const starters = [...buildScenarioRegistry().values()].flatMap((scenario) =>
    scenario.starter
      ? [
          {
            id: scenario.id,
            design: buildScenarioStarterDesign(scenario),
            workload: scenario.workload,
          },
        ]
      : [],
  );

  it.each(starters)("$id at 1×", ({ id, design, workload }) => {
    const result = solveAt(design, 1, workload);
    const nodes = Object.values(result.nodes);
    expect(nodes.filter((node) => node.throughputRps < node.offeredRps)).toEqual([]);
    expect(headline(result)).toEqual(STARTER_HEADLINES_AT_1X[id]);
  });
});

const COMPLEX_FIXTURES = path.join(import.meta.dirname, "..", "fixtures", "complex");

/** The starters and the complex fixtures, which have the shared nodes and the scalers that the bench trees lack. */
const corpusDesigns = [
  ...[...buildScenarioRegistry().values()].map((scenario) => ({
    name: scenario.id,
    design: buildScenarioStarterDesign(scenario),
    workload: scenario.workload,
  })),
  ...readdirSync(COMPLEX_FIXTURES)
    .filter((file) => file.endsWith(".design.yaml"))
    .sort()
    .map((file) => {
      const document = parseDesignText(
        readFileSync(path.join(COMPLEX_FIXTURES, file), "utf8"),
      ).document;
      const workload = toWorkload(document);
      if (!workload) throw new Error(`${file} declares no workload`);
      return { name: file, design: fromDesignDocument(document), workload };
    }),
];

/** Rounded to the hundredth, so each factor is the one a slider or a person would type. */
const FINE_TRAFFIC_RATIOS = Array.from(
  { length: 311 },
  (_, step) => Math.round((0.5 + step * 0.05) * 100) / 100,
);

describe("a node that reads queueing with a backlog", () => {
  it.each(corpusDesigns)(
    "does not serve all that it is offered, in $name from 0.5× to 16×",
    ({ design, workload }) => {
      const servingAll = FINE_TRAFFIC_RATIOS.flatMap((trafficFactor) =>
        Object.entries(solveAt(design, trafficFactor, workload).nodes).flatMap(([nodeId, state]) =>
          state.status === "queueing" &&
          state.backlog > 0 &&
          state.throughputRps >= state.offeredRps * (1 - RELATIVE_TOLERANCE)
            ? [`${nodeId} at ${String(trafficFactor)}×`]
            : [],
        ),
      );

      expect(servingAll).toEqual([]);
    },
    40_000,
  );
});

describe("a pool behind a caller, just below a step of its scaler (MODEL.md §10.3)", () => {
  const ingest = corpusDesigns.find(({ name }) => name === "ingest.write-path");
  if (!ingest) throw new Error("no ingest.write-path starter");
  const scaledIds = ingest.design.nodes.filter((node) => node.autoscale).map((node) => node.id);
  const fleetAt = (trafficFactor: number): string => {
    const nodes = solveAt(ingest.design, trafficFactor, ingest.workload).nodes;
    return scaledIds.map((nodeId) => String(nodes[nodeId]?.replicas)).join(",");
  };
  /** The last factor below `high` with the fleet of `low`, to a part in 1e9. */
  const findStep = (low: number, high: number): number => {
    const fleet = fleetAt(low);
    const [below] = Array.from({ length: 32 }).reduce<[number, number]>(
      ([under, over]) => {
        const middle = (under + over) / 2;
        return fleetAt(middle) === fleet ? [middle, over] : [under, middle];
      },
      [low, high],
    );
    return below;
  };
  const scanRatios = Array.from({ length: 25 }, (_, step) => 2 + step * 0.25);
  const steps = scanRatios.slice(1).flatMap((ratio, index) => {
    const previous = scanRatios[index] ?? ratio;
    return fleetAt(previous) === fleetAt(ratio) ? [] : [findStep(previous, ratio)];
  });
  /** Shares of the step: the first is below the margin of a caller's trial, the rest are inside it. */
  const APPROACH = [0.998, 0.9992, 0.9995, 0.9998, 0.99999] as const;

  it("lowers no p50 on the way up to each step", () => {
    expect(steps.length).toBeGreaterThan(1);
    const falls = steps.flatMap((step) => {
      const readings = APPROACH.map((share) => {
        const result = solveAt(ingest.design, step * share, ingest.workload);
        return { share, p50: result.system.p50, fleet: fleetAt(step * share) };
      });
      return readings.slice(1).flatMap((after, index) => {
        const before = readings[index];
        if (!before) return [];
        const isFall = after.p50 < before.p50 - MONOTONE_TOLERANCE * Math.max(1, before.p50);
        return isFall || after.fleet !== before.fleet
          ? [`${step.toFixed(4)}× × ${String(before.share)} → ${String(after.share)}`]
          : [];
      });
    });

    expect(falls).toEqual([]);
  });
});

const sharedNarrowPoolNodes: NodeInstance[] = [
  { id: "client", componentId: "client", replicas: 1 },
  { id: "a", componentId: "app-server", replicas: 1, params: { concurrency: 16 } },
  { id: "b", componentId: "app-server", replicas: 1, params: { concurrency: 16 } },
  { id: "c", componentId: "app-server", replicas: 1, params: { concurrency: 8 } },
  {
    id: "d",
    componentId: "app-server",
    replicas: 1,
    params: {
      concurrency: 4096,
      replicaCapacityRps: 1e6,
      serviceTimeP50Ms: 20,
      serviceTimeP99Ms: 20,
    },
  },
];

const halfOfTheRequests = { byRequestClass: { default: 0.5 } };

const sharedNarrowPoolEdges: Edge[] = [
  {
    id: "in-a",
    from: { nodeId: "client" },
    to: { nodeId: "a" },
    mode: "sync",
    fanout: 1,
    trafficShare: halfOfTheRequests,
  },
  {
    id: "in-b",
    from: { nodeId: "client" },
    to: { nodeId: "b" },
    mode: "sync",
    fanout: 1,
    trafficShare: halfOfTheRequests,
  },
  { id: "a-c", from: { nodeId: "a" }, to: { nodeId: "c" }, mode: "sync", fanout: 1 },
  { id: "b-c", from: { nodeId: "b" }, to: { nodeId: "c" }, mode: "sync", fanout: 1 },
  { id: "c-d", from: { nodeId: "c" }, to: { nodeId: "d" }, mode: "sync", fanout: 1 },
];

const solveSharedNarrowPool = (nodeIdsInOrder: readonly string[]): SolveResult => {
  const nodes = nodeIdsInOrder.flatMap((nodeId) =>
    sharedNarrowPoolNodes.filter((node) => node.id === nodeId),
  );
  return solve(
    {
      design: { title: "Two callers of one narrow pool", nodes, edges: sharedNarrowPoolEdges },
      workload: { ...buildDefaultWorkload("client"), rps: 400 },
      registryVersion: "relations",
    },
    { components },
  );
};

describe("two identical callers of a full shared pool", () => {
  it("give the same figures in either order of the nodes (MODEL.md §8 item 43)", () => {
    const aFirst = solveSharedNarrowPool(["client", "a", "b", "c", "d"]);
    const bFirst = solveSharedNarrowPool(["client", "b", "a", "c", "d"]);

    Object.entries(aFirst.nodes).forEach(([nodeId, state]) => {
      const other = bFirst.nodes[nodeId];
      expectClose(
        [state.throughputRps, state.latencyP50Ms, state.latencyP99Ms],
        [
          other?.throughputRps ?? Number.NaN,
          other?.latencyP50Ms ?? Number.NaN,
          other?.latencyP99Ms ?? Number.NaN,
        ],
      );
    });
  });

  it.fails("are served the same rate, within 1% (MODEL.md §8 item 43)", () => {
    const { a, b } = solveSharedNarrowPool(["client", "a", "b", "c", "d"]).nodes;
    const servedByA = a?.throughputRps ?? Number.NaN;
    const servedByB = b?.throughputRps ?? Number.NaN;

    expect(Math.abs(servedByA - servedByB)).toBeLessThanOrEqual(
      0.01 * Math.max(servedByA, servedByB),
    );
  });
});
