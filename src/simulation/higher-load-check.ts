import { isConverged, type SolveResult } from "kzkt/simulation/output";

/** The traffic multiples a fix preview also solves at, above the one on the slider. */
const CHECK_TRAFFIC_FACTORS = [2, 4, 6, 8];

type CheckedSolve = Pick<SolveResult, "system" | "status" | "retryStorm">;

/** The smallest drop in served traffic, as a share, that the check reports. */
const REPORTED_LOSS_SHARE = 0.01;

export interface CheckedRung {
  trafficFactor: number;
  current: CheckedSolve;
  candidate: CheckedSolve;
}

/** The loss over a set of checked multiples. */
export interface LoadLoss {
  /** The lowest of the multiples where the fix serves less than the design does now. */
  fromTrafficFactor: number;
  lossShareAtFrom: number;
  /** The largest loss at that multiple or above it. */
  worstLossShare: number;
}

/** What a fix loses at higher traffic. At least one of the two is there. */
export interface HigherLoadLoss {
  /** The loss below the first multiple where the fix loses requests to a retry storm. */
  beforeStorm: LoadLoss | undefined;
  /** The loss from that multiple up. */
  inStorm: LoadLoss | undefined;
}

export const listCheckTrafficFactors = (currentTrafficFactor: number): number[] =>
  CHECK_TRAFFIC_FACTORS.filter((trafficFactor) => trafficFactor > currentTrafficFactor);

const getServedRps = (system: SolveResult["system"]): number =>
  system.totalRps * (1 - system.errorRate);

interface RungLoss {
  trafficFactor: number;
  lossShare: number;
  isInStorm: boolean;
}

/** The first and the largest loss of the multiples, which are in the order of the traffic. */
const summariseLosses = (losses: readonly RungLoss[]): LoadLoss | undefined => {
  const fromIndex = losses.findIndex((loss) => loss.lossShare >= REPORTED_LOSS_SHARE);
  const from = losses[fromIndex];
  if (from === undefined) return undefined;

  const worstLossShare = Math.max(...losses.slice(fromIndex).map((loss) => loss.lossShare));
  return {
    fromTrafficFactor: from.trafficFactor,
    lossShareAtFrom: from.lossShare,
    worstLossShare,
  };
};

/**
 * Where a fix starts to serve less than the design does without it, over the multiples above the
 * slider, or nothing where it serves no less at any of them. A multiple where either solve did not
 * settle says nothing: its figures are where the iteration stopped, not an answer.
 */
export const findHigherLoadLoss = (rungs: readonly CheckedRung[]): HigherLoadLoss | undefined => {
  const losses = rungs
    .filter((rung) => isConverged(rung.current) && isConverged(rung.candidate))
    .map((rung) => {
      const currentRps = getServedRps(rung.current.system);
      const candidateRps = getServedRps(rung.candidate.system);
      const lossShare = currentRps > 0 ? (currentRps - candidateRps) / currentRps : 0;
      const isInStorm = rung.candidate.retryStorm?.state === "retry-storm";
      return { trafficFactor: rung.trafficFactor, lossShare, isInStorm };
    })
    .sort((left, right) => left.trafficFactor - right.trafficFactor);

  const stormIndex = losses.findIndex(
    (loss) => loss.isInStorm && loss.lossShare >= REPORTED_LOSS_SHARE,
  );
  const stormStart = stormIndex === -1 ? losses.length : stormIndex;
  const beforeStorm = summariseLosses(losses.slice(0, stormStart));
  const inStorm = summariseLosses(losses.slice(stormStart));
  return beforeStorm || inStorm ? { beforeStorm, inStorm } : undefined;
};
