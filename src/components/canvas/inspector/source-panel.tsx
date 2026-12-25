import { formatErrorRate, formatLatency, formatRps } from "kzkt/simulation/figure-format";

import { InfoPopover } from "@/components/ui/info-hint";
import {
  PanelCard,
  PanelCardBody,
  PanelCardFigure,
  PanelCardFooter,
  PanelCardHeader,
  PanelCardTitle,
} from "@/components/ui/panel";

import { SubjectLink } from "../subject-link";
import { placeBesideTheInspector } from "./beside-the-inspector";
import { PanelRow } from "./health-panel";

import type { ReactElement, ReactNode } from "react";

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
  /** The mark that the board gives the figure, at the left of the title bar. */
  icon?: ReactElement | undefined;
  /** Why the figure is what it is, in the strip at the foot of the panel. */
  footer?: ReactNode;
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
  onSelect?: (() => void) | undefined;
}

/** The dotted name of a figure that has a cause, and the panel that it opens. */
export function SourcePanel({
  reading,
  value,
  label = reading,
  icon,
  footer,
  children,
}: SourcePanelProps) {
  return (
    <span className="self-center">
      <InfoPopover
        label={label}
        buttonLabel={`Why ${label} is ${value}`}
        popoverLabel={reading}
        place={placeBesideTheInspector}
        popoverClassName="w-auto max-w-[90vw] gap-0 bg-transparent p-0 shadow-none ring-0"
      >
        {(close) => (
          <PanelCard data-slot="reading-sources">
            <PanelCardHeader {...(icon && { icon })}>
              <PanelCardTitle>{reading}</PanelCardTitle>
              <PanelCardFigure>{value}</PanelCardFigure>
            </PanelCardHeader>
            <PanelCardBody className="gap-0">
              {typeof children === "function" ? children(close) : children}
            </PanelCardBody>
            {footer && <PanelCardFooter>{footer}</PanelCardFooter>}
          </PanelCard>
        )}
      </InfoPopover>
    </span>
  );
}

/** The panel has room for a long name, so it goes on to a second line and is never cut. */
export function CallLabel({ verb, nodeId, onSelect }: CallLabelProps) {
  const subject = { kind: "node", nodeId } as const;
  return (
    <span className="whitespace-normal">
      {verb} <SubjectLink subject={subject} {...(onSelect && { onSelect })} />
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
