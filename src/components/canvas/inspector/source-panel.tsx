import { InfoPopover } from "@/components/ui/info-hint";
import { formatErrorRate, formatLatency, formatRps } from "@/shared/lib/format";

import { SubjectLink } from "../subject-link";
import { PanelHeading, PanelRow } from "./health-panel";

import type { ReactNode } from "react";

/** A smaller share would show as "0.00%", so a panel leaves it out. */
export const SMALLEST_SHOWN_SHARE = 0.00005;

/** Below this, one decimal would round a share up to twice its size or down to nothing. */
const TWO_DECIMALS_BELOW = 0.001;

interface SourcePanelProps {
  /** The reading that it explains, as its row writes it: "p99". Its name opens the panel. */
  reading: string;
  value: string;
  /** A shorter name for the trigger, where its row has less room: "Wait p99". */
  label?: string | undefined;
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
  /** The words before the name of the node: "From", "Waits on". */
  verb: string;
  nodeId: string;
}

/** The dotted name of a figure that has a cause, and the panel that it opens. */
export function SourcePanel({ reading, value, label = reading, children }: SourcePanelProps) {
  return (
    <span className="self-center">
      <InfoPopover
        label={label}
        buttonLabel={`Why ${label} is ${value}`}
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
export function CallLabel({ verb, nodeId }: CallLabelProps) {
  return (
    <span className="whitespace-normal">
      {verb} <SubjectLink subject={{ kind: "node", nodeId }} />
    </span>
  );
}

export function RateRow({ label, rps }: RateRowProps) {
  const rateText = `${formatRps(rps)} rps`;
  return <PanelRow label={label} value={rateText} />;
}

export function LatencyRow({ label, ms }: LatencyRowProps) {
  const latencyText = formatLatency(ms);
  return <PanelRow label={label} value={latencyText} />;
}

export function ShareRow({ label, share }: ShareRowProps) {
  const shareText =
    share < TWO_DECIMALS_BELOW ? `${(share * 100).toFixed(2)}%` : formatErrorRate(share);
  return <PanelRow label={label} value={shareText} />;
}
