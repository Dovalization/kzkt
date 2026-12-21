import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveResult } from "kzkt/simulation/output";

/**
 * A figure that moves smoothly with an input moves little between two inputs
 * that are close. Each scan here steps one input by a small amount and reads
 * the largest jump between neighbours. `MODEL.md` §10.1.
 *
 * A scan that the solver breaks today is `it.fails` with its item in
 * `MODEL.md` §8, so the suite flags itself the day the repair lands.
 */

const STANDARD_NORMAL_P99 = 2.3263478740408408;

const registryComponents = buildComponentRegistry();
const appServer = registryComponents.get("app-server");
if (!appServer) throw new Error("no App Server in the registry");

const buildComponentFrom = (
  id: string,
  baseline: Partial<ComponentDefinition["baseline"]>,
): ComponentDefinition => ({
  ...appServer,
  id,
  params: [],
  baseline: { ...appServer.baseline, ...baseline },
});

const solveDesign = (
  nodes: NodeInstance[],
  edges: Design["edges"],
  extraComponents: ComponentDefinition[],
  rps: number,
): SolveResult =>
  solve(
    {
      design: {
        title: "Continuity scan",
        nodes: [{ id: "client", componentId: "client", replicas: 1 }, ...nodes],
        edges,
      },
      workload: { ...buildDefaultWorkload("client"), rps },
      registryVersion: "continuity",
    },
    {
      components: new Map([
        ...registryComponents,
        ...extraComponents.map((each): [string, ComponentDefinition] => [each.id, each]),
      ]),
    },
  );

/** Each pair of neighbouring inputs whose figures differ by more than `largestRelativeStep`. */
const findJumps = (
  readings: readonly { input: number; figure: number }[],
  largestRelativeStep: number,
): string[] =>
  readings.slice(1).flatMap((reading, index) => {
    const previous = readings[index];
    if (!previous) return [];
    const relativeChange = Math.abs(reading.figure - previous.figure) / previous.figure;
    return relativeChange > largestRelativeStep
      ? [
          `${String(previous.input)} → ${String(reading.input)}: ${previous.figure.toFixed(2)} → ${reading.figure.toFixed(2)}`,
        ]
      : [];
  });

const buildInputs = (first: number, last: number, step: number): number[] =>
  Array.from(
    { length: Math.round((last - first) / step) + 1 },
    (_, index) => Math.round((first + index * step) * 1e6) / 1e6,
  );

describe("a node at 85% load, as its count of servers steps by 0.01", () => {
  const READ_RATE_RPS = 100;
  const sigma = Math.log(2) / STANDARD_NORMAL_P99;

  const readP50At = (servers: number): { input: number; figure: number } => {
    const p50 = ((servers / READ_RATE_RPS) * 1000) / Math.exp(sigma ** 2 / 2);
    const narrow = buildComponentFrom("continuity.narrow", {
      replicaCapacityRps: READ_RATE_RPS,
      serviceTimeMs: { p50, p99: p50 * 2 },
      concurrency: 4096,
      queueCapacity: 4096,
    });
    const result = solveDesign(
      [{ id: "n", componentId: "continuity.narrow", replicas: 1 }],
      [{ id: "in", from: { nodeId: "client" }, to: { nodeId: "n" }, mode: "sync", fanout: 1 }],
      [narrow],
      85,
    );
    return { input: servers, figure: result.nodes.n?.latencyP50Ms ?? Number.NaN };
  };

  it.fails.each([
    { around: 1.5, first: 1.4, last: 1.6 },
    { around: 2.5, first: 2.4, last: 2.6 },
  ])(
    "keeps the p50 within 5% a step, around $around servers (MODEL.md §8 item 51)",
    ({ first, last }) => {
      expect(findJumps(buildInputs(first, last, 0.01).map(readP50At), 0.05)).toEqual([]);
    },
  );

  it("keeps the p50 within 5% a step, around 9.5 servers", () => {
    expect(findJumps(buildInputs(9.4, 9.6, 0.01).map(readP50At), 0.05)).toEqual([]);
  });
});

/**
 * The caller's own work (12/45 ms) and the call (40/120 ms) overlap, so the true quantiles of the
 * mixture move smoothly with the share: the event simulation reads a p50 of 28.56 ms at a share of
 * 49% and 30.72 ms at 51% (`MODEL.md` §8 item 16). Two parts that do not overlap would make the
 * true quantile jump too, and a scan could not tell the board from the truth.
 */
describe("a caller of a target, as the share of requests that make the call steps", () => {
  const caller = buildComponentFrom("continuity.caller", { concurrency: 100_000 });
  const slowTarget = buildComponentFrom("continuity.slow-target", {
    serviceTimeMs: { p50: 40, p99: 120 },
    replicaCapacityRps: 100_000,
    concurrency: 400_000,
    queueCapacity: 100_000,
  });

  const readCallerAt = (share: number): SolveResult["nodes"][string] | undefined =>
    solveDesign(
      [
        { id: "a", componentId: "continuity.caller", replicas: 1 },
        { id: "s", componentId: "continuity.slow-target", replicas: 1 },
      ],
      [
        { id: "in", from: { nodeId: "client" }, to: { nodeId: "a" }, mode: "sync", fanout: 1 },
        {
          id: "call",
          from: { nodeId: "a" },
          to: { nodeId: "s" },
          mode: "sync",
          fanout: 1,
          trafficShare: { byRequestClass: { default: share } },
        },
      ],
      [caller, slowTarget],
      10,
    ).nodes.a;

  it.fails(
    "keeps the caller's p50 within 10% a step, from 0.40 to 0.60 (MODEL.md §8 item 16)",
    () => {
      const readings = buildInputs(0.4, 0.6, 0.01).map((share) => ({
        input: share,
        figure: readCallerAt(share)?.latencyP50Ms ?? Number.NaN,
      }));

      expect(findJumps(readings, 0.1)).toEqual([]);
    },
  );

  it.fails(
    "keeps the caller's p99 within 10% a step, from 0.005 to 0.03 (MODEL.md §8 item 16)",
    () => {
      const readings = buildInputs(0.005, 0.03, 0.0025).map((share) => ({
        input: share,
        figure: readCallerAt(share)?.latencyP99Ms ?? Number.NaN,
      }));

      expect(findJumps(readings, 0.1)).toEqual([]);
    },
  );
});
