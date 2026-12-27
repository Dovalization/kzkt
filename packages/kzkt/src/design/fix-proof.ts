import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { REFUSING_STATUSES } from "kzkt/simulation/rules/empty-caches";
import { isAwaited } from "kzkt/simulation/solver/edge";

import type { Design } from "./design";
import type { Command } from "./history";
import type { LostMessageShares } from "kzkt/simulation/figure-moves";
import type { Finding, FindingSubject, SolveResult } from "kzkt/simulation/output";

/** Where the requests or the messages still fail after a fix, and what share of them. */
export interface RemainingFailure {
  /** The node that refuses the most of them itself, or the call where more of them time out. */
  subject: FindingSubject;
  share: number;
  of: "requests" | "messages";
}

/** A change below this between two sizes is no change: a figure prints with three digits. */
const SAME_FIGURE = 1e-3;

export const isSameFigure = (left: number | undefined, right: number | undefined): boolean =>
  left !== undefined &&
  right !== undefined &&
  Math.abs(left - right) <= SAME_FIGURE * Math.max(Math.abs(left), Math.abs(right));

interface MessageFlow {
  sentRps: number;
  lostRps: number;
  /** The node that the async call with the most lost messages sends to. */
  mostLostAtNodeId: string | undefined;
}

/** The messages that the async calls send, where the caller does not wait, and those they lose. */
const getMessageFlow = (design: Design, solution: SolveResult): MessageFlow => {
  const calls = design.edges.flatMap((edge) => {
    const state = solution.edges[edge.id];
    return !isAwaited(edge) && state
      ? [
          {
            nodeId: edge.to.nodeId,
            sentRps: state.baseRps,
            lostRps: state.baseRps * state.errorRate,
          },
        ]
      : [];
  });
  const [mostLost] = [...calls].sort((left, right) => right.lostRps - left.lostRps);
  return {
    sentRps: calls.reduce((total, call) => total + call.sentRps, 0),
    lostRps: calls.reduce((total, call) => total + call.lostRps, 0),
    mostLostAtNodeId: mostLost && mostLost.lostRps > 0 ? mostLost.nodeId : undefined,
  };
};

const getDeliveredRps = ({ sentRps, lostRps }: MessageFlow): number => sentRps - lostRps;

const getLostShare = ({ sentRps, lostRps }: MessageFlow): number =>
  sentRps > 0 ? lostRps / sentRps : 0;

/** The share of the requests that fail, and of the messages that the async calls lose. */
const getFailedShares = (
  design: Design,
  solution: SolveResult,
): Record<RemainingFailure["of"], number> => ({
  requests: solution.system.errorRate,
  messages: getLostShare(getMessageFlow(design, solution)),
});

/** The share of the messages that the async calls lose, before a change and after it. */
export const readLostMessageShares = (
  before: { design: Design; solution: SolveResult },
  after: { design: Design; solution: SolveResult },
): LostMessageShares => ({
  before: getLostShare(getMessageFlow(before.design, before.solution)),
  after: getLostShare(getMessageFlow(after.design, after.solution)),
});

/** Where a change loses a larger share of the messages: the node, and the share before and after. */
export interface MessageLoss {
  nodeId: string;
  beforeShare: number;
  share: number;
}

export const findMessageLoss = (
  before: { design: Design; solution: SolveResult },
  after: { design: Design; solution: SolveResult },
): MessageLoss | undefined => {
  const flow = getMessageFlow(after.design, after.solution);
  const share = getLostShare(flow);
  const beforeShare = getLostShare(getMessageFlow(before.design, before.solution));
  const isLargerLoss =
    share >= FAILING_ERROR_SHARE && share > beforeShare && !isSameFigure(share, beforeShare);
  return flow.mostLostAtNodeId !== undefined && isLargerLoss
    ? { nodeId: flow.mostLostAtNodeId, beforeShare, share }
    : undefined;
};

/** Whether a share falls under 1% or to half or less: the line where the fix sized what failed. */
const isHalvedOrUnderLine = (beforeShare: number, afterShare: number): boolean =>
  afterShare < FAILING_ERROR_SHARE || afterShare <= beforeShare / 2;

/** Whether a share falls under 1% or does not rise: the line where the fix sized something else. */
const isNotRaisedOrUnderLine = (beforeShare: number, afterShare: number): boolean =>
  afterShare < FAILING_ERROR_SHARE ||
  afterShare <= beforeShare ||
  isSameFigure(afterShare, beforeShare);

const getWorstShare = (shares: Record<RemainingFailure["of"], number>): number =>
  Math.max(shares.requests, shares.messages);

/** Where the most requests fail after a fix: the node that refuses the most, or a call that times out more. */
export const findWorstFailure = (solution: SolveResult): FindingSubject | undefined => {
  const refusals = Object.entries(solution.nodes).map(([id, state]) => ({
    subject: { kind: "node" as const, id },
    failedRps: state.offeredRps * (state.errorBreakdown?.nodeErrorRate ?? 0),
  }));
  const timeouts = Object.entries(solution.edges).map(([id, state]) => ({
    subject: { kind: "edge" as const, id },
    failedRps: state.baseRps * state.timeoutRate,
  }));
  return [...refusals, ...timeouts]
    .filter((each) => each.failedRps > 0)
    .sort((left, right) => right.failedRps - left.failedRps)[0]?.subject;
};

/** How much fewer failures a fix that fills the next node has to leave, so that it is a step. */
const CLEARLY_FEWER_RATIO = 0.9;

const isRefusing = (solution: SolveResult, nodeId: string): boolean => {
  const state = solution.nodes[nodeId];
  return state !== undefined && REFUSING_STATUSES.has(state.loadStatus);
};

/**
 * Where a size that clears the finding leaves as many failures, the share that still fails and
 * where most of it fails. Otherwise nothing. Where a node that it sizes refused 1% or more
 * itself, or queues because it waits on a node that did, or a call that it names timed out as often, it has to
 * halve the share that fails or take it under 1%. Elsewhere it must not raise it.
 *
 * Three fixes that do neither stay. One fills a node that had room, and clearly fewer fail: that
 * node has no issue until this fix is applied, and then it has its own. One takes the requests
 * past the line and delivers no fewer messages each second, where a larger share of them is lost:
 * the limit moves to what takes the messages. One takes the lost messages past the line and fails
 * no more requests: those requests fail for another reason, which has an issue of its own.
 */
export const findRemainingFailure = (
  finding: Pick<Finding, "subjects">,
  commands: readonly Command[],
  before: { design: Design; solution: SolveResult },
  after: { design: Design; solution: SolveResult },
): RemainingFailure | undefined => {
  const beforeShares = getFailedShares(before.design, before.solution);
  const afterShares = getFailedShares(after.design, after.solution);
  const beforeShare = getWorstShare(beforeShares);
  const afterShare = getWorstShare(afterShares);
  const sizedNodeIds = commands.flatMap((each) => (each.op === "setReplicas" ? [each.nodeId] : []));
  const isRefusingItself = (nodeId: string): boolean =>
    (before.solution.nodes[nodeId]?.errorBreakdown?.nodeErrorRate ?? 0) >= FAILING_ERROR_SHARE;
  const waitsOnRefusingNode = (nodeId: string): boolean =>
    before.solution.nodes[nodeId]?.loadStatus === "queueing" &&
    before.design.edges.some(
      (edge) =>
        edge.from.nodeId === nodeId && edge.mode === "sync" && isRefusingItself(edge.to.nodeId),
    );
  const wasPartOfFailure =
    sizedNodeIds.some((nodeId) => isRefusingItself(nodeId) || waitsOnRefusingNode(nodeId)) ||
    finding.subjects.some(
      (subject) =>
        subject.kind === "edge" &&
        (before.solution.edges[subject.id]?.timeoutRate ?? 0) >= FAILING_ERROR_SHARE,
    );
  const isFewerFailing = wasPartOfFailure ? isHalvedOrUnderLine : isNotRaisedOrUnderLine;
  if (isFewerFailing(beforeShare, afterShare)) return undefined;

  const deliveredBeforeRps = getDeliveredRps(getMessageFlow(before.design, before.solution));
  const deliveredAfterRps = getDeliveredRps(getMessageFlow(after.design, after.solution));
  const isMovedToMessages =
    isFewerFailing(beforeShares.requests, afterShares.requests) &&
    (deliveredAfterRps >= deliveredBeforeRps ||
      isSameFigure(deliveredAfterRps, deliveredBeforeRps));
  if (isMovedToMessages) return undefined;

  const isMessageLossCleared =
    beforeShares.messages >= FAILING_ERROR_SHARE &&
    isFewerFailing(beforeShares.messages, afterShares.messages) &&
    isNotRaisedOrUnderLine(beforeShares.requests, afterShares.requests);
  if (isMessageLossCleared) return undefined;

  const [subject] = finding.subjects;
  if (subject === undefined) return undefined;
  const failure = findWorstFailure(after.solution) ?? {
    kind: "node",
    id: sizedNodeIds[0] ?? subject.id,
  };
  const isFullNext =
    failure.kind === "node" &&
    !isRefusing(before.solution, failure.id) &&
    isRefusing(after.solution, failure.id) &&
    afterShare <= beforeShare * CLEARLY_FEWER_RATIO;
  if (isFullNext) return undefined;

  return {
    subject: failure,
    share: afterShare,
    of: afterShares.messages > afterShares.requests ? "messages" : "requests",
  };
};
