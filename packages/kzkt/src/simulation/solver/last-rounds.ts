import type { SettleRound } from "./graph";
import type { Edge } from "kzkt/design/design";

/** Past this share of its own size, a figure still moved. */
const MOVED_SHARE = 0.01;
/** A spread of a load below this many requests a second is no move. */
const LOAD_FLOOR_RPS = 1e-6;
/** A spread of a latency below this is no move. */
const LATENCY_FLOOR_MS = 0.05;
/** A load at or below this counts as this, so that a share of almost nothing is not a large share. */
const SMALLEST_LOAD_RPS = 1e-3;
/** Two rounds are the same where each load is within this share of the other. */
const SAME_ROUND_SHARE = 1e-3;
/** The longest repeat that is looked for. */
const LONGEST_PERIOD = 8;

export type MovingFigure = "load" | "p50" | "p99" | "errors";

/** The node whose figure moved the most in the last rounds, with the lowest and highest value. */
export interface MostMovingNode {
  nodeId: string;
  figure: MovingFigure;
  lowest: number;
  highest: number;
}

export type LastRoundsCause =
  | { kind: "scaler"; nodeId: string }
  | { kind: "retried-into-refusing"; callerId: string; targetId: string }
  | { kind: "loop"; nodeIds: readonly string[] }
  | { kind: "most-moving"; nodeId: string; figure: MovingFigure };

/** What the last rounds of a solve that stopped at the iteration cap did. */
export interface LastRoundsReading {
  /** Every load, latency and error share stayed within 1%, and the next round asked for no more. */
  isClose: boolean;
  /** Each round repeats the one two before it. */
  isTwoValues: boolean;
  mostMoving: MostMovingNode | undefined;
  /** The share of the requests of the clients that is answered, where it moved by 1 point or more. */
  answeredShare: { lowest: number; highest: number } | undefined;
  cause: LastRoundsCause | undefined;
}

export interface LastRoundsDesign {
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

const findAskedShare = (rounds: readonly SettleRound[], nodeIds: readonly string[]): number =>
  Math.max(
    0,
    ...rounds.flatMap((round) =>
      nodeIds.map((nodeId) => {
        const offeredRps = sumRates(round.offered.get(nodeId));
        const askedRps = sumRates(round.undamped.get(nodeId));
        const differenceRps = Math.abs(offeredRps - askedRps);
        return differenceRps < LOAD_FLOOR_RPS
          ? 0
          : differenceRps / Math.max(SMALLEST_LOAD_RPS, offeredRps, askedRps);
      }),
    ),
  );

const isSameShare = (left: number, right: number): boolean =>
  Math.abs(left - right) <=
  SAME_ROUND_SHARE * Math.max(SMALLEST_LOAD_RPS, Math.abs(left), Math.abs(right));

const PERIODS = Array.from({ length: LONGEST_PERIOD }, (_, index) => index + 1);

const findPeriod = (loads: readonly (readonly number[])[]): number | undefined =>
  PERIODS.find((period) =>
    loads
      .slice(period)
      .every((round, index) =>
        round.every((load, position) => isSameShare(load, loads[index]?.[position] ?? Number.NaN)),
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
  rounds: readonly SettleRound[],
  clientNodeIds: ReadonlySet<string>,
): number[] =>
  rounds.flatMap((round) => {
    const totals = [...clientNodeIds].reduce(
      (sums, nodeId) =>
        [...(round.facts.errorRateByNodeRequestClass.get(nodeId) ?? [])].reduce(
          (inner, [requestClassId, errorRate]) => {
            const rps = round.offered.get(nodeId)?.get(requestClassId) ?? 0;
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

/**
 * Reads the last rounds of a solve that stopped at the iteration cap: whether its figures are close
 * to an end value, how they move, and what in the design makes them move.
 */
export const readLastRounds = (
  rounds: readonly SettleRound[],
  { nodeIds, edges, clientNodeIds }: LastRoundsDesign,
): LastRoundsReading => {
  const spreadsOf = (
    read: (round: SettleRound, nodeId: string) => number,
    toNodeSpread: (values: readonly number[]) => Spread,
  ): ReadonlyMap<string, Spread> =>
    new Map(
      nodeIds.map((nodeId) => [nodeId, toNodeSpread(rounds.map((round) => read(round, nodeId)))]),
    );
  const toLoadSpread = (values: readonly number[]) =>
    toSpread(values, LOAD_FLOOR_RPS, SMALLEST_LOAD_RPS);
  const toLatencySpread = (values: readonly number[]) =>
    toSpread(values, LATENCY_FLOOR_MS, LATENCY_FLOOR_MS);
  const spreads: Record<MovingFigure, ReadonlyMap<string, Spread>> = {
    load: spreadsOf((round, nodeId) => sumRates(round.offered.get(nodeId)), toLoadSpread),
    p50: spreadsOf(
      (round, nodeId) => getHighestRate(round.facts.latencyP50ByNodeRequestClass.get(nodeId)),
      toLatencySpread,
    ),
    p99: spreadsOf(
      (round, nodeId) => getHighestRate(round.facts.latencyByNodeRequestClass.get(nodeId)),
      toLatencySpread,
    ),
    errors: spreadsOf(
      (round, nodeId) => getHighestRate(round.facts.errorRateByNodeRequestClass.get(nodeId)),
      toAbsoluteSpread,
    ),
  };
  const widestShare = (figure: MovingFigure): number =>
    Math.max(0, ...[...spreads[figure].values()].map((spread) => spread.share));

  const isClose =
    (["load", "p50", "p99", "errors"] as const).every(
      (figure) => widestShare(figure) <= MOVED_SHARE,
    ) && findAskedShare(rounds, nodeIds) <= MOVED_SHARE;

  const movedFigure =
    widestShare("load") > MOVED_SHARE
      ? "load"
      : (["p50", "p99", "errors"] as const).find((figure) => widestShare(figure) > MOVED_SHARE);
  const shownFigure: MovingFigure = movedFigure ?? "load";
  const mostMovingId = findWidest(nodeIds, spreads[shownFigure]);
  const mostMovingSpread =
    mostMovingId === undefined ? undefined : spreads[shownFigure].get(mostMovingId);
  const mostMoving =
    mostMovingId === undefined || mostMovingSpread === undefined
      ? undefined
      : {
          nodeId: mostMovingId,
          figure: shownFigure,
          lowest: mostMovingSpread.lowest,
          highest: mostMovingSpread.highest,
        };

  const answered = toAbsoluteSpread(findAnsweredShares(rounds, clientNodeIds));
  const answeredShare =
    Number.isFinite(answered.share) && answered.share >= MOVED_SHARE
      ? { lowest: answered.lowest, highest: answered.highest }
      : undefined;

  const loadSpreads = spreads.load;
  const isMoving = (nodeId: string) => (loadSpreads.get(nodeId)?.share ?? 0) > MOVED_SHARE;
  const scaledIds = nodeIds.filter(
    (nodeId) => new Set(rounds.map((round) => round.replicas.get(nodeId))).size > 1,
  );
  const scaler = findWidest(scaledIds, loadSpreads) ?? scaledIds[0];
  const retried = edges.find(
    (edge) =>
      edge.retry !== undefined &&
      (isMoving(edge.from.nodeId) || isMoving(edge.to.nodeId)) &&
      rounds.some(
        (round) =>
          getHighestRate(round.facts.errorRateByNodeRequestClass.get(edge.to.nodeId)) > MOVED_SHARE,
      ),
  );
  const loopIds = nodeIds.filter((nodeId) => isMoving(nodeId) && canReachItself(nodeId, edges));

  const cause: LastRoundsCause | undefined =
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
          : mostMoving && {
              kind: "most-moving",
              nodeId: mostMoving.nodeId,
              figure: mostMoving.figure,
            };

  return {
    isClose,
    isTwoValues:
      findPeriod(
        rounds.map((round) => nodeIds.map((nodeId) => sumRates(round.offered.get(nodeId)))),
      ) === 2,
    mostMoving,
    answeredShare,
    cause,
  };
};
