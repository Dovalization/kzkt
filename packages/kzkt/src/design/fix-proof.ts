import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { REFUSING_STATUSES } from "kzkt/simulation/rules/empty-caches";
import { isAwaited } from "kzkt/simulation/solver/edge";

import type { Design } from "./design";
import type { Command } from "./history";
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

/** The share of the requests that fail, and of the messages that the calls nobody awaits lose. */
const getFailedShares = (
  design: Design,
  solution: SolveResult,
): Record<RemainingFailure["of"], number> => {
  const unawaited = design.edges.flatMap((edge) => {
    const state = solution.edges[edge.id];
    return !isAwaited(edge) && state ? [state] : [];
  });
  const sentRps = unawaited.reduce((total, state) => total + state.baseRps, 0);
  const lostRps = unawaited.reduce((total, state) => total + state.baseRps * state.errorRate, 0);
  return { requests: solution.system.errorRate, messages: sentRps > 0 ? lostRps / sentRps : 0 };
};

const getWorstShare = (shares: Record<RemainingFailure["of"], number>): number =>
  Math.max(shares.requests, shares.messages);

/** Where the most requests fail after a fix: the node that refuses the most, or a call that times out more. */
const findWorstFailure = (solution: SolveResult): FindingSubject | undefined => {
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
 * where most of it fails. Otherwise nothing. Where a node
 * that it sizes refused 1% or more itself, or a call that it names timed out as often, it has to
 * halve the share that fails or take it under 1%. Elsewhere it must not raise it.
 *
 * One fix that does neither stays: where a node that had room is full after it, and clearly fewer
 * fail. That node has no issue until this fix is applied, and then it has its own.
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
  if (afterShare < FAILING_ERROR_SHARE) return undefined;

  const sizedNodeIds = commands.flatMap((each) => (each.op === "setReplicas" ? [each.nodeId] : []));
  const wasPartOfFailure =
    sizedNodeIds.some(
      (nodeId) =>
        (before.solution.nodes[nodeId]?.errorBreakdown?.nodeErrorRate ?? 0) >= FAILING_ERROR_SHARE,
    ) ||
    finding.subjects.some(
      (subject) =>
        subject.kind === "edge" &&
        (before.solution.edges[subject.id]?.timeoutRate ?? 0) >= FAILING_ERROR_SHARE,
    );
  const isFewer = wasPartOfFailure
    ? afterShare <= beforeShare / 2
    : afterShare <= beforeShare || isSameFigure(afterShare, beforeShare);
  if (isFewer) return undefined;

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
