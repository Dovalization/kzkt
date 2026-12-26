import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import {
  buildLadderKey,
  findHeadroomRanges,
  getDesignHeadroomRange,
  type HeadroomRange,
  type LadderSolve,
  readLadder,
  type RungSummary,
  TRAFFIC_LADDER,
} from "kzkt/simulation/traffic-sweep";
import { describe, expect, it } from "vitest";

import type { NodeStatus } from "kzkt/primitives";

/**
 * Headroom as a range while a ladder runs: what the finished solves prove, in whatever order the
 * pool's workers finish them. Each bound moves in one direction only, and the finished ladder
 * gives the breaking points.
 */

const REGISTRY = buildComponentRegistry();

type Statuses = Record<string, NodeStatus>;

const summarise = (statuses: Statuses): RungSummary => ({
  status: "converged",
  errorRate: 0,
  nodes: Object.fromEntries(
    Object.entries(statuses).map(([nodeId, status]) => [
      nodeId,
      { status, utilisation: 0.5, offeredRps: 100 },
    ]),
  ),
});

/** The ranges after each solve in turn, from an empty ladder. */
const listRangesInTurn = (
  solves: readonly (readonly [LadderSolve, RungSummary])[],
): Map<string, HeadroomRange>[] =>
  solves.map((_, index) =>
    findHeadroomRanges(
      new Map(
        solves.slice(0, index + 1).map(([solve, summary]) => [buildLadderKey(solve), summary]),
      ),
    ),
  );

const calm = (trafficFactor: number, statuses: Statuses): [LadderSolve, RungSummary] => [
  { trafficFactor, from: "calm" },
  summarise(statuses),
];

/** Fails where a bound of one node moves the wrong way between two readings in turn. */
const expectOneWayBounds = (readings: readonly Map<string, HeadroomRange>[]) => {
  readings.slice(1).forEach((reading, index) => {
    const before = readings[index];
    reading.forEach((range, nodeId) => {
      const previous = before?.get(nodeId);
      if (!previous) return;
      expect(range.lowerFactor).toBeGreaterThanOrEqual(previous.lowerFactor);
      expect(range.upperFactor ?? Infinity).toBeLessThanOrEqual(previous.upperFactor ?? Infinity);
    });
  });
};

const HEALTHY: Statuses = { a: "healthy", b: "healthy" };

describe("the headroom range while a ladder runs", () => {
  it("waits for the storm solve of a retried design, and counts a retry storm that breaks", () => {
    // `a` holds from the calm start at each rung up to 3. At 2 the storm solve is a retry storm,
    // with `a` full: the board shows it full at 2.
    const retried = (summary: RungSummary): RungSummary => ({ ...summary, onsetTryShare: 0.01 });
    const rungs = TRAFFIC_LADDER.map((rung): [LadderSolve, RungSummary] => [
      { trafficFactor: rung, from: "calm" },
      retried(summarise(rung < 3 ? HEALTHY : { a: "saturated", b: "healthy" })),
    ]);
    const storms = [1, 1.5, 2].map((rung): [LadderSolve, RungSummary] => [
      { trafficFactor: rung, from: "storm" },
      rung === 2
        ? { ...summarise({ a: "saturated", b: "healthy" }), errorRate: 0.9 }
        : summarise(HEALTHY),
    ]);

    const readings = listRangesInTurn([...rungs, ...storms]);
    expectOneWayBounds(readings);
    expect(readings[rungs.length - 1]?.get("a")?.lowerFactor).toBe(0);
    expect(readings.at(-1)?.get("a")).toEqual({ lowerFactor: 1.5, upperFactor: 2 });
  });

  it("does not move the lower bound back when a step below a held rung fails", () => {
    // `a` holds at 3 and at 4. `b` first breaks at 4, so the ladder asks for the steps between
    // 3 and 4, and `a` breaks at 3.5. Held at every rung up to 4 is not proof of 4.
    const rungs = TRAFFIC_LADDER.map((rung) =>
      calm(
        rung,
        rung < 4
          ? HEALTHY
          : rung === 4
            ? { a: "healthy", b: "saturated" }
            : { a: "saturated", b: "saturated" },
      ),
    );
    const steps = [
      calm(3.25, HEALTHY),
      calm(3.5, { a: "saturated", b: "healthy" }),
      calm(3.75, { a: "saturated", b: "healthy" }),
    ];

    const readings = listRangesInTurn([...rungs, ...steps]);

    expect(readings.map((reading) => reading.get("a")?.lowerFactor)).not.toContain(4);
    expect(readings.at(TRAFFIC_LADDER.length - 1)?.get("a")).toEqual({
      lowerFactor: 3,
      upperFactor: 6,
    });
    expect(readings.at(-1)?.get("a")).toEqual({ lowerFactor: 3.25, upperFactor: 3.5 });
    expectOneWayBounds(readings);
  });

  it("narrows to the step where a refinement finds the break", () => {
    const rungs = TRAFFIC_LADDER.map((rung) =>
      calm(rung, { a: rung < 6 ? "healthy" : "shedding" }),
    );
    const steps = [4.25, 4.5, 4.75, 5, 5.25, 5.5, 5.75].map((step) =>
      calm(step, { a: step < 5 ? "healthy" : "shedding" }),
    );

    const readings = listRangesInTurn([...rungs, ...steps]);

    expect(readings.at(TRAFFIC_LADDER.length - 1)?.get("a")).toEqual({
      lowerFactor: 4,
      upperFactor: 6,
    });
    expect(readings.at(-1)?.get("a")).toEqual({ lowerFactor: 4.75, upperFactor: 5 });
    expectOneWayBounds(readings);
  });

  it("proves the top of the ladder where nothing gives way", () => {
    const readings = listRangesInTurn(TRAFFIC_LADDER.map((rung) => calm(rung, HEALTHY)));

    expect(readings.at(-1)?.get("a")).toEqual({ lowerFactor: 16, upperFactor: undefined });
    expect(readings.at(0)?.get("a")).toEqual({ lowerFactor: 1, upperFactor: undefined });
  });

  it("proves nothing above a rung that is not back yet", () => {
    const [first, , ...rest] = TRAFFIC_LADDER.map((rung) => calm(rung, HEALTHY));
    if (!first) throw new Error("the ladder has rungs");

    const reading = findHeadroomRanges(
      new Map([first, ...rest].map(([solve, summary]) => [buildLadderKey(solve), summary])),
    );

    expect(reading.get("a")).toEqual({ lowerFactor: 1, upperFactor: undefined });
  });

  it("gives a design the smallest of each bound", () => {
    expect(
      getDesignHeadroomRange(
        new Map([
          ["a", { lowerFactor: 3, upperFactor: 6 }],
          ["b", { lowerFactor: 4, upperFactor: undefined }],
          ["c", { lowerFactor: 2, upperFactor: 8 }],
        ]),
      ),
    ).toEqual({ lowerFactor: 2, upperFactor: 6 });
    expect(getDesignHeadroomRange(new Map())).toEqual({ lowerFactor: 0, upperFactor: undefined });
  });
});

describe("the headroom range of a real ladder", () => {
  const scenarios = [...buildScenarioRegistry().values()];

  it.each(scenarios.map((scenario) => [scenario.id, scenario] as const))(
    "%s: moves one way in any order, and ends on the breaking points",
    (_id, scenario) => {
      const input = {
        design: buildScenarioStarterDesign(scenario),
        workload: scenario.workload,
        registryVersion: "test",
      };
      const solves: [LadderSolve, RungSummary][] = [];
      const reading = readLadder(input, REGISTRY, (solve, summary) => {
        solves.push([solve, summary]);
      });
      const orders = [solves, [...solves].reverse(), [...solves.slice(1), ...solves.slice(0, 1)]];

      orders.forEach((order) => {
        const readings = listRangesInTurn(order);
        expectOneWayBounds(readings);

        const final = readings.at(-1) ?? new Map<string, HeadroomRange>();
        const breakingAt = new Map(
          reading.points.map((point) => [point.nodeId, point.atTrafficFactor]),
        );
        final.forEach((range, nodeId) => {
          const breaksAt = breakingAt.get(nodeId);
          expect(range.upperFactor).toBe(breaksAt);
          if (breaksAt === undefined) expect(range.lowerFactor).toBe(TRAFFIC_LADDER.at(-1));
        });
      });
    },
  );
});
