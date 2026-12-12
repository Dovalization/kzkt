/** Relative width at which the search for a ceiling stops. */
const CEILING_TOLERANCE = 1e-7;
const MAX_CEILING_TRIALS = 100;

/**
 * How far below a step of what it waits on a node's ceiling stays.
 *
 * Where a callee's queue fills, or its own pool binds, the caller's hold jumps
 * by the callee's whole queue, and the caller's ceiling sits on that step. A
 * settled load is only within the stop tolerance of the fixed point, so a
 * ceiling exactly on the step lets rounding put the callee on either side of
 * it. Ten times the relative tolerance of the stop rule keeps the callee below.
 * A smooth ceiling, with no step under it, is not moved.
 */
export const STEP_MARGIN = 1e-3;

/** The trials above a rate that keeps up before the search tries the rate asked. */
const MAX_TRIALS_ABOVE = 3;

/** Relative width at which the search for a ceiling on a step stops. */
const STEP_TOLERANCE = 1e-5;
const STALLED_TRIALS = 2;

/** How far on each side of a rate where a node waited on changes state the search tries. */
const SWITCH_OFFSET = STEP_TOLERANCE / 4;

/** Where a search closed, and whether a step held it there. */
export interface CeilingSearchRoot {
  rps: number;
  isOnStep: boolean;
}

/**
 * What one round has learned about a node's ceiling: a rate where its pool
 * keeps up, a rate where it falls short, and the ceiling between them once a
 * caller or the node itself needed it.
 */
export interface PoolSearch {
  getTrial: ((throughputRps: number) => Point) | undefined;
  /** No ceiling lies below any rate up to this one. */
  clearTo: number;
  keepsUp?: Point;
  fallsShort?: Point;
  /** Where the search closed, before a ceiling on a step backs off. */
  root?: CeilingSearchRoot;
  /**
   * The callee whose queue the search closed against: the one that fills just
   * above a root on a step, or the fullest one already full at any other root.
   */
  stepNodeId?: string;
  ceiling?: number;
}

/**
 * A rate a node's pool was tried at, its excess there, and where each node it
 * waits on stood against the thresholds its state changes at.
 */
export interface Point {
  trialRps: number;
  excess: number;
  /** In the same order in every trial of one node, so two points compare entry by entry. */
  switches?: readonly Switch[];
}

/**
 * A node's load against the next threshold its state changes at: its queue
 * fills at its rate, its pool binds at its ceiling, and an autoscaled fleet
 * adds a replica.
 */
export interface Switch {
  load: number;
  at: number;
  /** The node whose queue fills here. Absent for a pool or a fleet. */
  queueOf?: string;
}

export interface PoolCeilingBracket {
  low: Point;
  high?: Point;
}

/**
 * A bracket that holds the node's ceiling where its pool falls short of `demandRps`,
 * or the root alone where one trial lands on it, or nothing where the pool
 * keeps up at `demandRps`.
 *
 * It looks at the root of the round before first, where that lies between what
 * is known to keep up and the rate asked. Otherwise it tries the rate asked,
 * and only a pool that falls short there gets a search.
 */
export const findPoolCeilingBracket = (
  getTrial: (trialRps: number) => Point,
  search: PoolSearch,
  start: CeilingSearchRoot | undefined,
  demandRps: number,
): PoolCeilingBracket | undefined => {
  const known =
    search.fallsShort && search.fallsShort.trialRps <= demandRps ? search.fallsShort : undefined;
  if (
    !known &&
    start !== undefined &&
    start.rps > (search.keepsUp?.trialRps ?? 0) &&
    start.rps < demandRps
  ) {
    const atStart = getTrial(start.rps);
    if (atStart.excess < 0) {
      search.fallsShort = atStart;
      return findBracketBelow(atStart, getTrial, search, start.isOnStep);
    }
    if (atStart.excess < CEILING_TOLERANCE * start.rps) return { low: atStart };
    return findBracketAbove(atStart, getTrial, search, demandRps, start.isOnStep, 0);
  }

  const atAsk = known ?? getTrial(demandRps);
  if (atAsk.excess >= 0) {
    search.keepsUp = atAsk;
    return undefined;
  }
  search.fallsShort = atAsk;
  return { low: search.keepsUp ?? findBracketLowEnd(getTrial, atAsk, 0), high: atAsk };
};

/**
 * The bracket above a rate that keeps up. A pool is no faster at a higher rate,
 * so it falls short at any rate above its own rate at the trial, and that rate
 * is the next one tried, or the rate asked where that is lower. A root that
 * stood on a step is tried `STEP_TOLERANCE` above first: a step that has not
 * moved closes there.
 */
const findBracketAbove = (
  low: Point,
  getTrial: (trialRps: number) => Point,
  search: PoolSearch,
  demandRps: number,
  wasOnStep: boolean,
  trials: number,
): PoolCeilingBracket | undefined => {
  const trialRps = wasOnStep ? low.trialRps * (1 + STEP_TOLERANCE) : low.trialRps + low.excess;
  if (trialRps >= demandRps || trials >= MAX_TRIALS_ABOVE) {
    const atAsk = getTrial(demandRps);
    if (atAsk.excess >= 0) {
      search.keepsUp = atAsk;
      return undefined;
    }
    search.fallsShort = atAsk;
    return { low, high: atAsk };
  }

  const next = getTrial(trialRps);
  if (next.excess < 0) {
    search.fallsShort = next;
    return { low, high: next };
  }
  if (next.excess < CEILING_TOLERANCE * trialRps) return { low: next };

  return findBracketAbove(next, getTrial, search, demandRps, false, trials + 1);
};

/**
 * The bracket below a rate that falls short. The pool keeps up at its own rate
 * at the failed trial, so that rate is the low end. A root that stood on a
 * step is tried `STEP_TOLERANCE` below first: a step that has not moved closes
 * there.
 */
const findBracketBelow = (
  high: Point,
  getTrial: (trialRps: number) => Point,
  search: PoolSearch,
  wasOnStep: boolean,
): PoolCeilingBracket => {
  if (wasOnStep) {
    const beside = getTrial(high.trialRps * (1 - STEP_TOLERANCE));
    if (beside.excess >= 0) {
      return beside.excess < CEILING_TOLERANCE * beside.trialRps
        ? { low: beside }
        : { low: beside, high };
    }
    search.fallsShort = beside;
    return findBracketBelow(beside, getTrial, search, false);
  }

  const { keepsUp } = search;
  const isKnownHigher = keepsUp !== undefined && keepsUp.trialRps >= high.trialRps + high.excess;
  return { low: isKnownHigher ? keepsUp : findBracketLowEnd(getTrial, high, 0), high };
};

/**
 * A rate below one that falls short, at which the pool keeps up. The pool's
 * rate at the failed trial is the first rate tried: a hold does not shorten
 * with more load, so the pool is at least that fast at any lower rate.
 */
const findBracketLowEnd = (
  getTrial: (trialRps: number) => Point,
  fallsShort: Point,
  trials: number,
): Point => {
  const poolRps = fallsShort.trialRps + fallsShort.excess;
  if (trials >= 2 || !(poolRps > 0 && poolRps < fallsShort.trialRps)) return getTrial(0);
  const atPoolRate = getTrial(poolRps);

  return atPoolRate.excess >= 0 ? atPoolRate : findBracketLowEnd(getTrial, atPoolRate, trials + 1);
};

interface Bracket {
  low: Point;
  high: Point;
  /** The Illinois weights: the secant reads the excess of each end times its weight. */
  weightLow: number;
  weightHigh: number;
  lastMoved: "low" | "high" | undefined;
  /** How many steps in a row did not halve the excess at the end that they moved. */
  stalled: number;
}

/**
 * The rates inside the bracket at which a node waited on changes state, in
 * order, each read off a line through where the node stood at each end. Load is
 * linear in the rate tried while no node between sheds or binds, so the line is
 * exact there.
 */
const listSwitchRps = (low: Point, high: Point): number[] =>
  (high.switches ?? [])
    .flatMap((atHigh, index) => {
      const atLow = low.switches?.[index];
      const threshold = Math.min(atLow?.at ?? Infinity, atHigh.at);
      if (!atLow || atHigh.load < threshold || atLow.load >= threshold) return [];
      const rps =
        low.trialRps +
        ((threshold - atLow.load) * (high.trialRps - low.trialRps)) / (atHigh.load - atLow.load);
      return rps > low.trialRps && rps < high.trialRps ? [rps] : [];
    })
    .sort((left, right) => left - right);

/**
 * The highest rate in the bracket at which the excess is not negative, with
 * the excess there.
 *
 * Illinois false position, with a bisection every fourth trial, and always on
 * the side where the pool keeps up. The pool's rate falls in a step where a
 * node it waits on fills its queue or binds its pool, and the search must end
 * below that step, never on it. So where such changes lie in the bracket the
 * search tries each side of the middle one first: a step there closes in two
 * trials, and otherwise half of the changes leave the bracket. A step that no switch explains
 * stalls the secant, and after two trials that do not halve the excess the
 * search halves the bracket. On a step it stops at `STEP_TOLERANCE`, and the
 * rate it gives is the lowest change left in the bracket, read off the line
 * and not off a trial, so the same step gives the same rate in each round. A
 * line that reaches zero above a change tries its upper side first: a pool
 * that keeps up there has no step at the change.
 */
export const findPoolCeilingPoint = (
  getTrial: (trialRps: number) => Point,
  bracket: Bracket,
  trialIndex = 0,
): Point => {
  const { low, high, weightLow, weightHigh, lastMoved, stalled } = bracket;
  if (low.excess < CEILING_TOLERANCE * low.trialRps) return low;
  const isStalled = stalled >= STALLED_TRIALS;
  const inside = listSwitchRps(low, high);
  const switchRps = inside[Math.floor((inside.length - 1) / 2)];
  const isStep = low.excess > STEP_MARGIN * low.trialRps && (isStalled || switchRps !== undefined);
  const tolerance = isStep ? STEP_TOLERANCE : CEILING_TOLERANCE;
  if (
    trialIndex >= MAX_CEILING_TRIALS ||
    high.trialRps - low.trialRps <= tolerance * high.trialRps
  ) {
    const belowStep = (inside[0] ?? 0) * (1 - SWITCH_OFFSET);
    return isStep && belowStep > low.trialRps ? { trialRps: belowStep, excess: low.excess } : low;
  }

  const weightedLow = low.excess * weightLow;
  const secant =
    low.trialRps -
    (weightedLow * (high.trialRps - low.trialRps)) / (high.excess * weightHigh - weightedLow);
  const besideSwitch =
    switchRps === undefined
      ? undefined
      : (secant >= switchRps
          ? [switchRps * (1 + SWITCH_OFFSET), switchRps * (1 - SWITCH_OFFSET)]
          : [switchRps * (1 - SWITCH_OFFSET), switchRps * (1 + SWITCH_OFFSET)]
        ).find((rps) => rps > low.trialRps && rps < high.trialRps);
  const trialRps =
    besideSwitch ??
    (!isStalled && trialIndex % 4 !== 3 && secant > low.trialRps && secant < high.trialRps
      ? secant
      : (low.trialRps + high.trialRps) / 2);
  const here = getTrial(trialRps);
  const isBesideSwitch = besideSwitch !== undefined;

  if (here.excess >= 0) {
    if (here.excess < CEILING_TOLERANCE * trialRps) return here;
    return findPoolCeilingPoint(
      getTrial,
      {
        low: here,
        high,
        weightLow: 1,
        weightHigh: lastMoved === "low" && !isBesideSwitch ? weightHigh / 2 : 1,
        lastMoved: isBesideSwitch ? undefined : "low",
        stalled: !isBesideSwitch && here.excess > low.excess / 2 ? stalled + 1 : 0,
      },
      trialIndex + 1,
    );
  }

  return findPoolCeilingPoint(
    getTrial,
    {
      low,
      high: here,
      weightLow: lastMoved === "high" && !isBesideSwitch ? weightLow / 2 : 1,
      weightHigh: 1,
      lastMoved: isBesideSwitch ? undefined : "high",
      stalled: !isBesideSwitch && here.excess < high.excess / 2 ? stalled + 1 : 0,
    },
    trialIndex + 1,
  );
};
