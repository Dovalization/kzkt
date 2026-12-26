import { isConverged } from "kzkt/simulation/output";

import { solve, solveWithRetryStorm } from "./solver";

import type { NodeStatus } from "kzkt/primitives";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { SolveInput, SolveResult, SolveStatus } from "kzkt/simulation/output";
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
 * rungs find the INTERVAL where a node gives way, and `solveBreakingPoints`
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

/**
 * `idle` is a node nothing reaches, not a node coping. Neither is a problem. A `failing` node takes
 * its errors from what it calls, and the limit is that node's.
 */
export const COPING_STATUSES: readonly NodeStatus[] = ["idle", "healthy", "failing"];

export interface BreakingPoint {
  nodeId: string;
  /** The first traffic level at which it stopped coping. Always one that was solved. */
  atTrafficFactor: number;
  /** What it became there. */
  status: NodeStatus;
  /** How full it was at that level — the tie-break, and worth showing. */
  utilisation: number;
  /** What it was offered at that level, which a stated rate limit is read against. */
  offeredRps: number;
}

/** Which node gives way first, and at what traffic — an ordering, not a table. */
export const findBreakingPoints = (
  sweep: readonly { trafficFactor: number; solution: Pick<RungSummary, "nodes"> }[],
): BreakingPoint[] => {
  const rungs = [...sweep].sort((left, right) => left.trafficFactor - right.trafficFactor);
  const nodeIds = Object.keys(rungs[0]?.solution.nodes ?? {});

  return nodeIds
    .flatMap((nodeId): BreakingPoint[] => {
      const broke = rungs.find((rung) => {
        const status = rung.solution.nodes[nodeId]?.status;
        return status !== undefined && !COPING_STATUSES.includes(status);
      });

      const state = broke?.solution.nodes[nodeId];
      if (!broke || !state) return [];

      return [
        {
          nodeId,
          atTrafficFactor: broke.trafficFactor,
          status: state.status,
          utilisation: state.utilisation,
          offeredRps: state.offeredRps,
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
const listTrafficFactorsBetween = (below: number, rung: number): number[] => {
  const count = Math.max(0, Math.round((rung - below) / TRAFFIC_STEP) - 1);
  return [...Array(count).keys()].map((index) => below + (index + 1) * TRAFFIC_STEP);
};

/**
 * `findBreakingPoints` to the slider's step: every rung of `TRAFFIC_LADDER`, then every step
 * between a rung where a node first gives way and the rung below it. The one function both
 * the main thread and the solve worker run for a ladder, so the two cannot answer
 * differently.
 *
 * Only the intervals where something gives way are searched, which is at most 55 extra
 * solves and usually a handful. A node that gives way between two rungs and recovers by the
 * upper one — an upstream starting to shed can do that — stays invisible, as it was on the
 * rungs alone.
 */
export const solveBreakingPoints = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): BreakingPoint[] => refineBreakingPoints(memoiseSolve(input, components, "calm"));

type TrafficSolve = (trafficFactor: number) => SolveResult;

/** The solve of each traffic level, once each, from one start. */
const memoiseSolve = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
  from: SolveStart,
): TrafficSolve => {
  const solved = new Map<number, SolveResult>();

  return (trafficFactor) => {
    const known = solved.get(trafficFactor);
    if (known) return known;
    const solution = solve({ ...input, trafficFactor }, { components, from });
    solved.set(trafficFactor, solution);
    return solution;
  };
};

const refineBreakingPoints = (calmAt: (trafficFactor: number) => SolveResult): BreakingPoint[] => {
  const solveAt = (trafficFactor: number) => ({ trafficFactor, solution: calmAt(trafficFactor) });
  const rungs = TRAFFIC_LADDER.map(solveAt);
  const rungsWhereSomethingBreaks = new Set(
    findBreakingPoints(rungs).map((point) => point.atTrafficFactor),
  );
  const between = TRAFFIC_LADDER.flatMap((rung, index) =>
    rungsWhereSomethingBreaks.has(rung)
      ? listTrafficFactorsBetween(TRAFFIC_LADDER[index - 1] ?? 0, rung)
      : [],
  ).map(solveAt);

  return findBreakingPoints([...rungs, ...between]);
};

/**
 * What the ladder reads from one solve: its outcome, and each node's status, load and fill. A
 * worker replies with this rather than the whole `SolveResult`, which is twenty times larger.
 */
export interface RungSummary {
  status: SolveStatus;
  nodes: Record<string, { status: NodeStatus; utilisation: number; offeredRps: number }>;
}

export const summariseRung = (solution: SolveResult): RungSummary => ({
  status: solution.status,
  nodes: Object.fromEntries(
    Object.entries(solution.nodes).map(([nodeId, state]) => [
      nodeId,
      { status: state.status, utilisation: state.utilisation, offeredRps: state.offeredRps },
    ]),
  ),
});

/** The share of a node's load by which a solve from a storm can differ and still be the calm answer. */
const SAME_ANSWER = 0.01;

/** Both solves settle, and the one from a storm offers each node what the calm one does. */
const settlesOnCalm = (calm: RungSummary, storm: RungSummary): boolean =>
  isConverged(calm) &&
  isConverged(storm) &&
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

/** One solve the ladder needs: a traffic level, from one start. */
export interface LadderSolve {
  trafficFactor: number;
  from: SolveStart;
}

export const buildLadderKey = ({ trafficFactor, from }: LadderSolve): string =>
  `${from} ${trafficFactor.toString()}`;

/** What the finished solves of a ladder prove about where a node gives way, while the ladder runs. */
export interface HeadroomRange {
  /** The traffic factor up to which it holds at every solve the breaking points read. Zero before one. */
  lowerFactor: number;
  /** The lowest finished traffic factor at which it gives way. Absent until one is finished. */
  upperFactor: number | undefined;
}

/**
 * The calm traffic factors that the breaking points read, in order, as far as the finished rungs
 * say. A rung where a node first gives way adds the steps below it. That depends only on the rungs
 * at or below it, so this list never changes below the first rung that is not finished yet.
 */
const listKnownPointFactors = (
  calmAt: (trafficFactor: number) => RungSummary | undefined,
): number[] => {
  const firstPending = TRAFFIC_LADDER.findIndex((rung) => calmAt(rung) === undefined);
  const finishedRungs =
    firstPending === -1 ? TRAFFIC_LADDER : TRAFFIC_LADDER.slice(0, firstPending);
  const rungsWhereSomethingBreaks = new Set(
    findBreakingPoints(
      finishedRungs.flatMap((trafficFactor) => {
        const solution = calmAt(trafficFactor);
        return solution ? [{ trafficFactor, solution }] : [];
      }),
    ).map((point) => point.atTrafficFactor),
  );

  return finishedRungs.flatMap((rung, index) => [
    ...(rungsWhereSomethingBreaks.has(rung)
      ? listTrafficFactorsBetween(TRAFFIC_LADDER[index - 1] ?? 0, rung)
      : []),
    rung,
  ]);
};

/**
 * Each node's headroom as a range, from the solves a ladder has finished, in any order. Each bound
 * moves in one direction only as more solves finish. When the ladder is complete, `upperFactor` is the
 * node's breaking point, and a node with no breaking point has `lowerFactor` at the top of the ladder.
 */
export const findHeadroomRanges = (
  known: ReadonlyMap<string, RungSummary>,
): Map<string, HeadroomRange> => {
  const getCalmSummary = (trafficFactor: number) =>
    known.get(buildLadderKey({ trafficFactor, from: "calm" }));
  const factors = listKnownPointFactors(getCalmSummary);
  const nodeIds = new Set([...known.values()].flatMap((summary) => Object.keys(summary.nodes)));

  return new Map(
    [...nodeIds].map((nodeId): [string, HeadroomRange] => {
      const getStatus = (trafficFactor: number) =>
        getCalmSummary(trafficFactor)?.nodes[nodeId]?.status;
      const isBrokenAt = (trafficFactor: number) => {
        const status = getStatus(trafficFactor);
        return status !== undefined && !COPING_STATUSES.includes(status);
      };
      const firstUnproven = factors.findIndex(
        (trafficFactor) => getCalmSummary(trafficFactor) === undefined || isBrokenAt(trafficFactor),
      );
      const proven = firstUnproven === -1 ? factors : factors.slice(0, firstUnproven);

      return [nodeId, { lowerFactor: proven.at(-1) ?? 0, upperFactor: factors.find(isBrokenAt) }];
    }),
  );
};

/** A design's headroom is the smallest of its nodes', so its range is the smallest of each bound. */
export const getDesignHeadroomRange = (
  ranges: ReadonlyMap<string, HeadroomRange>,
): HeadroomRange => {
  const values = [...ranges.values()];
  const uppers = values.flatMap((range) =>
    range.upperFactor === undefined ? [] : [range.upperFactor],
  );

  return {
    lowerFactor: values.length === 0 ? 0 : Math.min(...values.map((range) => range.lowerFactor)),
    upperFactor: uppers.length === 0 ? undefined : Math.min(...uppers),
  };
};

/** The next solves the ladder needs, or its reading once it has them all. */
export type LadderStep =
  { kind: "solve"; solves: LadderSolve[] } | { kind: "read"; reading: LadderReading };

/**
 * The ladder as a plan: from the solves it has, the batch it needs next, or the reading.
 *
 * Each batch holds solves that do not depend on each other, so a pool can run them at once. The
 * phases are the rungs at calm load, then the steps inside each interval where a rung broke, then
 * a storm solve at each rung below the first break, then the steps below the first rung that does
 * not recover. The storm solves below the first broken rung go out with the steps, because the
 * rungs alone already say which rungs are below it. The last phase asks for each of its steps at
 * once, where a search one by one could stop early: the reading is the same, and a pool spends no
 * more time.
 *
 * `readLadder` and the worker pool both follow this plan, so the two cannot answer differently.
 */
export const planLadder = (known: ReadonlyMap<string, RungSummary>): LadderStep => {
  const findPendingSolves = (from: SolveStart, trafficFactors: readonly number[]): LadderSolve[] =>
    trafficFactors
      .map((trafficFactor) => ({ trafficFactor, from }))
      .filter((each) => !known.has(buildLadderKey(each)));
  const buildRungSummaryReader =
    (from: SolveStart) =>
    (trafficFactor: number): RungSummary => {
      const summary = known.get(buildLadderKey({ trafficFactor, from }));
      if (summary === undefined)
        throw new Error(`the ladder has no ${from} solve at ${trafficFactor.toString()}`);
      return summary;
    };
  const calmAt = buildRungSummaryReader("calm");
  const stormAt = buildRungSummaryReader("storm");
  const solveAt = (trafficFactor: number) => ({ trafficFactor, solution: calmAt(trafficFactor) });

  const pendingRungs = findPendingSolves("calm", TRAFFIC_LADDER);
  if (pendingRungs.length > 0) return { kind: "solve", solves: pendingRungs };

  const rungs = TRAFFIC_LADDER.map(solveAt);
  const rungsWhereSomethingBreaks = new Set(
    findBreakingPoints(rungs).map((point) => point.atTrafficFactor),
  );
  const steps = TRAFFIC_LADDER.flatMap((rung, index) =>
    rungsWhereSomethingBreaks.has(rung)
      ? listTrafficFactorsBetween(TRAFFIC_LADDER[index - 1] ?? 0, rung)
      : [],
  );
  const firstBrokenRung = TRAFFIC_LADDER.find((rung) => rungsWhereSomethingBreaks.has(rung));
  const pendingSteps = findPendingSolves("calm", steps);
  if (pendingSteps.length > 0) {
    const stormsBelow = TRAFFIC_LADDER.filter((rung) => rung < (firstBrokenRung ?? Infinity));
    return { kind: "solve", solves: [...pendingSteps, ...findPendingSolves("storm", stormsBelow)] };
  }

  const points = findBreakingPoints([...rungs, ...steps.map(solveAt)]);
  const firstBreak = points[0]?.atTrafficFactor ?? Infinity;
  const rungsBelow = TRAFFIC_LADDER.filter((rung) => rung < firstBreak);
  const pendingStorms = findPendingSolves("storm", rungsBelow);
  if (pendingStorms.length > 0) return { kind: "solve", solves: pendingStorms };

  const recovers = (trafficFactor: number): boolean =>
    settlesOnCalm(calmAt(trafficFactor), stormAt(trafficFactor));
  const failingRung = rungsBelow.find((rung) => !recovers(rung));
  if (failingRung === undefined)
    return { kind: "read", reading: { points, recoversUpTo: undefined } };

  const rungBelow = TRAFFIC_LADDER[TRAFFIC_LADDER.indexOf(failingRung) - 1] ?? 0;
  const searched = listTrafficFactorsBetween(rungBelow, failingRung);
  const pendingSearches = [
    ...findPendingSolves("calm", searched),
    ...findPendingSolves("storm", searched),
  ];
  if (pendingSearches.length > 0) return { kind: "solve", solves: pendingSearches };

  const firstFailing = searched.find((trafficFactor) => !recovers(trafficFactor)) ?? failingRung;
  return {
    kind: "read",
    reading: { points, recoversUpTo: Math.max(0, firstFailing - TRAFFIC_STEP) },
  };
};

/**
 * The breaking points, and up to which traffic the design recovers from a storm
 * by itself, solved here on one thread. `planLadder` says what each phase solves.
 *
 * The search below the first rung that does not recover takes the first level
 * that does not recover, so a level above it that recovers again is not
 * reported. The solve offers each node its load whatever happens to the
 * requests, so the figure assumes clients that do not wait for an answer.
 */
export const readLadder = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
  onSolve?: (solve: LadderSolve, summary: RungSummary) => void,
): LadderReading => {
  const known = new Map<string, RungSummary>();
  const advanceLadder = (): LadderReading => {
    const step = planLadder(known);
    if (step.kind === "read") return step.reading;
    step.solves.forEach((each) => {
      const solution = solve(
        { ...input, trafficFactor: each.trafficFactor },
        { components, from: each.from },
      );
      const summary = summariseRung(solution);
      known.set(buildLadderKey(each), summary);
      onSolve?.(each, summary);
    });
    return advanceLadder();
  };

  return advanceLadder();
};

/**
 * The rates an import tries, highest first, when its input states none.
 *
 * It starts at the rate of `buildDefaultWorkload`. Each step is approximately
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
export const findHighestHoldingRps = (
  input: LadderInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): number => {
  const holdsAt = (rps: number): boolean => {
    const solution = solveWithRetryStorm(
      { ...input, workload: { ...input.workload, rps }, trafficFactor: 1 },
      { components, shouldCheckBurst: false },
    );

    return (
      isConverged(solution) &&
      Object.values(solution.nodes).every((node) => COPING_STATUSES.includes(node.status))
    );
  };

  return ASSUMED_RATE_LADDER.find(holdsAt) ?? ASSUMED_RATE_LADDER.at(-1) ?? 1;
};
