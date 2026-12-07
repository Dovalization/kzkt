import { isSettled } from "kzkt/simulation/output";

import { solve } from "./solver";

import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveInput, SolveResult } from "kzkt/simulation/output";
import type { SolveStart } from "kzkt/simulation/solver/graph";

/**
 * Which node gives way first as traffic climbs a fixed set of rungs — a
 * stress sweep over ONE design's own solves, not a counterfactual design.
 *
 * `solve()` is pure, so a rung is a second call rather than a second engine.
 * Nothing here builds or mutates a `Design`; every function takes solves
 * already produced elsewhere (`components/canvas/headroom.tsx` is the
 * one caller) and asks what they have in common.
 */

/**
 * The traffic levels the coarse pass solves.
 *
 * Not powers of two: doubling makes every answer a factor-of-two interval, and
 * "somewhere between 2× and 4×" is not the ordering the question asks for. The
 * rungs find the INTERVAL where a node gives way, and `breakingPointsAlongLadder`
 * then solves each slider step inside it, so an answer is a position the user can
 * put the slider on — never an interpolation between two solves.
 *
 * Bounded by the traffic slider's own maximum, so every answer is somewhere the
 * user can actually go and check.
 */
export const TRAFFIC_LADDER: readonly number[] = [1, 1.5, 2, 3, 4, 6, 8, 12, 16];

/**
 * The traffic slider's step, and so the precision of every breaking point.
 *
 * "Holds to 6×" on a design that gave way at 5× claimed a rung more than the
 * model found (A26, A73). Searched to this step, a breaking point is a position
 * the slider can take exactly (A78).
 */
export const TRAFFIC_STEP = 0.25;

/** `idle` is a node nothing reaches, not a node coping. Neither is a problem. */
const COPING: readonly NodeStatus[] = ["idle", "healthy"];

export interface BreakingPoint {
  nodeId: string;
  /** The first traffic level at which it stopped coping. Always one that was solved. */
  atTrafficFactor: number;
  /** What it became there. */
  status: NodeStatus;
  /** How full it was at that level — the tie-break, and worth showing. */
  utilisation: number;
}

/**
 * Which node gives way first, and at what traffic — an ordering, not a table.
 *
 * Nodes that cope all the way up the ladder are omitted rather than listed as
 * fine. The board already shows what is happening now; the only thing this adds
 * is what happens next, and padding it with everything that does not break
 * would bury the one line worth reading.
 *
 * **Ties break on utilisation, not on design order**, and that matters more than
 * it sounds. Backpressure means a service and the store it calls routinely give
 * way on the same rung — the store fills, its latency rises, and the caller's
 * concurrency runs out behind it. Ordered by position in the document, the
 * caller can come first, which reads as "the app server is the bottleneck" when
 * it is the symptom. Fullest-first puts the thing closest to its own ceiling at
 * the top, which is the likelier cause.
 */
export const breakingPoints = (
  sweep: readonly { trafficFactor: number; solution: SolveResult }[],
): BreakingPoint[] => {
  const rungs = [...sweep].sort((left, right) => left.trafficFactor - right.trafficFactor);
  const nodeIds = Object.keys(rungs[0]?.solution.nodes ?? {});

  return nodeIds
    .flatMap((nodeId): BreakingPoint[] => {
      const broke = rungs.find((rung) => {
        const status = rung.solution.nodes[nodeId]?.status;
        return status !== undefined && !COPING.includes(status);
      });

      const state = broke?.solution.nodes[nodeId];
      if (!broke || !state) return [];

      return [
        {
          nodeId,
          atTrafficFactor: broke.trafficFactor,
          status: state.status,
          utilisation: state.utilisation,
        },
      ];
    })
    .sort(
      (left, right) =>
        left.atTrafficFactor - right.atTrafficFactor || right.utilisation - left.utilisation,
    );
};

/** A solve's input with the slider left out: the ladder supplies its own. */
export type LadderInput = Omit<SolveInput, "trafficFactor">;

/** The slider positions strictly between two rungs, one step apart. */
const stepsBetween = (below: number, rung: number): number[] => {
  const count = Math.max(0, Math.round((rung - below) / TRAFFIC_STEP) - 1);
  return [...Array(count).keys()].map((index) => below + (index + 1) * TRAFFIC_STEP);
};

/**
 * `breakingPoints` to the slider's step: every rung of `TRAFFIC_LADDER`, then every step
 * between a rung where a node first gives way and the rung below it. The one function both
 * the main thread and the solve worker run for a ladder, so the two cannot answer
 * differently.
 *
 * Only the intervals where something gives way are searched, which is at most 55 extra
 * solves and usually a handful. A node that gives way between two rungs and recovers by the
 * upper one — an upstream starting to shed can do that — stays invisible, as it was on the
 * rungs alone.
 */
export const breakingPointsAlongLadder = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): BreakingPoint[] => pointsAlong(solvedAt(input, components, "calm"));

/** The solve of each traffic level, once each, from one start. */
const solvedAt = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
  from: SolveStart,
): ((trafficFactor: number) => SolveResult) => {
  const solved = new Map<number, SolveResult>();

  return (trafficFactor) => {
    const known = solved.get(trafficFactor);
    if (known) return known;
    const solution = solve({ ...input, trafficFactor }, { components, from });
    solved.set(trafficFactor, solution);
    return solution;
  };
};

const pointsAlong = (calmAt: (trafficFactor: number) => SolveResult): BreakingPoint[] => {
  const solveAt = (trafficFactor: number) => ({ trafficFactor, solution: calmAt(trafficFactor) });
  const rungs = TRAFFIC_LADDER.map(solveAt);
  const rungsWhereSomethingBreaks = new Set(
    breakingPoints(rungs).map((point) => point.atTrafficFactor),
  );
  const between = TRAFFIC_LADDER.flatMap((rung, index) =>
    rungsWhereSomethingBreaks.has(rung) ? stepsBetween(TRAFFIC_LADDER[index - 1] ?? 0, rung) : [],
  ).map(solveAt);

  return breakingPoints([...rungs, ...between]);
};

/** The share of a node's load by which a solve from a storm can differ and still be the calm answer. */
const SAME_ANSWER = 0.01;

/** Both solves settle, and the one from a storm offers each node what the calm one does. */
const settlesOnCalm = (calm: SolveResult, storm: SolveResult): boolean =>
  isSettled(calm) &&
  isSettled(storm) &&
  Object.entries(calm.nodes).every(([nodeId, state]) => {
    const fromStorm = storm.nodes[nodeId]?.offeredRps ?? 0;
    return Math.abs(fromStorm - state.offeredRps) <= SAME_ANSWER * Math.max(state.offeredRps, 1);
  });

export interface LadderReading {
  points: BreakingPoint[];
  /**
   * The most traffic below the first break at which a solve from a storm
   * settles on the calm answer, to the slider's step. Zero where no level does.
   * Absent where each level below the first break recovers.
   */
  recoversUpTo: number | undefined;
}

/**
 * The breaking points, and up to which traffic the design recovers from a storm
 * by itself.
 *
 * Each rung below the first break is solved a second time from a storm. At the
 * first rung where that solve does not settle on the calm answer, the steps
 * between it and the rung below are searched, as for a break. The search takes
 * the first level that does not recover, so a level above it that recovers
 * again is not reported. The solve offers each node its load whatever happens
 * to the requests, so the figure assumes clients that do not wait for an answer.
 */
export const readLadder = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): LadderReading => {
  const calmAt = solvedAt(input, components, "calm");
  const stormAt = solvedAt(input, components, "storm");
  const points = pointsAlong(calmAt);
  const firstBreak = points[0]?.atTrafficFactor ?? Infinity;
  const recovers = (trafficFactor: number): boolean =>
    settlesOnCalm(calmAt(trafficFactor), stormAt(trafficFactor));

  const failingRung = TRAFFIC_LADDER.find((rung) => rung < firstBreak && !recovers(rung));
  if (failingRung === undefined) return { points, recoversUpTo: undefined };

  const rungBelow = TRAFFIC_LADDER[TRAFFIC_LADDER.indexOf(failingRung) - 1] ?? 0;
  const firstFailing =
    stepsBetween(rungBelow, failingRung).find((trafficFactor) => !recovers(trafficFactor)) ??
    failingRung;

  return { points, recoversUpTo: Math.max(0, firstFailing - TRAFFIC_STEP) };
};

/**
 * The rates an import tries, highest first, when its input states none.
 *
 * It starts at the rate of `createDefaultWorkload`. Each step is approximately
 * half of the one before, so the rate that holds is never less than 40% of the
 * rate that the design can take.
 */
export const ASSUMED_RATE_LADDER: readonly number[] = [
  2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1,
];

/**
 * The highest rate of `ASSUMED_RATE_LADDER` at which each node keeps up at 1×,
 * or the lowest rate when the design holds at none.
 *
 * An import must open a board that runs (invariant 6), and a manifest states no
 * rate. A rate that saturates the design makes a system that runs read as one
 * that fails (A50). "Keeps up" is the same test as the headroom: idle or healthy.
 */
export const highestHoldingRate = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): number => {
  const isHolding = (rps: number): boolean => {
    const solution = solve(
      { ...input, workload: { ...input.workload, rps }, trafficFactor: 1 },
      { components },
    );

    return (
      isSettled(solution) &&
      Object.values(solution.nodes).every((node) => COPING.includes(node.status))
    );
  };

  return ASSUMED_RATE_LADDER.find(isHolding) ?? ASSUMED_RATE_LADDER.at(-1) ?? 1;
};
