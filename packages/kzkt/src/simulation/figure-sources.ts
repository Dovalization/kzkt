import { getRequestClassValueOr } from "./solver/by-request-class";
import { attenuateResidual, combineErrorRates, getFanoutErrorRate } from "./solver/edge";
import { toWriteRequestClassIds } from "./workload";

import type { SolveInput, SolveResult } from "./output";
import type { Design } from "kzkt/design/design";
import type { LoadStatus } from "kzkt/primitives";

/** The share of a node's requests that fail because of its calls to one other node. */
export interface CallErrors {
  /** The node that the calls go to. */
  nodeId: string;
  errorRate: number;
}

/** The one main source of a node's errors, or how many share them when none has half. */
export type MainErrorSource =
  | { kind: "own" }
  | { kind: "call"; nodeId: string }
  | { kind: "several"; callCount: number; isOwnOneOfThem: boolean };

export interface ErrorSources {
  /** The share that fails at the node itself, with no call to blame. */
  nodeErrorRate: number;
  /** One entry for each node that it calls and that fails some of its requests, largest first. */
  calls: CallErrors[];
  /** Absent for a node with no errors. */
  main: MainErrorSource | undefined;
}

type SolvedStates = Pick<SolveResult, "nodes" | "edges">;
type SolvedInput = Pick<SolveInput, "design" | "workload">;

/** From half of all the errors, a source is the main one. */
const MAIN_SOURCE_SHARE = 0.5;
/** A source below a tenth of a figure is not counted. */
const COUNTED_SOURCE_SHARE = 0.1;

/** The errors of each request class that one node inherits, by the node that it calls. */
const listInheritedByClass = (
  nodeId: string,
  { design, workload }: SolvedInput,
  { nodes, edges }: SolvedStates,
): { nodeId: string; requestClassId: string; errorRate: number }[] => {
  const state = nodes[nodeId];
  const writeRequestClassIds = toWriteRequestClassIds(workload);

  return design.edges.flatMap((edge) => {
    const answer = edges[edge.id];
    const isWaitedOn = answer?.callerWaitMs !== undefined;
    if (edge.from.nodeId !== nodeId || !isWaitedOn) return [];

    return Object.entries(answer.byRequestClass ?? {}).flatMap(([requestClassId, call]) => {
      if (edge.carries && !edge.carries.includes(requestClassId)) return [];

      // A cache answers its hits itself, and only a read can hit.
      const isWrite = writeRequestClassIds.has(requestClassId);
      const forwardedShare = isWrite ? 1 : 1 - (state?.hitRate ?? 0);
      const trafficShare = getRequestClassValueOr<number>(edge.trafficShare, requestClassId, 1);
      const fanout = getRequestClassValueOr<number>(edge.fanout, requestClassId, 1);
      const residual = attenuateResidual(call.errorRate, edge.fallback);
      const errorRate = forwardedShare * trafficShare * getFanoutErrorRate(residual, fanout);
      return [{ nodeId: edge.to.nodeId, requestClassId, errorRate }];
    });
  });
};

const findMainSource = (
  nodeErrorRate: number,
  calls: readonly CallErrors[],
): MainErrorSource | undefined => {
  // The sum and not the node's error rate, which is smaller: a request can fail in two places.
  const total = calls.reduce((sum, call) => sum + call.errorRate, nodeErrorRate);
  if (total <= 0) return undefined;

  const [largestCall] = calls;
  if (
    nodeErrorRate >= (largestCall?.errorRate ?? 0) &&
    nodeErrorRate >= total * MAIN_SOURCE_SHARE
  ) {
    return { kind: "own" };
  }
  if (largestCall && largestCall.errorRate >= total * MAIN_SOURCE_SHARE) {
    return { kind: "call", nodeId: largestCall.nodeId };
  }

  const isCounted = (errorRate: number) => errorRate >= total * COUNTED_SOURCE_SHARE;
  const countedCalls = calls.filter((call) => isCounted(call.errorRate));
  return {
    kind: "several",
    callCount: countedCalls.length > 0 ? countedCalls.length : calls.length,
    isOwnOneOfThem: isCounted(nodeErrorRate),
  };
};

/**
 * Where the errors of a node come from: the node itself, and each node that it calls and waits on.
 *
 * It reads a solve and changes no figure of it. The shares do not add up to the node's error rate,
 * for the reason `ErrorBreakdown` gives. A call names the node that it goes to and no further: that
 * node can itself pass on the errors of the next one.
 */
export const findErrorSources = (
  nodeId: string,
  input: SolvedInput,
  solved: SolvedStates,
): ErrorSources => {
  const state = solved.nodes[nodeId];
  const offeredRps = state?.offeredRps ?? 0;
  if (!state || offeredRps <= 0) return { nodeErrorRate: 0, calls: [], main: undefined };

  const inherited = listInheritedByClass(nodeId, input, solved);
  const targetIds = [...new Set(inherited.map((each) => each.nodeId))];
  const calls = targetIds
    .map((targetId): CallErrors => {
      const failedRps = Object.entries(state.byRequestClass ?? {}).reduce(
        (sum, [requestClassId, ofClass]) => {
          const rates = inherited
            .filter((each) => each.nodeId === targetId && each.requestClassId === requestClassId)
            .map((each) => each.errorRate);
          return sum + ofClass.offeredRps * combineErrorRates(...rates);
        },
        0,
      );
      return { nodeId: targetId, errorRate: failedRps / offeredRps };
    })
    .filter((call) => call.errorRate > 0)
    .sort((first, second) => second.errorRate - first.errorRate);

  const nodeErrorRate = state.errorBreakdown?.nodeErrorRate ?? 0;
  return { nodeErrorRate, calls, main: findMainSource(nodeErrorRate, calls) };
};

export interface WaitSources {
  /** The call that sets the p99, whatever its share. Absent for a node that waits on no call. */
  slowestCall: { nodeId: string; waitMs: number } | undefined;
  /** Its own queue is a tenth of the p99 or more. */
  isQueueASource: boolean;
  /** The slowest call is a tenth of the p99 or more, and the node that it goes to is at a limit. */
  isCallASource: boolean;
}

const QUIET_STATUSES: readonly LoadStatus[] = ["idle", "healthy"];

/**
 * What makes the p99 of a node long, when something does.
 *
 * A wait on a call is normal, so it is a source only when the node at the other end is at a limit.
 */
export const findWaitSources = (
  nodeId: string,
  design: Pick<Design, "edges">,
  { nodes, edges }: SolvedStates,
): WaitSources => {
  const state = nodes[nodeId];
  const split = state?.latencyP99BreakdownMs;
  // Each request class has its own slowest call, so more than one edge can carry the flag.
  const slowestCall = design.edges
    .filter((edge) => edge.from.nodeId === nodeId && edges[edge.id]?.setsCallerWait?.p99 === true)
    .map((edge) => ({
      nodeId: edge.to.nodeId,
      waitMs: edges[edge.id]?.callerWaitMs?.p99 ?? 0,
    }))
    .reduce<WaitSources["slowestCall"]>(
      (slowest, call) => (slowest && slowest.waitMs >= call.waitMs ? slowest : call),
      undefined,
    );
  if (!state || !split) return { slowestCall, isQueueASource: false, isCallASource: false };

  const isCounted = (ms: number) => ms > 0 && ms >= state.latencyP99Ms * COUNTED_SOURCE_SHARE;
  const slowestStatus = slowestCall && nodes[slowestCall.nodeId]?.loadStatus;
  const isTargetAtALimit = slowestStatus !== undefined && !QUIET_STATUSES.includes(slowestStatus);

  return {
    slowestCall,
    isQueueASource: isCounted(split.queueingMs),
    isCallASource: isTargetAtALimit && isCounted(split.callWaitMs),
  };
};
