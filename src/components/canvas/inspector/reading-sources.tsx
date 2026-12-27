import {
  formatCostUnits,
  formatErrorRate,
  formatLatency,
  getRoundedErrorPercent,
} from "kzkt/simulation/figure-format";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { getRefusedShare } from "kzkt/simulation/refused-share";
import { DollarSign, Gauge, X } from "lucide-react";

import { SOFT_FIGURE_ICON } from "@/components/ui/icons";
import { PanelCardBody, PanelCardFooter, PanelCardSection } from "@/components/ui/panel";
import { plural } from "@/shared/lib/format";

import { buildFormulaCaveat, FormulaBlock } from "./formula";
import { PanelLine, PanelRow } from "./health-panel";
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
type ErrorsInput = Pick<ReadingSourcesInput, "state" | "cause" | "errorSources">;

interface ErrorsRowsProps {
  input: ErrorsInput;
  /** Runs when a node named in a row is pressed. */
  onSelect?: (() => void) | undefined;
}

const describeOwnErrors = ({ state, cause }: ErrorsInput): string => {
  if (state.ceilingDerivation) return "Refused here, thread pool full";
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
    <SourcePanel reading="p99" value={p99Text} icon={<Gauge aria-hidden />}>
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

/** The share refused by the rate limit, the share that fails at the node, and the calls that fail. */
const findErrorShares = ({ state, errorSources }: ErrorsInput) => {
  const limitedShare = getRefusedShare(state);
  const ownShare = Math.max(0, errorSources.nodeErrorRate - limitedShare);
  const calls = errorSources.calls.filter((call) => call.errorRate >= SMALLEST_SHOWN_SHARE);
  return { limitedShare, ownShare, calls };
};

/** Where the errors of a node come from, a row for each place, as its Errors panel lists them. */
export function ErrorsRows({ input, onSelect }: ErrorsRowsProps) {
  const { limitedShare, ownShare, calls } = findErrorShares(input);
  const hiddenCount = Math.max(0, calls.length - CALLS_SHOWN_COUNT);
  const ownLabel = describeOwnErrors(input);
  const hasOwnRow = ownShare >= SMALLEST_SHOWN_SHARE;

  return (
    <>
      {limitedShare > 0 && <ShareRow label="Refused by the rate limit" share={limitedShare} />}
      {hasOwnRow && <ShareRow label={ownLabel} share={ownShare} />}
      {calls.slice(0, CALLS_SHOWN_COUNT).map((call) => (
        <ShareRow
          key={call.nodeId}
          label={<CallLabel verb="From" nodeId={call.nodeId} onSelect={onSelect} />}
          share={call.errorRate}
        />
      ))}
      {hiddenCount > 0 && <PanelLine>and {String(hiddenCount)} more</PanelLine>}
    </>
  );
}

/** The foot of the Errors panel, where the rows add up to more than the figure. */
export const describeErrorsOverlap = (input: ErrorsInput): string | undefined => {
  const { limitedShare, ownShare, calls } = findErrorShares(input);
  const shares = [limitedShare, ownShare, ...calls.map((call) => call.errorRate)];
  const sum = shares.reduce((total, share) => total + share, 0);
  const isMoreThanTheFigure =
    getRoundedErrorPercent(sum) > getRoundedErrorPercent(input.state.errorRate);
  return isMoreThanTheFigure
    ? "One request can fail in more than one place, so these add up to more."
    : undefined;
};

const buildErrorsPanel = (input: ReadingSourcesInput): ReactNode => {
  const { state } = input;
  if (state.errorRate < FAILING_ERROR_SHARE) return undefined;

  const errorsText = formatErrorRate(state.errorRate);
  const footer = describeErrorsOverlap(input);

  return (
    <SourcePanel reading="Errors" value={errorsText} icon={<X aria-hidden />} footer={footer}>
      <ErrorsRows input={input} />
    </SourcePanel>
  );
};

/**
 * What a replica costs and how many run. It opens on every node, although a figure with nothing to
 * explain has no mark elsewhere, because "units" means nothing until it is said what one is.
 */
export const buildCostSource = ({
  component,
  state,
}: Pick<ReadingSourcesInput, "component" | "state">): ReactNode => {
  const costText = formatCostUnits(state.costUnits);
  const eachReplicaText = formatCostUnits(component.baseline.costUnits ?? 0);
  const runningText = plural(state.replicas, "replica", "replicas");
  return (
    <SourcePanel
      reading="Cost"
      value={costText}
      icon={<DollarSign aria-hidden />}
      footer="One unit is what one replica of an app server costs."
    >
      <PanelRow label="Each replica" value={eachReplicaText} isWords />
      <PanelRow label="Running" value={runningText} isWords />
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
