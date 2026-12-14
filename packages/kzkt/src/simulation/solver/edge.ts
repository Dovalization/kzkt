import {
  getRatesAt,
  getRequestClassValue,
  getRequestClassValueOr,
  listDeclaredValues,
} from "./by-request-class";
import { pow } from "./correctly-rounded";
import { clampRate, EPSILON, exceedance, maxOfN, type Track, TRACKS } from "./lognormal";
import { fitRetriedWait, isRetried, type QuantileFunction } from "./retry-wait";

import type { DesignIndex, RetriedWaits } from "./design-index";
import type { Flow } from "./graph";
import type { ResolvedCapacity } from "./node";
import type { Edge, RetryPolicy } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { EdgeState } from "kzkt/simulation/output";

export const isAwaited = (edge: Edge): boolean => edge.mode === "sync" || edge.awaited === true;

/**
 * Independent ways of failing, combined.
 *
 * `1 − Π(1 − r)`: the chance that at least one of them happens. Independence is
 * the simplification — in practice a node that is shedding is usually also slow,
 * so its error rate and its timeout rate are correlated and this slightly
 * overstates the total. Named here rather than hidden, and the direction is the
 * safe one for a tool meant to find problems.
 */
export const combineErrorRates = (...rates: number[]): number =>
  1 - rates.reduce((surviving, rate) => surviving * (1 - clampRate(rate)), 1);

export const getRetriedShare = (
  unbudgetedMultiplier: number,
  budgetShare: number | undefined,
): number => {
  if (budgetShare === undefined || !Number.isFinite(budgetShare)) return 1;

  const retries = unbudgetedMultiplier - 1;
  if (retries <= 0) return 1;

  return Math.min(1, Math.max(0, budgetShare) / retries);
};

export function getAmplification(
  errorRate: number,
  attempts: number,
  retryBudgetShare?: number,
): number {
  const unbudgeted = unbudgetedMultiplier(clampRate(errorRate), Math.floor(attempts));
  const permitted = getRetriedShare(unbudgeted, retryBudgetShare);

  return 1 + permitted * (unbudgeted - 1);
}

function unbudgetedMultiplier(probability: number, attempts: number): number {
  if (attempts <= 1) return 1;
  if (probability <= 0) return 1;
  // The closed form divides by `1 − p`, which is catastrophic near p = 1 long
  // before it is zero. The limit there is the budget itself, so take it early
  // rather than dividing two numbers that are both approaching nothing.
  if (probability >= 1 - EPSILON) return attempts;

  return (1 - pow(probability, attempts)) / (1 - probability);
}

export function getResidualErrorRate(
  errorRate: number,
  attempts: number,
  retryBudgetShare?: number,
): number {
  const probability = clampRate(errorRate);
  const wholeAttempts = Math.max(1, Math.floor(attempts));
  const spent = pow(probability, wholeAttempts);

  const permitted = getRetriedShare(
    unbudgetedMultiplier(probability, Math.floor(attempts)),
    retryBudgetShare,
  );

  // The same two populations `getAmplification` weighs, failing at their own
  // rates: a request that was allowed its retries fails at `p^N`, one that was
  // refused them fails at `p`. Reading the fraction from the SAME function is
  // what stops load and failure disagreeing about how many calls were made —
  // the property `getEdgeWaitMs` already argues for on the latency side.
  return permitted * spent + (1 - permitted) * probability;
}

export const getFanoutErrorRate = (residual: number, fanout: number): number =>
  1 - pow(1 - residual, fanout);

export function attenuateResidual(residual: number, fallback: Edge["fallback"]): number {
  return fallback === "stale-cache" || fallback === "default-value" ? 0 : residual;
}

export const getBreakerOpenShare = (edge: Edge): number => edge.circuitBreaker?.openShare ?? 0;

export const getForwardedShare = (
  component: ComponentDefinition | undefined,
  resolved: ResolvedCapacity | undefined,
  isWriteRequestClass: boolean,
): number =>
  component?.archetype === "cache" && !isWriteRequestClass ? 1 - (resolved?.hitRate ?? 0) : 1;

/**
 * Two readers now — the latency walk, which uses it to decide whether a child can hold a quantile,
 * and `buildEdgeStates`, which uses it to decide which sibling sets the caller's wait. They have to
 * agree or the number an edge reports and the number its caller reports would come from different
 * sets of children.
 *
 * `getEdgeBaseRps` below does the same multiplication inline rather than
 * calling this. That is on purpose: floating-point multiplication is not
 * associative, so factoring it out would regroup `served × forwarded × fanout ×
 * share` and could move a settled number in its last bits. This function is
 * additive; it does not get to reorder anything that already ships.
 */
export function getEdgeReach(
  edge: Edge,
  requestClassId: string,
  sourceComponent: ComponentDefinition | undefined,
  sourceResolved: ResolvedCapacity | undefined,
  isWriteRequestClass: boolean,
): number {
  if (edge.carries && !edge.carries.includes(requestClassId)) return 0;

  return (
    getForwardedShare(sourceComponent, sourceResolved, isWriteRequestClass) *
    getRequestClassValueOr<number>(edge.trafficShare, requestClassId, 1)
  );
}

export function getEdgeBaseRps(
  edge: Edge,
  requestClassId: string,
  servedFromSource: number,
  sourceComponent: ComponentDefinition | undefined,
  sourceResolved: ResolvedCapacity | undefined,
  isWriteRequestClass: boolean,
): number {
  if (edge.carries && !edge.carries.includes(requestClassId)) return 0;

  const forwarded = getForwardedShare(sourceComponent, sourceResolved, isWriteRequestClass);
  const fanout = getRequestClassValueOr<number>(edge.fanout, requestClassId, 1);
  const share = getRequestClassValueOr<number>(edge.trafficShare, requestClassId, 1);

  return servedFromSource * forwarded * fanout * share * (1 - getBreakerOpenShare(edge));
}

export const getEdgeAttempts = (edge: Edge, requestClassId: string): number =>
  getRequestClassValue<RetryPolicy>(edge.retry, requestClassId)?.attempts ?? 1;

export const getEdgeRetryBudgetShare = (edge: Edge, requestClassId: string): number | undefined =>
  getRequestClassValue<RetryPolicy>(edge.retry, requestClassId)?.budgetShare;

export const getEdgeNetworkMs = (edge: Edge): number => Math.max(0, edge.networkMs ?? 0);

export interface LatencyPair {
  p50Ms: number;
  p99Ms: number;
}

export const getEdgeTimeoutRate = (
  edge: Edge,
  requestClassId: string,
  target: LatencyPair,
): number => {
  const timeoutMs = getRequestClassValue<number>(edge.timeoutMs, requestClassId);
  // No timeout means the caller waits forever — a real and common
  // configuration, not a missing value (invariant 6).
  if (timeoutMs === undefined || timeoutMs <= 0) return 0;

  const forTheTarget = timeoutMs - getEdgeNetworkMs(edge);
  if (forTheTarget <= 0) return 1;

  return exceedance(target.p50Ms, target.p99Ms, forTheTarget);
};

export const getEdgeErrorRate = (
  edge: Edge,
  requestClassId: string,
  target: LatencyPair,
  targetErrorRate: number,
): number => combineErrorRates(getEdgeTimeoutRate(edge, requestClassId, target), targetErrorRate);

export const getEdgeWaitMsByQuantile = (
  edge: Edge,
  requestClassId: string,
  call: {
    target: LatencyPair;
    errorRate: number;
    /** How many of these the caller makes at once and waits for all of. */
    parallelCalls: number;
  },
  retriedWaits: RetriedWaits,
): QuantileFunction => {
  const { target, errorRate, parallelCalls } = call;
  const timeoutMs = getRequestClassValue<number>(edge.timeoutMs, requestClassId);
  const attempts = getEdgeAttempts(edge, requestClassId);
  const networkMs = getEdgeNetworkMs(edge);
  const rejected = getBreakerOpenShare(edge);
  const parallel = Math.max(1, parallelCalls);

  const hasShedFallback = edge.fallback === "fail";
  const permitted = getRetriedShare(
    getAmplification(errorRate, attempts),
    getEdgeRetryBudgetShare(edge, requestClassId),
  );

  // One attempt, no shedding fallback, or a failure rate of zero, and the
  // answer is exact: the target's own quantile, truncated. No distribution to
  // convolve and nothing to approximate — which is what keeps every design
  // without a live retry identical to the bit, breaker or no breaker, since
  // `quantileAt` returns a stated level as stated. Everything else fits the
  // mixture ONCE, here, and reads it at each level below.
  const retried =
    isRetried(attempts, errorRate) || hasShedFallback
      ? getCachedFit(retriedWaits, { edgeId: edge.id, requestClassId, target, errorRate }, () =>
          fitRetriedWait({
            target,
            networkMs,
            timeoutMs,
            errorRate,
            attempts,
            permitted,
            hasShedFallback,
          }),
        )
      : undefined;

  return (quantile) => {
    if (quantile <= rejected) return 0;

    const surviving = (quantile - rejected) / (1 - rejected);

    if (!retried) {
      const singleWaitMs =
        networkMs +
        maxOfN(target.p50Ms, target.p99Ms, { quantile: surviving, parallelCalls: parallel });
      return timeoutMs === undefined ? singleWaitMs : Math.min(singleWaitMs, timeoutMs);
    }

    return retried(pow(surviving, 1 / parallel));
  };
};

const readOrMakeChild = <Key, Value>(map: Map<Key, Value>, key: Key, make: () => Value): Value => {
  const found = map.get(key);
  if (found !== undefined) return found;
  const made = make();
  map.set(key, made);
  return made;
};

/** `read`, with each level it is asked for kept. A map's key cannot tell −0 from 0, so −0 is read fresh. */
const memoiseByLevel = (read: (level: number) => number): QuantileFunction => {
  const waitByLevel = new Map<number, number>();
  return (level) =>
    Object.is(level, -0) ? read(level) : readOrMakeChild(waitByLevel, level, () => read(level));
};

/**
 * The fit of one retried call, made once for one solve. Within one design, the edge, the request class,
 * the target's pair and the failure rate fix everything the fit reads. The numbers are keys as
 * they are, so a hit needs the same double, and a −0 is fitted fresh.
 */
const getCachedFit = (
  retriedWaits: RetriedWaits,
  call: { edgeId: string; requestClassId: string; target: LatencyPair; errorRate: number },
  fit: () => (level: number) => number,
): QuantileFunction => {
  const { target, errorRate } = call;
  const hasNegativeZero = [target.p50Ms, target.p99Ms, errorRate].some((value) =>
    Object.is(value, -0),
  );
  if (hasNegativeZero) return fit();

  const byP50 = readOrMakeChild(
    retriedWaits,
    `${call.edgeId}\u0000${call.requestClassId}`,
    () => new Map(),
  );
  const byP99 = readOrMakeChild(byP50, target.p50Ms, () => new Map());
  const byErrorRate = readOrMakeChild(byP99, target.p99Ms, () => new Map());
  return readOrMakeChild(byErrorRate, errorRate, () => memoiseByLevel(fit()));
};

export const getEdgeWaitMs = (
  edge: Edge,
  requestClassId: string,
  call: {
    target: LatencyPair;
    errorRate: number;
    quantile: number;
    parallelCalls: number;
  },
): number => getEdgeWaitMsByQuantile(edge, requestClassId, call, new Map())(call.quantile);

interface EdgeRequestClassLoad {
  requestClassId: string;
  baseRps: number;
  attemptedRps: number;
  timeoutRate: number;
  /**
   * What the caller waits on this edge for this request class, per track.
   *
   * Reconstructed here rather than plumbed out of the recursive walk, and the
   * ingredients are the ones this function already had: the target's two walked
   * quantiles and its failure rate, both read off `flow`, through the same
   * `maxOfN` → `edgeWaitMs` the walk itself applies. `timeoutRate` and
   * `attemptedRps` above were already trusting that same equivalence, so this
   * adds a reader to a reconstruction rather than a second model. The test
   * asserts it against the walk's own `callWaitMs`.
   */
  waitMs: Record<Track, number>;
  reach: number;
}

const buildLoads = (edge: Edge, designIndex: DesignIndex, flow: Flow): EdgeRequestClassLoad[] => {
  const sourceEntry = designIndex.nodes.get(edge.from.nodeId);

  return [...getRatesAt(edge.from.nodeId, flow.served)]
    .filter(([requestClassId]) => !edge.carries || edge.carries.includes(requestClassId))
    .map(([requestClassId, servedFromSource]) => {
      const baseRps = getEdgeBaseRps(
        edge,
        requestClassId,
        servedFromSource,
        sourceEntry?.component,
        sourceEntry?.resolved,
        designIndex.writeRequestClassIds.has(requestClassId),
      );
      const stepWaitMs = flow.stepWaits.get(edge.id) ?? 0;
      const target = {
        p50Ms:
          (getRatesAt(edge.to.nodeId, flow.latencyP50ByNodeRequestClass).get(requestClassId) ?? 0) +
          stepWaitMs,
        p99Ms:
          (getRatesAt(edge.to.nodeId, flow.latencyByNodeRequestClass).get(requestClassId) ?? 0) +
          stepWaitMs,
      };
      const targetErrorRate =
        getRatesAt(edge.to.nodeId, flow.errorRateByNodeRequestClass).get(requestClassId) ?? 0;
      const errorRate = getEdgeErrorRate(edge, requestClassId, target, targetErrorRate);

      const waitAt = getEdgeWaitMsByQuantile(
        edge,
        requestClassId,
        {
          target,
          errorRate,
          parallelCalls: getRequestClassValueOr<number>(edge.fanout, requestClassId, 1),
        },
        designIndex.retriedWaits,
      );

      return {
        requestClassId,
        baseRps,
        attemptedRps:
          baseRps *
          getAmplification(
            errorRate,
            getEdgeAttempts(edge, requestClassId),
            getEdgeRetryBudgetShare(edge, requestClassId),
          ),
        timeoutRate: getEdgeTimeoutRate(edge, requestClassId, target),
        waitMs: { p50: waitAt(TRACKS.p50), p99: waitAt(TRACKS.p99) },
        reach: getEdgeReach(
          edge,
          requestClassId,
          sourceEntry?.component,
          sourceEntry?.resolved,
          designIndex.writeRequestClassIds.has(requestClassId),
        ),
      };
    });
};

const findWorstLoad = (
  loads: readonly EdgeRequestClassLoad[],
  track: Track,
): EdgeRequestClassLoad | undefined =>
  loads.reduce<EdgeRequestClassLoad | undefined>(
    (worst, load) => (worst && worst.waitMs[track] >= load.waitMs[track] ? worst : load),
    undefined,
  );

/**
 * Weighted by attempted rps rather than base: a request class being retried more
 * (because it is failing more) should dominate the edge's headline number more
 * than one contributing equal base traffic but succeeding cleanly. With no
 * `timeoutMs` anywhere every per request class rate is `0`, so this collapses to zero.
 */
const getWeightedTimeoutRate = (
  loads: readonly EdgeRequestClassLoad[],
  attemptedRps: number,
): number =>
  attemptedRps > 0
    ? loads.reduce((sum, load) => sum + load.timeoutRate * load.attemptedRps, 0) / attemptedRps
    : 0;

const buildCriticalKey = (edgeId: string, requestClassId: string, track: Track): string =>
  `${edgeId} ${requestClassId} ${track}`;

/**
 * Which edges set their caller's downstream wait — the argmax `getLongestWaitMs` throws away.
 *
 * Mirrors the walk line for line: only WAIT-ELIGIBLE children are candidates
 * (`sync`, or `async` with `awaited`), a child counts at track `q` only when its reach
 * clears `1 − q`, and the answer is a `Math.max` seeded at zero. The seed is
 * why a winning wait of zero marks nothing: `Math.max(0)` is what the walk
 * returns for a node with no children at all, so a chain that waits for
 * nothing has no critical path to name.
 */
const findCriticalEdgeIds = (
  edges: readonly Edge[],
  loadsByEdge: ReadonlyMap<string, readonly EdgeRequestClassLoad[]>,
): ReadonlySet<string> => {
  const marked = new Set<string>();

  const bySource = edges
    .filter(isAwaited)
    .reduce<Map<string, Edge[]>>(
      (groups, edge) =>
        groups.set(edge.from.nodeId, [...(groups.get(edge.from.nodeId) ?? []), edge]),
      new Map(),
    );

  bySource.forEach((siblings) => {
    const requestClassIds = new Set(
      siblings.flatMap((edge) =>
        (loadsByEdge.get(edge.id) ?? []).map((load) => load.requestClassId),
      ),
    );

    requestClassIds.forEach((requestClassId) => {
      (Object.keys(TRACKS) as Track[]).forEach((track) => {
        const candidates = siblings.flatMap((edge) => {
          const load = (loadsByEdge.get(edge.id) ?? []).find(
            (each) => each.requestClassId === requestClassId,
          );
          return load && load.reach > 1 - TRACKS[track] ? [{ edge, load }] : [];
        });

        const worst = Math.max(0, ...candidates.map(({ load }) => load.waitMs[track]));
        if (worst <= 0) return;

        candidates
          .filter(({ load }) => load.waitMs[track] === worst)
          .forEach(({ edge }) => marked.add(buildCriticalKey(edge.id, requestClassId, track)));
      });
    });
  });

  return marked;
};

const toEdgeState = (
  edge: Edge,
  loads: readonly EdgeRequestClassLoad[],
  critical: ReadonlySet<string>,
  isCallerPoolBound: boolean,
): EdgeState => {
  const baseRps = loads.reduce((sum, load) => sum + load.baseRps, 0);
  const attemptedRps = loads.reduce((sum, load) => sum + load.attemptedRps, 0);

  // An unawaited async edge is outside the caller's budget, and an edge
  // nothing reaches has no wait to report. Both are ABSENT rather than zero —
  // see `EdgeState`.
  const worstP50 = isAwaited(edge) ? findWorstLoad(loads, "p50") : undefined;
  const worstP99 = isAwaited(edge) ? findWorstLoad(loads, "p99") : undefined;

  const wait =
    worstP50 && worstP99
      ? {
          callerWaitMs: { p50: worstP50.waitMs.p50, p99: worstP99.waitMs.p99 },
          setsCallerWait: {
            p50: critical.has(buildCriticalKey(edge.id, worstP50.requestClassId, "p50")),
            p99: critical.has(buildCriticalKey(edge.id, worstP99.requestClassId, "p99")),
          },
        }
      : {};

  return {
    attemptedRps,
    baseRps,
    byRequestClass: Object.fromEntries(
      loads.map((load) => [
        load.requestClassId,
        {
          attemptedRps: load.attemptedRps,
          baseRps: load.baseRps,
          timeoutRate: load.timeoutRate,
          ...(isAwaited(edge)
            ? {
                waitMs: load.waitMs,
                setsCallerWait: {
                  p50: critical.has(buildCriticalKey(edge.id, load.requestClassId, "p50")),
                  p99: critical.has(buildCriticalKey(edge.id, load.requestClassId, "p99")),
                },
              }
            : {}),
        },
      ]),
    ),
    amplification: baseRps > 0 ? attemptedRps / baseRps : 1,
    timeoutRate: getWeightedTimeoutRate(loads, attemptedRps),
    ...wait,
    holdsCallerPool:
      isCallerPoolBound && (wait.setsCallerWait?.p50 === true || wait.setsCallerWait?.p99 === true),
  };
};

export const buildEdgeStates = (
  edges: Edge[],
  designIndex: DesignIndex,
  flow: Flow,
): Record<string, EdgeState> => {
  // One pass for the loads, because the argmax is a comparison BETWEEN edges
  // and cannot be made while building one of them.
  const loadsByEdge = new Map(
    edges.map((edge) => [edge.id, buildLoads(edge, designIndex, flow)] as const),
  );
  const critical = findCriticalEdgeIds(edges, loadsByEdge);

  return Object.fromEntries(
    edges.map((edge) => [
      edge.id,
      toEdgeState(
        edge,
        loadsByEdge.get(edge.id) ?? [],
        critical,
        flow.ceilings.has(edge.from.nodeId),
      ),
    ]),
  );
};

export interface ModelLimit {
  id: string;
  caption: string;
}

const MODELLED_BACKOFF: RetryPolicy["backoff"][] = ["none", undefined];

const declaresUnmodelledBackoff = (edge: Edge): boolean =>
  listDeclaredValues<RetryPolicy>(edge.retry).some(
    (policy) => !MODELLED_BACKOFF.includes(policy.backoff) || policy.jitter === true,
  );

export const toModelLimits = (edge: Edge): ModelLimit[] => [
  ...(edge.circuitBreaker
    ? [
        {
          id: "circuit-breaker",
          caption:
            edge.circuitBreaker.openShare !== undefined
              ? "A circuit breaker is declared here with a stated open share — that share of calls is modelled as failing fast and shedding load off the downstream service. What stays unmodelled is the tripping itself, the half-open probes, and how it recovers: its open time is a duration, and this solver has no clock to run it against."
              : "A circuit breaker is declared here and none of it is modelled — not the tripping, not the fast failures while open, not the half-open probes. Its open time is a duration, and this solver has no clock to run it against.",
        },
      ]
    : []),
  ...(edge.fallback === "stale-cache"
    ? [
        {
          id: "fallback-stale-cache",
          caption:
            "A stale-cache fallback is declared here. What this edge would have surfaced as a failure becomes a success instead — staleness is not modelled, so how old that data is stays unanswered.",
        },
      ]
    : []),
  ...(edge.fallback === "default-value"
    ? [
        {
          id: "fallback-default-value",
          caption:
            "A default-value fallback is declared here. What this edge would have surfaced as a failure becomes a success instead — the correctness cost of substituting a default is not modelled.",
        },
      ]
    : []),
  ...(edge.fallback === "fail"
    ? [
        {
          id: "fallback-shed",
          caption:
            "A shed fallback is declared here. What this edge would have surfaced as a failure now fails fast instead of waiting out its timeout — the error rate is unchanged, only the wait is.",
        },
      ]
    : []),
  ...(edge.mode === "async"
    ? [
        {
          id: "async-latency",
          caption:
            edge.awaited === true
              ? "Async, and awaited — this edge's latency and failure ARE in the caller's call wait, modelled exactly as a synchronous downstream call's would be. What stays unmodelled is what a steady-state walk was never going to reach: backlog as a bursty buffer, consistency lag, message ordering."
              : "Async, so the caller does not wait on this. What it does add — backlog, consistency lag, load on the consumer — is real and is not modelled.",
        },
      ]
    : []),
  ...(declaresUnmodelledBackoff(edge)
    ? [
        {
          id: "retry-backoff",
          caption:
            "Backoff and jitter are declared but not modelled — there is no base delay in the schema to integrate. Backoff makes a storm slower to arrive, not smaller once it does.",
        },
      ]
    : []),
];
