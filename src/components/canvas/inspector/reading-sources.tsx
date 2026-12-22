import { getRefusedShare } from "kzkt/simulation/refused-share";

import { InfoPopover } from "@/components/ui/info-hint";
import {
  ERROR_FLOOR,
  formatCostUnits,
  formatCount,
  formatErrorRate,
  formatLatency,
  formatRps,
} from "@/shared/lib/format";

import { SubjectLink } from "../subject-link";
import { Formula } from "./formula";
import { PanelFooter, PanelHeading, PanelLine, PanelRow } from "./health-panel";

import type { SourcedReading } from "./node-readings";
import type { NodeCause } from "@/board/node-cause";
import type { NodeInstance } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { ErrorSources, WaitSources } from "kzkt/simulation/figure-sources";
import type { NodeState } from "kzkt/simulation/output";
import type { ReactNode } from "react";

interface ReadingSourcesInput {
  node: NodeInstance;
  component: ComponentDefinition;
  state: NodeState;
  cause: NodeCause | undefined;
  errorSources: ErrorSources;
  waitSources: WaitSources;
}

interface SourcePanelProps {
  /** The reading that it explains, as its row writes it: "p99". */
  reading: string;
  value: string;
  /** A function gets `close`, for content that closes the panel when it is used. */
  children: ReactNode | ((close: () => void) => ReactNode);
}

interface RateRowProps {
  label: ReactNode;
  rps: number;
}

interface LatencyRowProps {
  label: ReactNode;
  ms: number;
}

interface ShareRowProps {
  label: ReactNode;
  share: number;
}

interface CallLabelProps {
  verb: "From" | "Waits on";
  nodeId: string;
}

/** A share that would show as "0.0%". */
const SMALLEST_SHOWN_SHARE = 0.0005;
/** The panel names this many calls, and counts the rest. */
const CALLS_SHOWN_COUNT = 5;

/** The share of the offered rate that fails at the node, after what its rate limit refused. */
const describeOwnErrors = ({ state, cause }: ReadingSourcesInput): string => {
  if (state.ceilingDerivation) return "Refused here, pool full";
  if (cause?.kind === "hot-shard") return "Refused here, hot shard full";
  const isAtCapacity = state.status === "saturated" || state.status === "shedding";
  return isAtCapacity ? "Refused here, no capacity left" : "Fails here";
};

const buildOfferedPanel = ({ node, component, state }: ReadingSourcesInput): ReactNode => {
  const { offeredRps, throughputRps, rateLimit, ceilingDerivation } = state;
  const admittedRps = rateLimit?.conformingRps ?? offeredRps;
  const limitedRps = offeredRps - admittedRps;
  const refusedHereRps = Math.max(0, admittedRps - throughputRps);
  const isRefusing = limitedRps + refusedHereRps >= offeredRps * ERROR_FLOOR;
  if (!isRefusing && !ceilingDerivation) return undefined;
  const offeredText = `${formatRps(offeredRps)} rps`;

  return (
    <SourcePanel reading="Offered" value={offeredText}>
      {(close) => (
        <>
          <RateRow label="Served" rps={throughputRps} />
          {limitedRps > 0 && <RateRow label="Refused by the rate limit" rps={limitedRps} />}
          {refusedHereRps > 0 && <RateRow label="Refused here" rps={refusedHereRps} />}
          {ceilingDerivation && (
            <>
              <RateRow label="Serves up to" rps={ceilingDerivation.result} />
              <div className="mt-2 border-t border-border pt-2">
                <Formula
                  derivation={ceilingDerivation}
                  resultUnit="rps"
                  component={component}
                  statedParams={node.params}
                  onSelectEdge={close}
                />
              </div>
            </>
          )}
        </>
      )}
    </SourcePanel>
  );
};

const buildP99Panel = ({ state, waitSources }: ReadingSourcesInput): ReactNode => {
  const split = state.latencyP99BreakdownMs;
  const { slowestCall, isQueueASource, isCallASource } = waitSources;
  const hasSource = isQueueASource || isCallASource;
  if (!split || !hasSource) return undefined;
  const queueingMs = Math.max(0, split.queueingMs);
  const p99Text = formatLatency(state.latencyP99Ms);

  return (
    <SourcePanel reading="p99" value={p99Text}>
      <LatencyRow label="Own work" ms={split.serviceMs} />
      <LatencyRow label="In queue" ms={queueingMs} />
      {slowestCall && (
        <LatencyRow
          label={<CallLabel verb="Waits on" nodeId={slowestCall.nodeId} />}
          ms={split.callWaitMs}
        />
      )}
    </SourcePanel>
  );
};

const buildErrorsPanel = (input: ReadingSourcesInput): ReactNode => {
  const { state, errorSources } = input;
  if (state.errorRate < ERROR_FLOOR) return undefined;

  const errorsText = formatErrorRate(state.errorRate);
  const limitedShare = getRefusedShare(state);
  const ownShare = Math.max(0, errorSources.nodeErrorRate - limitedShare);
  const calls = errorSources.calls.filter((call) => call.errorRate >= SMALLEST_SHOWN_SHARE);
  const hiddenCount = Math.max(0, calls.length - CALLS_SHOWN_COUNT);
  const ownLabel = describeOwnErrors(input);
  const hasOwnRow = ownShare >= SMALLEST_SHOWN_SHARE;
  const isRefusedOrFailedHere = limitedShare > 0 || hasOwnRow;
  const isInTwoPlaces = calls.length > (isRefusedOrFailedHere ? 0 : 1);

  return (
    <SourcePanel reading="Errors" value={errorsText}>
      {limitedShare > 0 && <ShareRow label="Refused by the rate limit" share={limitedShare} />}
      {hasOwnRow && <ShareRow label={ownLabel} share={ownShare} />}
      {calls.slice(0, CALLS_SHOWN_COUNT).map((call) => (
        <ShareRow
          key={call.nodeId}
          label={<CallLabel verb="From" nodeId={call.nodeId} />}
          share={call.errorRate}
        />
      ))}
      {hiddenCount > 0 && <PanelLine>and {String(hiddenCount)} more</PanelLine>}
      {isInTwoPlaces && (
        <div className="mt-2">
          <PanelFooter>
            One request can fail in more than one place, so these can add up to more.
          </PanelFooter>
        </div>
      )}
    </SourcePanel>
  );
};

/** A fleet that grew costs more than the replicas that the design states. */
const buildCostPanel = ({ node, state }: ReadingSourcesInput): ReactNode => {
  if (!node.autoscale || state.replicas === node.replicas) return undefined;

  const costText = formatCostUnits(state.costUnits);
  const runningReplicas = formatCount(state.replicas);
  const statedReplicas = `${formatCount(node.replicas)} to ${formatCount(node.autoscale.maxReplicas)}`;
  return (
    <SourcePanel reading="Cost" value={costText}>
      <PanelRow label="Replicas running" value={runningReplicas} />
      <PanelRow label="Replicas set" value={statedReplicas} />
    </SourcePanel>
  );
};

/**
 * The ⓘ beside each figure that has a cause, and the panel that it opens. A figure with nothing to
 * explain has no mark, so a healthy node is five plain figures.
 */
export const buildReadingSources = (
  input: ReadingSourcesInput,
): Partial<Record<SourcedReading, ReactNode>> => ({
  offered: buildOfferedPanel(input),
  p99: buildP99Panel(input),
  errors: buildErrorsPanel(input),
  cost: buildCostPanel(input),
});

function SourcePanel({ reading, value, children }: SourcePanelProps) {
  return (
    <span className="self-center">
      <InfoPopover
        buttonLabel={`Why ${reading} is ${value}`}
        popoverLabel={reading}
        side="left"
        sideOffset={12}
        anchorSelector="[data-slot=sidebar-container]"
        popoverClassName="w-96 max-w-[90vw] p-3 text-sm text-popover-foreground"
      >
        {(close) => (
          <div data-slot="reading-sources" className="flex flex-col gap-2">
            <PanelHeading>
              <span>
                {reading} <span className="font-mono">{value}</span>
              </span>
            </PanelHeading>
            <div className="flex flex-col">
              {typeof children === "function" ? children(close) : children}
            </div>
          </div>
        )}
      </InfoPopover>
    </span>
  );
}

/** The panel has room for a long name, so it goes on to a second line and is never cut. */
function CallLabel({ verb, nodeId }: CallLabelProps) {
  return (
    <span className="whitespace-normal">
      {verb} <SubjectLink subject={{ kind: "node", nodeId }} />
    </span>
  );
}

function RateRow({ label, rps }: RateRowProps) {
  const rateText = `${formatRps(rps)} rps`;
  return <PanelRow label={label} value={rateText} />;
}

function LatencyRow({ label, ms }: LatencyRowProps) {
  const latencyText = formatLatency(ms);
  return <PanelRow label={label} value={latencyText} />;
}

function ShareRow({ label, share }: ShareRowProps) {
  const shareText = formatErrorRate(share);
  return <PanelRow label={label} value={shareText} />;
}
