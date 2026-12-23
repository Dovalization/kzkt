import { getRefusedShare } from "kzkt/simulation/refused-share";

import { SOFT_FIGURE_ICON } from "@/components/ui/icons";
import { PanelCardBody, PanelCardFooter, PanelCardSection } from "@/components/ui/panel";
import {
  ERROR_FLOOR,
  formatCostUnits,
  formatCount,
  formatErrorRate,
  formatLatency,
  roundedErrorPercent,
} from "@/shared/lib/format";

import { buildFormulaCaveat, FormulaBlock } from "./formula";
import { PanelFooter, PanelLine, PanelRow } from "./health-panel";
import {
  CallLabel,
  LatencyRow,
  RateRow,
  ShareRow,
  SMALLEST_SHOWN_SHARE,
  SourcePanel,
} from "./source-panel";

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

/** The panel names this many calls, and counts the rest. */
const CALLS_SHOWN_COUNT = 5;

/** The share of the offered rate that fails at the node, after what its rate limit refused. */
const describeOwnErrors = ({ state, cause }: ReadingSourcesInput): string => {
  if (state.ceilingDerivation) return "Refused here, pool full";
  if (cause?.kind === "hot-shard") return "Refused here, hot shard full";
  const isAtCapacity = state.status === "saturated" || state.status === "shedding";
  return isAtCapacity ? "Refused here, no capacity left" : "Fails here";
};

interface OfferedRowsProps {
  state: NodeState;
}

type CeilingFormulaProps = Pick<ReadingSourcesInput, "node" | "component" | "state">;

/** What a node was offered and what became of it, under the formula of its utilisation. */
export function OfferedRows({ state }: OfferedRowsProps) {
  const { offeredRps, throughputRps, rateLimit } = state;
  const admittedRps = rateLimit?.conformingRps ?? offeredRps;
  const limitedRps = offeredRps - admittedRps;
  const refusedHereRps = Math.max(0, admittedRps - throughputRps);

  return (
    <div data-slot="offered-rows" className="flex flex-col">
      <RateRow label="Offered" rps={offeredRps} />
      <RateRow label="Served" rps={throughputRps} />
      {limitedRps > 0 && <RateRow label="Refused by the rate limit" rps={limitedRps} />}
      {refusedHereRps > 0 && <RateRow label="Refused here" rps={refusedHereRps} />}
    </div>
  );
}

/**
 * A pool serves up to what its threads can turn round, which the panel of the status works out. A
 * term that rests on a soft figure says so in the panel's footer.
 */
export function CeilingFormula({ node, component, state }: CeilingFormulaProps) {
  const { ceilingDerivation } = state;
  if (!ceilingDerivation) return null;
  const caveat = buildFormulaCaveat(ceilingDerivation, component, node.params);

  return (
    <>
      <PanelCardBody data-slot="ceiling-formula" className="border-t border-border">
        <PanelCardSection heading="What its threads can serve">
          <FormulaBlock derivation={ceilingDerivation} resultUnit="rps" />
        </PanelCardSection>
      </PanelCardBody>
      {caveat && (
        <PanelCardFooter icon={<SOFT_FIGURE_ICON aria-hidden />}>{caveat}</PanelCardFooter>
      )}
    </>
  );
}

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
  const shares = [limitedShare, ownShare, ...calls.map((call) => call.errorRate)];
  const sum = shares.reduce((total, share) => total + share, 0);
  const isMoreThanTheFigure = roundedErrorPercent(sum) > roundedErrorPercent(state.errorRate);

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
      {isMoreThanTheFigure && (
        <div className="mt-2">
          <PanelFooter>
            One request can fail in more than one place, so these add up to more.
          </PanelFooter>
        </div>
      )}
    </SourcePanel>
  );
};

/** A fleet that grew costs more than the replicas that the design states. */
export const buildCostSource = ({
  node,
  state,
}: Pick<ReadingSourcesInput, "node" | "state">): ReactNode => {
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
 * The dotted name of each figure that has a cause, and the panel that it opens. A figure with nothing to
 * explain has no mark, so a healthy node is five plain figures.
 */
export const buildReadingSources = (
  input: ReadingSourcesInput,
): Partial<Record<SourcedReading, ReactNode>> => ({
  p99: buildP99Panel(input),
  errors: buildErrorsPanel(input),
});
