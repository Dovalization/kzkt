import {
  formatErrorRateOf,
  formatLatency,
  formatLatencyOf,
  formatPastBreakErrorRate,
  formatRpsOf,
} from "kzkt/simulation/figure-format";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { getRequestClassValueOr, toTimeoutMs } from "kzkt/simulation/solver/by-request-class";
import { STATUS_LABEL } from "kzkt/simulation/status-label";
import { Gauge, RotateCw, X } from "lucide-react";

import {
  type CallFailure,
  type EdgeStatus,
  findCallFailure,
  getEdgeStatus,
} from "@/board/edge-cause";
import { hasNoAnswers } from "@/board/node-figures";
import { STATUS_COLOUR, TEXT_TONE, TRACK_COLOUR } from "@/shared/lib/colours";
import { capitaliseLabel, formatCount, toSpokenFigure } from "@/shared/lib/format";

import { useSolution, useSolvedDesign } from "../solution-provider";
import { SubjectLink } from "../subject-link";
import { CauseLine, type CauseWords, formatCause } from "./cause-line";
import { PanelLine, PanelRow } from "./health-panel";
import { getSharedValue } from "./shared-class-value";
import {
  CallLabel,
  LatencyRow,
  RateRow,
  ShareRow,
  SMALLEST_SHOWN_SHARE,
  SourcePanel,
} from "./source-panel";
import { EDGE_STATUS_LABEL } from "./status";

import type { HealthCellWords } from "./health-card";
import type { HeaderReading } from "./node-readings";
import type { Design, Edge, RetryPolicy } from "kzkt/design/design";
import type { EdgeState, NodeState } from "kzkt/simulation/output";
import type { RequestClass } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

interface EdgeReadingsInput {
  edge: Edge;
  /** Absent before a solve. */
  state: EdgeState | undefined;
  /** " for Orders", when the caller waits on this call for some of its request classes only. */
  waitedOnForClasses: string | undefined;
}

export interface EdgeReadings {
  statusCell: HealthCellWords;
  /** Every reading, in the order how much, how long and how it fails. */
  all: HeaderReading[];
  /** The two that stay when the header is compact: the wait and the errors. */
  compact: HeaderReading[];
}

interface EdgeSourcesInput extends EdgeReadingsInput {
  state: EdgeState;
  status: EdgeStatus;
  target: NodeState | undefined;
  timeoutMs: number | undefined;
  /** The share of requests that fail in the storm that a burst can start. */
  stormErrorRate: number | undefined;
}

const formatAmplification = (state: EdgeState): string => `${state.amplification.toFixed(2)}×`;

const describeTimeouts = (timeoutMs: number | undefined): string =>
  timeoutMs === undefined ? "timed out" : `timed out at ${formatLatency(timeoutMs)}`;

/** The breaker's open share is a figure the design states, so the words can give it. */
const describeBreaker = (edge: Edge): string => {
  const openShare = edge.circuitBreaker?.openShare;
  if (openShare === undefined) return "breaker open";
  const openPercent = String(Math.round(openShare * 100));
  return `breaker open ${openPercent}% of the time`;
};

const toFailureWords = (
  failure: CallFailure,
  edge: Edge,
  timeoutMs: number | undefined,
): CauseWords => {
  if (failure === "timeout") return { words: describeTimeouts(timeoutMs) };
  if (failure === "breaker") return { words: describeBreaker(edge) };
  return { words: "from", nodeId: edge.to.nodeId };
};

/** The figure, its caption and the cause of a call with something wrong. */
const describeCallTrouble = ({
  edge,
  state,
  status,
  timeoutMs,
  stormErrorRate,
}: Pick<EdgeSourcesInput, "edge" | "state" | "status" | "timeoutMs" | "stormErrorRate">): {
  figureText: string;
  caption: string;
  cause: CauseWords;
} => {
  const targetId = edge.to.nodeId;
  switch (status) {
    case "retry-storm":
      return {
        figureText: formatErrorRateOf(state, state.errorRate),
        caption: "errors",
        cause: { words: "retries pile onto", nodeId: targetId },
      };
    case "failing":
      return {
        figureText: formatErrorRateOf(state, state.errorRate),
        caption: "errors",
        cause: toFailureWords(findCallFailure(state), edge, timeoutMs),
      };
    case "storm-can-start":
      return {
        figureText: formatPastBreakErrorRate(stormErrorRate ?? 0),
        caption: "errors in a storm",
        cause: { words: "a burst can fill", nodeId: targetId },
      };
    case "retrying":
    case "healthy":
      return {
        figureText: formatAmplification(state),
        caption: "amplification",
        cause: { words: `${formatAmplification(state)} calls to`, nodeId: targetId },
      };
  }
};

/** The status of an edge, as its status section gives it: the word, and the cause under it. */
const buildStatusCell = (
  input: EdgeSourcesInput,
  design: Pick<Design, "nodes">,
): HealthCellWords => {
  const { state, status } = input;
  if (status === "healthy" && state.baseRps === 0) {
    const label = STATUS_LABEL.idle;
    return {
      kind: "now",
      label,
      status: "idle",
      tone: STATUS_COLOUR.idle,
      figure: undefined,
      caption: undefined,
      name: label,
    };
  }

  const label = EDGE_STATUS_LABEL[status];
  const tone = TRACK_COLOUR[status];
  const base = { kind: "now" as const, label, tone };
  if (status === "healthy") {
    return {
      ...base,
      figure: undefined,
      caption: undefined,
      name: label,
    };
  }

  const isFailing = status === "failing" || status === "retry-storm";
  const { figureText, caption, cause } = describeCallTrouble(input);
  const captionLabel = capitaliseLabel(caption);
  const figure = <span className={TEXT_TONE[tone]}>{figureText}</span>;
  const spokenFigureText = toSpokenFigure(figureText);

  return {
    ...base,
    isFailing,
    icon: RotateCw,
    figure,
    caption,
    cause: <CauseLine {...cause} />,
    name: `${label}, ${spokenFigureText} ${caption}, ${formatCause(cause, design)}`,
    detail: (
      <>
        <PanelRow label={captionLabel} value={figure} />
        <PanelLine>
          {capitaliseLabel(cause.words)}
          {cause.nodeId !== undefined && (
            <>
              {" "}
              <SubjectLink subject={{ kind: "node", nodeId: cause.nodeId }} />
            </>
          )}
        </PanelLine>
      </>
    ),
  };
};

/**
 * `timeoutRate` is a share of the answers. An attempt that the target refuses gets no answer to wait
 * for, so the calls that time out are a smaller share, and the panel of Errors has it.
 */
const describeLateAnswers = (timeoutMs: number | undefined): string =>
  timeoutMs === undefined
    ? "Responses after the timeout"
    : `Responses later than ${formatLatency(timeoutMs)}`;

const buildCarriesPanel = ({ state, status, timeoutMs }: EdgeSourcesInput): ReactNode => {
  const { baseRps, attemptedRps, timeoutRate } = state;
  const isRetrying =
    status === "retrying" || attemptedRps - baseRps >= baseRps * FAILING_ERROR_SHARE;
  const isTimingOut = timeoutRate >= FAILING_ERROR_SHARE;
  if (!isRetrying && !isTimingOut) return undefined;

  const carriesText = `${formatRpsOf(state, baseRps)} rps`;
  const amplificationText = formatAmplification(state);
  const lateAnswersLabel = describeLateAnswers(timeoutMs);
  return (
    <SourcePanel reading="Carries" value={carriesText}>
      {isRetrying && (
        <>
          <RateRow label="Retries" rps={attemptedRps - baseRps} />
          <RateRow label="Sent in all" rps={attemptedRps} />
          <PanelRow label="Amplification" value={amplificationText} />
        </>
      )}
      {isTimingOut && <ShareRow label={lateAnswersLabel} share={timeoutRate} />}
    </SourcePanel>
  );
};

/** The fan-out of the request class whose p99 wait is the edge's, as the solver picks it. */
const getFanoutOfTheWait = (edge: Edge, state: EdgeState): number => {
  const waits = Object.entries(state.byRequestClass ?? {}).map(([requestClassId, ofClass]) => ({
    requestClassId,
    p99Ms: ofClass.waitMs?.p99 ?? 0,
  }));
  const [first] = waits;
  if (!first) return 1;

  const longest = waits.reduce((worst, wait) => (wait.p99Ms > worst.p99Ms ? wait : worst), first);
  return getRequestClassValueOr<number>(edge.fanout, longest.requestClassId, 1);
};

/**
 * A caller that makes several calls at once waits for the slowest. The solver gives that wait as a
 * term, except where retries make it work the wait out from the terms by number.
 */
const buildFanoutRow = (edge: Edge, state: EdgeState): ReactNode => {
  const fanout = getFanoutOfTheWait(edge, state);
  if (fanout <= 1) return undefined;

  const fanoutText = formatCount(fanout);
  const slowest = state.derivations.callerWaitP99?.terms.find(
    ({ label }) => label === "targetWait",
  );
  return slowest ? (
    <LatencyRow label={`Slowest of ${fanoutText} calls`} ms={slowest.value} />
  ) : (
    <PanelRow label="Calls at once" value={fanoutText} />
  );
};

/**
 * What the CALLER waits here, which is not what the target takes: an edge widens its target's tail
 * for fan-out, cuts it at the timeout, and multiplies it by the attempts that its failures provoke.
 * No share of the caller's budget: its wait is the longest of its calls and not their sum.
 */
const buildWaitPanel = (input: EdgeSourcesInput, waitP99Ms: number): ReactNode => {
  const { edge, state, status, target, timeoutMs, waitedOnForClasses } = input;
  const isWaitedOnLongest = state.setsCallerWait?.p99 === true;
  const isTargetAtALimit =
    target !== undefined && target.status !== "healthy" && target.status !== "idle";
  const isCutOff = timeoutMs !== undefined && waitP99Ms >= timeoutMs;
  const hasCause = isWaitedOnLongest || isTargetAtALimit || isCutOff || status === "retrying";
  if (!hasCause) return undefined;

  const waitText = formatLatencyOf(state, waitP99Ms);
  const timeoutText = timeoutMs === undefined ? "None" : formatLatency(timeoutMs);
  const attemptCount = getSharedValue<RetryPolicy>(edge.retry)?.attempts ?? 1;
  const attemptsText = String(attemptCount);
  const networkMs = edge.networkMs ?? 0;
  return (
    <SourcePanel
      reading="Wait p99"
      value={waitText}
      icon={<Gauge aria-hidden />}
      footer={
        isWaitedOnLongest && (
          <>
            <SubjectLink subject={{ kind: "node", nodeId: edge.from.nodeId }} /> waits longest on
            this call{waitedOnForClasses}.
          </>
        )
      }
    >
      {target && (
        <LatencyRow
          label={<CallLabel verb="p99 of" nodeId={edge.to.nodeId} />}
          ms={target.latencyP99Ms}
        />
      )}
      {buildFanoutRow(edge, state)}
      {networkMs > 0 && <LatencyRow label="Network" ms={networkMs} />}
      {attemptCount > 1 && <PanelRow label="Attempts, at most" value={attemptsText} />}
      <PanelRow label="Timeout" value={timeoutText} />
    </SourcePanel>
  );
};

const buildErrorsPanel = ({ edge, state, status, timeoutMs }: EdgeSourcesInput): ReactNode => {
  if (status !== "failing") return undefined;

  const { targetFailedRate, timedOutRate, breakerRejectedRate } = state.errorBreakdown;
  const errorsText = formatErrorRateOf(state, state.errorRate);
  const timeoutsText =
    timeoutMs === undefined ? "Timed out" : `Timed out at ${formatLatency(timeoutMs)}`;
  return (
    <SourcePanel reading="Errors" value={errorsText} icon={<X aria-hidden />}>
      {targetFailedRate >= SMALLEST_SHOWN_SHARE && (
        <ShareRow
          label={<CallLabel verb="Fails at" nodeId={edge.to.nodeId} />}
          share={targetFailedRate}
        />
      )}
      {timedOutRate >= SMALLEST_SHOWN_SHARE && (
        <ShareRow label={timeoutsText} share={timedOutRate} />
      )}
      {breakerRejectedRate >= SMALLEST_SHOWN_SHARE && (
        <ShareRow label="Breaker refused" share={breakerRejectedRate} />
      )}
    </SourcePanel>
  );
};

/**
 * The wait of a call that nobody waits on, or that gets no answer, is not a figure to read: the
 * solver still gives one, and a number there would say that somebody waits that long.
 */
const getWaitWords = (edge: Edge, target: NodeState | undefined): string | undefined => {
  if (edge.mode === "async" && edge.awaited !== true) return "None";
  return target !== undefined && hasNoAnswers(target) ? "no response" : undefined;
};

/**
 * Which request class this edge is critical FOR, when that is not all of them.
 *
 * The sentence above it is true of the edge and vague about the traffic:
 * `setsCallerWait` on the headline is the worst request class's answer, so an edge
 * that sets the wait for writes and not for reads has always said "this is the
 * call it is waiting on" without saying which call. Per request class flags make the
 * qualifier available, and it is added only when it narrows something —
 * naming every request class would be the same sentence with a list stapled on.
 */
export const getCriticalRequestClassLabel = (
  state: EdgeState,
  requestClasses: readonly RequestClass[],
): string | undefined => {
  const critical = requestClasses.filter(
    (each) => state.byRequestClass?.[each.id]?.setsCallerWait?.p99 === true,
  );
  if (critical.length === 0 || critical.length === requestClasses.length) return undefined;

  return ` for ${critical.map((each) => each.label).join(" and ")}`;
};

/**
 * What an edge does: its status with the cause under it, then how much, how long and how it fails.
 * Both forms of the header take their figures from here, so they say the same about the wait.
 */
export const useEdgeReadings = ({
  edge,
  state,
  waitedOnForClasses,
}: EdgeReadingsInput): EdgeReadings | undefined => {
  const design = useSolvedDesign();
  const solution = useSolution();
  const target = solution.nodes[edge.to.nodeId];
  if (!state) return undefined;

  const timeoutMs = toTimeoutMs(getSharedValue<number>(edge.timeoutMs));
  const status = getEdgeStatus(state);
  const stormErrorRate = solution.retryStorm?.otherState?.errorRate;
  const input = { edge, state, status, target, timeoutMs, waitedOnForClasses, stormErrorRate };
  const { callerWaitMs } = state;
  const carries = {
    label: "Carries",
    value: `${formatRpsOf(state, state.baseRps)} rps`,
    source: buildCarriesPanel(input),
  };
  const waitWords = getWaitWords(edge, target);
  const waitInWords: HeaderReading | undefined =
    waitWords === undefined ? undefined : { label: "Wait", value: waitWords, isWords: true };
  const waitFigures = waitWords === undefined ? callerWaitMs : undefined;
  const waitP50 = waitFigures && {
    label: "Wait p50",
    value: formatLatencyOf(state, waitFigures.p50),
  };
  const waitP99 = waitFigures && {
    label: "Wait p99",
    value: formatLatencyOf(state, waitFigures.p99),
    source: buildWaitPanel(input, waitFigures.p99),
  };
  const errors: HeaderReading = {
    label: "Errors",
    value: formatErrorRateOf(state, state.errorRate),
    source: buildErrorsPanel(input),
    ...(state.errorRate >= FAILING_ERROR_SHARE && { tone: STATUS_COLOUR.saturated }),
  };

  return {
    statusCell: buildStatusCell(input, design),
    all: [carries, waitInWords, waitP50, waitP99, errors].filter(
      (reading) => reading !== undefined,
    ),
    compact: [waitInWords, waitP99, errors].filter((reading) => reading !== undefined),
  };
};
