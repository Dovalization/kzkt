import type { IterationRecord } from "./graph";
import type { Edge } from "kzkt/design/design";

/** Past this share of its own size, a figure still moved. */
const MOVED_SHARE = 0.01;
/** A spread of a load below this many requests a second is no move. */
const LOAD_FLOOR_RPS = 1e-6;
/** A spread of a latency below this is no move. */
const LATENCY_FLOOR_MS = 0.05;
/** A load at or below this counts as this, so that a share of almost nothing is not a large share. */
const SMALLEST_LOAD_RPS = 1e-3;
/** Two iterations are the same where each load is within this share of the other. */
const SAME_ITERATION_SHARE = 1e-3;
/** The longest repeat that is looked for. */
const LONGEST_PERIOD = 8;

export type MovingFigure = "load" | "p50" | "p99" | "errors";

/** The figure that moved the most in the last iterations, at its node, with its lowest and highest value. */
export type Movement =
  | { kind: "load-jumps" | "load-moves"; nodeId: string; lowestRps: number; highestRps: number }
  | {
      kind: "latency";
      nodeId: string;
      quantile: "p50" | "p99";
      lowestMs: number;
      highestMs: number;
    }
  | { kind: "errors"; nodeId: string; lowestErrorShare: number; highestErrorShare: number };

export type StallCause =
  | { kind: "scaler"; nodeId: string }
  | { kind: "retried-into-refusing"; callerId: string; targetId: string }
  | { kind: "loop"; nodeIds: readonly string[] }
  | { kind: "most-moving"; nodeId: string; figure: MovingFigure };

/** What the last iterations of a solve that stopped at the iteration cap did. */
export interface StallReading {
  /** Every load, latency and error share stayed within 1%, and the next iteration asked for no more. */
  isClose: boolean;
  movement: Movement | undefined;
  /** The share of the requests of the clients that is answered, where it moved by 1 point or more. */
  answeredShare: { lowestShare: number; highestShare: number } | undefined;
  cause: StallCause | undefined;
}

export interface StallDesign {
  /** In file order, which breaks a tie. */
  nodeIds: readonly string[];
  /** In file order, which breaks a tie. */
  edges: readonly Edge[];
  clientNodeIds: ReadonlySet<string>;
}

interface Spread {
  lowest: number;
  highest: number;
  share: number;
}

const sumRates = (rates: ReadonlyMap<string, number> | undefined): number =>
  [...(rates?.values() ?? [])].reduce((sum, rate) => sum + rate, 0);

const getHighestRate = (rates: ReadonlyMap<string, number> | undefined): number =>
  Math.max(0, ...(rates?.values() ?? []));

const toSpread = (values: readonly number[], floor: number, smallest: number): Spread => {
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  const range = highest - lowest;
  return {
    lowest,
    highest,
    share: range < floor ? 0 : range / Math.max(smallest, Math.abs(highest)),
  };
};

const toAbsoluteSpread = (values: readonly number[]): Spread => {
  const lowest = Math.min(...values);
  const highest = Math.max(...values);
  return { lowest, highest, share: highest - lowest };
};

const findAskedShare = (
  iterations: readonly IterationRecord[],
  nodeIds: readonly string[],
): number =>
  Math.max(
    0,
    ...iterations.flatMap((iteration) =>
      nodeIds.map((nodeId) => {
        const offeredRps = sumRates(iteration.offered.get(nodeId));
        const askedRps = sumRates(iteration.undamped.get(nodeId));
        const differenceRps = Math.abs(offeredRps - askedRps);
        return differenceRps < LOAD_FLOOR_RPS
          ? 0
          : differenceRps / Math.max(SMALLEST_LOAD_RPS, offeredRps, askedRps);
      }),
    ),
  );

const isSameShare = (left: number, right: number): boolean =>
  Math.abs(left - right) <=
  SAME_ITERATION_SHARE * Math.max(SMALLEST_LOAD_RPS, Math.abs(left), Math.abs(right));

const PERIODS = Array.from({ length: LONGEST_PERIOD }, (_, index) => index + 1);

const findPeriod = (loads: readonly (readonly number[])[]): number | undefined =>
  PERIODS.find((period) =>
    loads
      .slice(period)
      .every((iteration, index) =>
        iteration.every((load, position) =>
          isSameShare(load, loads[index]?.[position] ?? Number.NaN),
        ),
      ),
  );

const findWidest = (
  nodeIds: readonly string[],
  spreads: ReadonlyMap<string, Spread>,
): string | undefined =>
  nodeIds.reduce<string | undefined>((widest, nodeId) => {
    const share = spreads.get(nodeId)?.share ?? 0;
    return share > (widest === undefined ? 0 : (spreads.get(widest)?.share ?? 0)) ? nodeId : widest;
  }, undefined);

const findAnsweredShares = (
  iterations: readonly IterationRecord[],
  clientNodeIds: ReadonlySet<string>,
): number[] =>
  iterations.flatMap((iteration) => {
    const totals = [...clientNodeIds].reduce(
      (sums, nodeId) =>
        [...(iteration.facts.errorRateByNodeRequestClass.get(nodeId) ?? [])].reduce(
          (inner, [requestClassId, errorRate]) => {
            const rps = iteration.offered.get(nodeId)?.get(requestClassId) ?? 0;
            return {
              offeredRps: inner.offeredRps + rps,
              answeredRps: inner.answeredRps + rps * (1 - errorRate),
            };
          },
          sums,
        ),
      { offeredRps: 0, answeredRps: 0 },
    );
    return totals.offeredRps > 0 ? [totals.answeredRps / totals.offeredRps] : [];
  });

const canReachItself = (nodeId: string, edges: readonly Edge[]): boolean => {
  const visit = (frontier: readonly string[], seen: ReadonlySet<string>): boolean => {
    const reached = edges
      .filter((edge) => frontier.includes(edge.from.nodeId))
      .map((edge) => edge.to.nodeId);
    if (reached.includes(nodeId)) return true;

    const unseen = [...new Set(reached)].filter((reachedId) => !seen.has(reachedId));
    return unseen.length > 0 && visit(unseen, new Set([...seen, ...unseen]));
  };
  return visit([nodeId], new Set());
};

const toMovement = (
  nodeId: string,
  figure: MovingFigure,
  { lowest, highest }: Spread,
  loadKind: "load-jumps" | "load-moves",
): Movement => {
  switch (figure) {
    case "load":
      return { kind: loadKind, nodeId, lowestRps: lowest, highestRps: highest };
    case "p50":
    case "p99":
      return { kind: "latency", nodeId, quantile: figure, lowestMs: lowest, highestMs: highest };
    case "errors":
      return { kind: "errors", nodeId, lowestErrorShare: lowest, highestErrorShare: highest };
  }
};

/**
 * Reads the last iterations of a solve that stopped at the iteration cap: whether its figures are close
 * to an end value, how they move, and what in the design makes them move.
 */
export const readLastIterations = (
  iterations: readonly IterationRecord[],
  { nodeIds, edges, clientNodeIds }: StallDesign,
): StallReading => {
  const buildSpreads = (
    read: (iteration: IterationRecord, nodeId: string) => number,
    toNodeSpread: (values: readonly number[]) => Spread,
  ): ReadonlyMap<string, Spread> =>
    new Map(
      nodeIds.map((nodeId) => [
        nodeId,
        toNodeSpread(iterations.map((iteration) => read(iteration, nodeId))),
      ]),
    );
  const toLoadSpread = (values: readonly number[]) =>
    toSpread(values, LOAD_FLOOR_RPS, SMALLEST_LOAD_RPS);
  const toLatencySpread = (values: readonly number[]) =>
    toSpread(values, LATENCY_FLOOR_MS, LATENCY_FLOOR_MS);
  const spreads: Record<MovingFigure, ReadonlyMap<string, Spread>> = {
    load: buildSpreads(
      (iteration, nodeId) => sumRates(iteration.offered.get(nodeId)),
      toLoadSpread,
    ),
    p50: buildSpreads(
      (iteration, nodeId) =>
        getHighestRate(iteration.facts.latencyP50ByNodeRequestClass.get(nodeId)),
      toLatencySpread,
    ),
    p99: buildSpreads(
      (iteration, nodeId) => getHighestRate(iteration.facts.latencyByNodeRequestClass.get(nodeId)),
      toLatencySpread,
    ),
    errors: buildSpreads(
      (iteration, nodeId) =>
        getHighestRate(iteration.facts.errorRateByNodeRequestClass.get(nodeId)),
      toAbsoluteSpread,
    ),
  };
  const findWidestShare = (figure: MovingFigure): number =>
    Math.max(0, ...[...spreads[figure].values()].map((spread) => spread.share));

  const isClose =
    (["load", "p50", "p99", "errors"] as const).every(
      (figure) => findWidestShare(figure) <= MOVED_SHARE,
    ) && findAskedShare(iterations, nodeIds) <= MOVED_SHARE;

  const movedFigure =
    findWidestShare("load") > MOVED_SHARE
      ? "load"
      : (["p50", "p99", "errors"] as const).find((figure) => findWidestShare(figure) > MOVED_SHARE);
  const shownFigure: MovingFigure = movedFigure ?? "load";
  const mostMovingId = findWidest(nodeIds, spreads[shownFigure]);
  const mostMovingSpread =
    mostMovingId === undefined ? undefined : spreads[shownFigure].get(mostMovingId);
  const loadKind =
    findPeriod(
      iterations.map((iteration) =>
        nodeIds.map((nodeId) => sumRates(iteration.offered.get(nodeId))),
      ),
    ) === 2
      ? "load-jumps"
      : "load-moves";
  const movement =
    mostMovingId === undefined || mostMovingSpread === undefined
      ? undefined
      : toMovement(mostMovingId, shownFigure, mostMovingSpread, loadKind);

  const answered = toAbsoluteSpread(findAnsweredShares(iterations, clientNodeIds));
  const answeredShare =
    Number.isFinite(answered.share) && answered.share >= MOVED_SHARE
      ? { lowestShare: answered.lowest, highestShare: answered.highest }
      : undefined;

  const loadSpreads = spreads.load;
  const isMoving = (nodeId: string) => (loadSpreads.get(nodeId)?.share ?? 0) > MOVED_SHARE;
  const scaledIds = nodeIds.filter(
    (nodeId) => new Set(iterations.map((iteration) => iteration.replicas.get(nodeId))).size > 1,
  );
  const scaler = findWidest(scaledIds, loadSpreads) ?? scaledIds[0];
  const retried = edges.find(
    (edge) =>
      edge.retry !== undefined &&
      (isMoving(edge.from.nodeId) || isMoving(edge.to.nodeId)) &&
      iterations.some(
        (iteration) =>
          getHighestRate(iteration.facts.errorRateByNodeRequestClass.get(edge.to.nodeId)) >
          MOVED_SHARE,
      ),
  );
  const loopIds = nodeIds.filter((nodeId) => isMoving(nodeId) && canReachItself(nodeId, edges));

  const cause: StallCause | undefined =
    scaler !== undefined
      ? { kind: "scaler", nodeId: scaler }
      : retried !== undefined
        ? {
            kind: "retried-into-refusing",
            callerId: retried.from.nodeId,
            targetId: retried.to.nodeId,
          }
        : loopIds.length > 0
          ? { kind: "loop", nodeIds: loopIds }
          : mostMovingId === undefined
            ? undefined
            : { kind: "most-moving", nodeId: mostMovingId, figure: shownFigure };

  return { isClose, movement, answeredShare, cause };
};
