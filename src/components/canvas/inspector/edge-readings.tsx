import { getNodeDisplayName } from "kzkt/design/display-name";
import { RotateCw } from "lucide-react";

import {
  type CallFailure,
  type EdgeStatus,
  findCallFailure,
  getEdgeStatus,
} from "@/board/edge-cause";
import { TEXT_TONE, type Tone, TRACK_COLOUR } from "@/shared/lib/colours";
import {
  capitaliseLabel,
  ERROR_FLOOR,
  formatErrorRate,
  formatLatency,
  formatRps,
} from "@/shared/lib/format";

import { components } from "../registry";
import { useSolution, useSolvedDesign } from "../solution-provider";
import { SubjectLink } from "../subject-link";
import { CauseLine, type CauseWords, formatCause } from "./cause-line";
import { HealthCard, type HealthCellWords } from "./health-card";
import { PanelFooter, PanelLine, PanelRow } from "./health-panel";
import { PinnedReadings } from "./pinned-readings";
import { Reading } from "./reading";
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

import type { Design, Edge, RetryPolicy } from "kzkt/design/design";
import type { EdgeState, NodeState } from "kzkt/simulation/output";
import type { ReactNode } from "react";

interface EdgeReadingsProps {
  title: string;
  edge: Edge;
  state: EdgeState;
  /** " for Orders", when the caller waits on this call for some of its request classes only. */
  waitedOnForClasses: string | undefined;
}

interface EdgeSourcesInput extends Omit<EdgeReadingsProps, "title"> {
  status: EdgeStatus;
  target: NodeState | undefined;
  timeoutMs: number | undefined;
}

const EDGE_STATUS_TONE: Record<EdgeStatus, Tone> = {
  failing: TRACK_COLOUR.failing,
  retrying: TRACK_COLOUR.degraded,
  healthy: TRACK_COLOUR.healthy,
};

const formatAmplification = (state: EdgeState): string => `${state.amplification.toFixed(2)}×`;

const describeTimeouts = (timeoutMs: number | undefined): string =>
  timeoutMs === undefined ? "timed out" : `timed out at ${formatLatency(timeoutMs)}`;

const toFailureWords = (
  failure: CallFailure,
  edge: Edge,
  timeoutMs: number | undefined,
): CauseWords => {
  if (failure === "timeout") return { words: describeTimeouts(timeoutMs) };
  if (failure === "breaker") return { words: "breaker open" };
  return { words: "from", nodeId: edge.to.nodeId };
};

/** The status of an edge as the first row of the health card, with its cause under it. */
const buildStatusCell = (
  { edge, state, status, timeoutMs }: EdgeSourcesInput,
  design: Pick<Design, "nodes">,
): HealthCellWords => {
  const label = EDGE_STATUS_LABEL[status];
  const tone = EDGE_STATUS_TONE[status];
  const base = { kind: "now" as const, label, tone, caption: undefined, compactFigure: undefined };
  if (status === "healthy") return { ...base, figure: undefined, name: label, heading: label };

  const isFailing = status === "failing";
  const figureText = isFailing ? formatErrorRate(state.errorRate) : formatAmplification(state);
  const caption = isFailing ? "errors" : "amplification";
  const captionLabel = capitaliseLabel(caption);
  const cause: CauseWords = isFailing
    ? toFailureWords(findCallFailure(state), edge, timeoutMs)
    : { words: "on", nodeId: edge.to.nodeId };
  const figure = <span className={TEXT_TONE[tone]}>{figureText}</span>;
  const targetName = getNodeDisplayName(edge.to.nodeId, design, components);

  return {
    ...base,
    isFailing,
    icon: RotateCw,
    figure,
    caption,
    cause: <CauseLine {...cause} />,
    name: `${label}, ${figureText} ${caption}, ${formatCause(cause, design)}`,
    heading: <span className={TEXT_TONE[tone]}>{label}</span>,
    detail: (
      <>
        <PanelRow label={captionLabel} value={figure} />
        {cause.nodeId === undefined ? (
          <PanelLine>{capitaliseLabel(cause.words)}.</PanelLine>
        ) : (
          <PanelRow label={isFailing ? "Errors from" : "Retries on"} value={targetName} isWords />
        )}
      </>
    ),
  };
};

const buildCarriesPanel = ({ state, status }: EdgeSourcesInput): ReactNode => {
  const { baseRps, attemptedRps, timeoutRate } = state;
  const isRetrying = status === "retrying" || attemptedRps - baseRps >= baseRps * ERROR_FLOOR;
  const isTimingOut = timeoutRate >= ERROR_FLOOR;
  if (!isRetrying && !isTimingOut) return undefined;

  const carriesText = `${formatRps(baseRps)} rps`;
  const amplificationText = formatAmplification(state);
  return (
    <SourcePanel reading="Carries" value={carriesText}>
      {isRetrying && (
        <>
          <RateRow label="Retries" rps={attemptedRps - baseRps} />
          <RateRow label="Sent in all" rps={attemptedRps} />
          <PanelRow label="Amplification" value={amplificationText} />
        </>
      )}
      {isTimingOut && <ShareRow label="Attempts that time out" share={timeoutRate} />}
    </SourcePanel>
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

  const waitText = formatLatency(waitP99Ms);
  const timeoutText = timeoutMs === undefined ? "none" : formatLatency(timeoutMs);
  const attemptCount = getSharedValue<RetryPolicy>(edge.retry)?.attempts ?? 1;
  const attemptsText = String(attemptCount);
  const networkMs = edge.networkMs ?? 0;
  return (
    <SourcePanel reading="Caller wait p99" value={waitText}>
      {target && (
        <LatencyRow
          label={<CallLabel verb="p99 of" nodeId={edge.to.nodeId} />}
          ms={target.latencyP99Ms}
        />
      )}
      {networkMs > 0 && <LatencyRow label="Network" ms={networkMs} />}
      {attemptCount > 1 && <PanelRow label="Attempts, at most" value={attemptsText} />}
      <PanelRow label="Timeout" value={timeoutText} />
      {isWaitedOnLongest && (
        <div className="mt-2">
          <PanelFooter>
            <SubjectLink subject={{ kind: "node", nodeId: edge.from.nodeId }} /> waits longest on
            this call{waitedOnForClasses}.
          </PanelFooter>
        </div>
      )}
    </SourcePanel>
  );
};

const buildErrorsPanel = ({ edge, state, status, timeoutMs }: EdgeSourcesInput): ReactNode => {
  if (status !== "failing") return undefined;

  const { targetFailedRate, timedOutRate, breakerRejectedRate } = state.errorBreakdown;
  const errorsText = formatErrorRate(state.errorRate);
  const timeoutsText =
    timeoutMs === undefined ? "Timed out" : `Timed out at ${formatLatency(timeoutMs)}`;
  return (
    <SourcePanel reading="Errors" value={errorsText}>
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
 * What an edge does: its status with the cause under it, then how much, how long and how it fails.
 *
 * An unawaited edge has no wait, because its caller is gone before the answer.
 */
export function EdgeReadings({ title, edge, state, waitedOnForClasses }: EdgeReadingsProps) {
  const design = useSolvedDesign();
  const target = useSolution().nodes[edge.to.nodeId];
  const timeoutMs = getSharedValue<number>(edge.timeoutMs);
  const status = getEdgeStatus(state);
  const input = { edge, state, status, target, timeoutMs, waitedOnForClasses };
  const statusCell = buildStatusCell(input, design);
  const { callerWaitMs } = state;
  const carriesText = `${formatRps(state.baseRps)} rps`;
  const errorsText = formatErrorRate(state.errorRate);
  const waitP50Text = callerWaitMs && formatLatency(callerWaitMs.p50);
  const waitP99Text = callerWaitMs && formatLatency(callerWaitMs.p99);

  const carriesSource = buildCarriesPanel(input);
  const waitSource = callerWaitMs && buildWaitPanel(input, callerWaitMs.p99);
  const errorsSource = buildErrorsPanel(input);

  return (
    <PinnedReadings label={`${title}, now`}>
      <div className="mb-2">
        <HealthCard cells={[statusCell]} />
      </div>
      <Reading label="Carries" value={carriesText} mark={carriesSource} />
      {waitP50Text !== undefined && <Reading label="Caller wait p50" value={waitP50Text} />}
      {waitP99Text !== undefined && (
        <Reading label="Caller wait p99" value={waitP99Text} mark={waitSource} />
      )}
      <Reading label="Errors" value={errorsText} mark={errorsSource} />
    </PinnedReadings>
  );
}
