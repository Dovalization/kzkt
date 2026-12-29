import { isConverged } from "kzkt/simulation/output";

import { getRequestClassValue, getTimeoutMs, listDeclaredValues } from "./by-request-class";
import { exp, pow } from "./correctly-rounded";
import { MAX_QUEUEING_SERVERS } from "./finite-queue";
import { normalQuantile, toMean, toSigma } from "./lognormal";
import { erlangBlockingProbability, resolveCapacity } from "./node";
import { solve, type SolveOptions } from "./solve";

import type { Design, Edge } from "kzkt/design/design";
import type {
  EdgeState,
  NodeState,
  RetryStorm,
  SolveInput,
  SolveResult,
} from "kzkt/simulation/output";

const TWO_STATES_ERROR_RATE_GAP = 0.2;
const TIPPING_SHARE_OF_TRIES = 1e-4;
const MOST_TIMEOUT_SHARE = 0.99;
const BISECTION_STEPS = 50;

export interface RetryStormOptions extends SolveOptions {
  /** False for a caller that needs only the figures and whether they are a storm. */
  shouldCheckBurst?: boolean;
}

export interface ShownSolveResult extends SolveResult {
  retryStorm: RetryStorm;
}

interface WaitingLine {
  serverCount: number;
  utilisation: number;
  holdingTimeMeanMs: number;
  holdSpread: number;
  waitingPlaces: number;
}

interface CalmNode {
  offeredRps: number;
  answerP50Ms: number;
  answerP99Ms: number;
  lines: WaitingLine[];
}

interface Onset {
  edgeId: string;
  shareOfTries: number;
}

const getLargest = (values: readonly number[], fallback: number): number =>
  values.length === 0 ? fallback : Math.max(...values);

const getMostAttempts = (edge: Edge): number =>
  getLargest(
    listDeclaredValues(edge.retry).map((policy) => policy.attempts),
    1,
  );

interface RetriedCall {
  attempts: number;
  timeoutMs: number;
  attemptedRps: number;
  timeoutShare: number;
}

/** The tries of the request classes that the call retries with a timeout. The other classes bring no retries. */
const toRetriedCall = (edge: Edge, state: EdgeState): RetriedCall | undefined => {
  const retried = Object.entries(state.byRequestClass ?? {}).flatMap(
    ([requestClassId, figures]) => {
      const attempts = getRequestClassValue(edge.retry, requestClassId)?.attempts ?? 1;
      const timeoutMs = getTimeoutMs(edge.timeoutMs, requestClassId);
      return attempts >= 2 && timeoutMs !== undefined ? [{ attempts, timeoutMs, figures }] : [];
    },
  );
  if (retried.length === 0) return undefined;

  const attemptedRps = retried.reduce((sum, { figures }) => sum + figures.attemptedRps, 0);
  const timedOutRps = retried.reduce(
    (sum, { figures }) => sum + figures.attemptedRps * figures.timeoutRate,
    0,
  );
  return {
    attempts: Math.max(...retried.map(({ attempts }) => attempts)),
    timeoutMs: Math.min(...retried.map(({ timeoutMs }) => timeoutMs)),
    attemptedRps,
    timeoutShare: attemptedRps > 0 ? timedOutRps / attemptedRps : 0,
  };
};

const getTriesForEachCall = (timeoutShare: number, attempts: number): number =>
  timeoutShare >= 1 ? attempts : (1 - pow(timeoutShare, attempts)) / (1 - timeoutShare);

/** The share of the arrivals that wait, in an M/M/c queue. */
const getWaitProbability = (serverCount: number, utilisation: number): number => {
  const wholeServers = Math.min(Math.max(1, Math.round(serverCount)), MAX_QUEUEING_SERVERS);
  const blocking = erlangBlockingProbability(wholeServers, wholeServers * utilisation);
  return blocking / (1 - utilisation * (1 - blocking));
};

const getSpread = (p50: number, p99: number): number => exp(pow(toSigma(p50, p99), 2)) - 1;

const toCalmNodes = (
  design: Design,
  components: SolveOptions["components"],
  calm: SolveResult,
): Map<string, CalmNode> => {
  const callers = new Set(design.edges.map((edge) => edge.from.nodeId));
  const calmNodes = new Map<string, CalmNode>();
  for (const node of design.nodes) {
    const state: NodeState | undefined = calm.nodes[node.id];
    const capacity = resolveCapacity(node, components.get(node.componentId));
    const { p50, p99 } = capacity.serviceTimeMs;
    if (state === undefined || !(p50 > 0)) continue;

    const meanWorkMs = toMean(p50, p99);
    // The line must serve at the rate of the node. A declared `parallelServers` with this work time
    // does not, so the count comes from the rate.
    const serverCount = (capacity.replicaCapacityRps * meanWorkMs) / 1000;
    const threadCount = capacity.concurrency;
    const lines: WaitingLine[] = [
      {
        serverCount,
        utilisation: state.utilisation,
        holdingTimeMeanMs: meanWorkMs,
        holdSpread: getSpread(p50, p99),
        waitingPlaces: Math.max(0, threadCount - serverCount) + capacity.queueCapacity,
      },
    ];
    if (callers.has(node.id) && threadCount > 0) {
      const holdingTimeMeanMs = toMean(state.latencyP50Ms, state.latencyP99Ms);
      lines.push({
        serverCount: threadCount,
        utilisation: (state.offeredRps * holdingTimeMeanMs) / 1000 / (state.replicas * threadCount),
        holdingTimeMeanMs,
        holdSpread: getSpread(state.latencyP50Ms, state.latencyP99Ms),
        waitingPlaces: capacity.queueCapacity,
      });
    }
    calmNodes.set(node.id, {
      offeredRps: state.offeredRps,
      answerP50Ms: state.latencyP50Ms,
      answerP99Ms: state.latencyP99Ms,
      lines,
    });
  }
  return calmNodes;
};

/**
 * The share of the tries of a retried call that find the critical wait at one line, in the calm state.
 * At that wait, the tries that time out bring enough retries to fill the line with no help from outside.
 */
const getShareAtCriticalWait = (
  line: WaitingLine,
  call: RetriedCall,
  arrivalsTogether: number,
  target: CalmNode,
  shareOfLoad: number,
): number => {
  const { utilisation } = line;
  if (utilisation >= 1) return 1;

  const triesNeeded =
    getTriesForEachCall(call.timeoutShare, call.attempts) +
    (1 - utilisation) / (utilisation * shareOfLoad);
  const start = { low: call.timeoutShare, high: MOST_TIMEOUT_SHARE };
  const bracket =
    getTriesForEachCall(start.high, call.attempts) <= triesNeeded
      ? { low: start.high, high: start.high }
      : Array.from({ length: BISECTION_STEPS }).reduce<typeof start>((each) => {
          const middle = (each.low + each.high) / 2;
          return getTriesForEachCall(middle, call.attempts) < triesNeeded
            ? { low: middle, high: each.high }
            : { low: each.low, high: middle };
        }, start);
  const criticalTimeoutShare = (bracket.low + bracket.high) / 2;
  const answerAtShareMs =
    target.answerP50Ms *
    exp(toSigma(target.answerP50Ms, target.answerP99Ms) * normalQuantile(1 - criticalTimeoutShare));
  const fullWaitMs = (line.waitingPlaces * line.holdingTimeMeanMs) / line.serverCount;
  // A line with few places is full before its wait reaches the critical wait. From there it
  // refuses, and a refused try comes again as a timed-out try does.
  const tippingWaitMs = Math.max(0, Math.min(call.timeoutMs - answerAtShareMs, fullWaitMs));
  const decayForEachMs =
    (2 * line.serverCount * (1 - utilisation)) /
    (line.holdingTimeMeanMs * (arrivalsTogether + line.holdSpread));
  return getWaitProbability(line.serverCount, utilisation) * exp(-decayForEachMs * tippingWaitMs);
};

/** The retried call that leaves the calm state most easily, with the share of its tries that tip it. */
const findLikeliestOnset = (
  design: Design,
  components: SolveOptions["components"],
  calm: SolveResult,
): Onset | undefined => {
  const calmNodes = toCalmNodes(design, components, calm);
  const onsets: Onset[] = [];
  for (const edge of design.edges) {
    const target = calmNodes.get(edge.to.nodeId);
    const edgeState = calm.edges[edge.id];
    const call = edgeState === undefined ? undefined : toRetriedCall(edge, edgeState);
    if (target === undefined || call === undefined) continue;

    const pending = [
      {
        nodeId: edge.to.nodeId,
        visits: 1,
        arrivalsTogether: getLargest(listDeclaredValues(edge.fanout), 1),
        path: [edge.to.nodeId],
      },
    ];
    for (;;) {
      const next = pending.pop();
      if (next === undefined) break;
      const { nodeId, visits, path } = next;
      const node = calmNodes.get(nodeId);
      if (node === undefined) continue;

      for (const below of design.edges) {
        // A request that comes round a loop is in the tries of its call already.
        if (below.from.nodeId !== nodeId || path.includes(below.to.nodeId)) continue;
        const fanout = getLargest(listDeclaredValues(below.fanout), 1);
        pending.push({
          nodeId: below.to.nodeId,
          visits: visits * fanout * getLargest(listDeclaredValues(below.trafficShare), 1),
          arrivalsTogether: fanout,
          path: [...path, below.to.nodeId],
        });
      }
      const shareOfLoad = Math.min(1, (call.attemptedRps * visits) / node.offeredRps);
      for (const line of node.lines) {
        if (!(line.utilisation > 0) || !(shareOfLoad > 0)) continue;
        onsets.push({
          edgeId: edge.id,
          shareOfTries: getShareAtCriticalWait(
            line,
            call,
            next.arrivalsTogether,
            target,
            shareOfLoad,
          ),
        });
      }
    }
  }
  return onsets.reduce<Onset | undefined>(
    (likeliest, onset) =>
      likeliest === undefined || onset.shareOfTries > likeliest.shareOfTries ? onset : likeliest,
    undefined,
  );
};

/**
 * The share of its tries at which the likeliest retried call leaves the calm state, read from the
 * calm solve. Absent where no call retries, and zero where no call can leave the calm state.
 */
export const findOnsetTryShare = (
  design: Design,
  components: SolveOptions["components"],
  calm: SolveResult,
): number | undefined =>
  design.edges.some((edge) => getMostAttempts(edge) >= 2)
    ? (findLikeliestOnset(design, components, calm)?.shareOfTries ?? 0)
    : undefined;

/** The two states, read from the error rate of each and the onset share: the one test of a storm. */
export const readRetryStormState = ({
  calmErrorRate,
  stormErrorRate,
  onsetTryShare,
}: {
  calmErrorRate: number;
  stormErrorRate: number;
  onsetTryShare: number | undefined;
}): "calm" | "fails-in-a-burst" | "retry-storm" => {
  if (onsetTryShare === undefined || stormErrorRate - calmErrorRate < TWO_STATES_ERROR_RATE_GAP)
    return "calm";
  return onsetTryShare >= TIPPING_SHARE_OF_TRIES ? "retry-storm" : "fails-in-a-burst";
};

/**
 * Marks the call that can start a storm, or each retried call where none is named. In a storm, its
 * target shows the storm as its status, and the figures of the whole design are past the break. A
 * target that keeps up in the calm state is held full by the storm alone.
 */
const markStorm = (
  design: Design,
  result: SolveResult,
  calm: SolveResult,
  retryStorm: RetryStorm & { state: "retry-storm" | "fails-in-a-burst" },
): ShownSolveResult => {
  const isStorm = retryStorm.state === "retry-storm";
  const markedEdges = design.edges.filter((edge) =>
    retryStorm.edgeId === undefined ? getMostAttempts(edge) >= 2 : edge.id === retryStorm.edgeId,
  );
  const targetIds = new Set(markedEdges.map((edge) => edge.to.nodeId));
  const edges = Object.fromEntries(
    Object.entries(result.edges).map(([edgeId, state]) =>
      markedEdges.some((edge) => edge.id === edgeId)
        ? [edgeId, { ...state, retryStorm: isStorm ? "storm" : "burst" }]
        : [edgeId, state],
    ),
  );
  const nodes = isStorm
    ? Object.fromEntries(
        Object.entries(result.nodes).map(([nodeId, state]) => {
          const isStormTarget =
            targetIds.has(nodeId) && state.status !== "down" && state.status !== "unconverged";
          const calmLoadStatus = calm.nodes[nodeId]?.loadStatus;
          const isCopingInCalm = calmLoadStatus === "idle" || calmLoadStatus === "healthy";
          const held = isCopingInCalm ? { isHeldByStorm: true as const } : {};
          return isStormTarget
            ? [nodeId, { ...state, status: "retry-storm" as const, ...held }]
            : [nodeId, state];
        }),
      )
    : result.nodes;
  const system = isStorm ? { ...result.system, isPastBreak: true as const } : result.system;
  return { ...result, nodes, edges, system, retryStorm };
};

/**
 * The figures that the board shows for a design, with what its retries can do to it.
 *
 * A design with a retried call can have two states: a calm one, and a storm that its own retries hold.
 * Where ordinary variation is enough to leave the calm state, the result is the storm. Where it takes
 * a burst, the result is the calm state and `retryStorm.state` says that it fails in a burst.
 *
 * The solve from a storm can cost many times the calm one, so it runs only where its answer can
 * change the result: always where the call can tip, and where it cannot, only to check for a burst.
 */
export function solveWithRetryStorm(
  input: SolveInput,
  { shouldCheckBurst = true, ...options }: RetryStormOptions,
): ShownSolveResult {
  const calm = solve(input, { ...options, from: "calm" });
  const hasRetriedCall = input.design.edges.some((edge) => getMostAttempts(edge) >= 2);
  if (!hasRetriedCall) return { ...calm, retryStorm: { state: "calm" } };

  const onset = findLikeliestOnset(input.design, options.components, calm);
  const canTip = onset !== undefined && onset.shareOfTries >= TIPPING_SHARE_OF_TRIES;
  if (!canTip && !shouldCheckBurst) return { ...calm, retryStorm: { state: "calm-or-burst" } };

  const storm = solve(input, { ...options, from: "storm" });
  const state = readRetryStormState({
    calmErrorRate: calm.system.errorRate,
    stormErrorRate: storm.system.errorRate,
    onsetTryShare: onset?.shareOfTries ?? 0,
  });
  if (state === "calm") return { ...calm, retryStorm: { state: "calm" } };

  const edgeId = onset === undefined ? {} : { edgeId: onset.edgeId };
  return state === "retry-storm"
    ? markStorm(input.design, storm, calm, {
        state: "retry-storm",
        ...edgeId,
        ...(isConverged(calm) ? { otherState: { errorRate: calm.system.errorRate } } : {}),
      })
    : markStorm(input.design, calm, calm, {
        state: "fails-in-a-burst",
        ...edgeId,
        otherState: { errorRate: storm.system.errorRate },
      });
}
