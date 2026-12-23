import { RequestClassKindTag } from "@/components/ui/request-class-kind-tag";
import { formatRps } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import type { NodeStatus } from "kzkt/primitives";
import type { RequestClassKind } from "kzkt/simulation/workload";

interface MeterBarProps {
  /** The text of `getMeterReading`: the rate, or the rate against the capacity, with its unit. */
  reading: string;
  utilisation: number;
  status: NodeStatus;
  /** The shed threshold of the component. No tick where it has none. */
  shedAbove?: number | undefined;
  readRps?: never;
  writeRps?: never;
  className?: string | undefined;
}

interface CarriedBarProps {
  /** What an edge carries. A rate of zero takes no part of the bar. */
  readRps: number;
  writeRps: number;
  reading?: never;
  utilisation?: never;
  status?: never;
  shedAbove?: never;
  className?: string | undefined;
}

type LoadBarProps = MeterBarProps | CarriedBarProps;

interface CarriedKind {
  kind: RequestClassKind;
  word: string;
  rps: number;
  fill: string;
}

/** The statuses that the fill itself shows. In every other one the bar is the board's meter. */
const FILL_OF_STATUS: Partial<Record<NodeStatus, string>> = {
  shedding: "bg-status-shedding/55",
  saturated: "bg-status-saturated/55",
};

/**
 * Text of 12 px needs a contrast of 4.5 on the fill. The blue gives 3.6 at 55% and 4.8 at 45%.
 * The orange and the red of a status give 4.6 and 5.3 at 55%, so they stay there.
 */
const METER_FILL = "bg-(--canvas-gauge)/45";

const TRACK =
  "relative h-4.5 w-full shrink-0 bg-(--canvas-meter-track) in-data-[size=card]:h-4 in-data-[size=edge]:h-1";

const TEXT =
  "font-mono text-xs leading-4.5 whitespace-nowrap text-canvas-label in-data-[size=card]:leading-4 in-data-[size=edge]:hidden";

function MeterBar({ reading, utilisation, status, shedAbove, className }: MeterBarProps) {
  const filledShare = Math.min(Math.max(utilisation, 0), 1);
  const fillStyle = { width: `${String(filledShare * 100)}%` };
  const fillClass = FILL_OF_STATUS[status] ?? METER_FILL;
  const hasTick = shedAbove !== undefined && shedAbove > 0 && shedAbove < 1;
  const tickStyle = hasTick ? { left: `${String(shedAbove * 100)}%` } : undefined;

  return (
    <div data-slot="load-bar" className={cn(TRACK, className)}>
      <span
        aria-hidden
        data-slot="load-bar-fill"
        className={cn("absolute inset-y-0 left-0", fillClass)}
        style={fillStyle}
      />
      {tickStyle && (
        <span
          aria-hidden
          data-slot="load-bar-tick"
          className="absolute top-0 h-2/5 w-px bg-canvas-label/90"
          style={tickStyle}
        />
      )}
      <span className={cn("relative block text-center", TEXT)}>{reading}</span>
    </div>
  );
}

/** "Reads 9.1k rps, writes 480 rps": the words that the marks on the bar stand for. */
const describeCarried = (carried: readonly CarriedKind[]): string => {
  const sentence = carried.map(({ word, rps }) => `${word} ${formatRps(rps)} rps`).join(", ");

  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
};

/**
 * The reads and the writes, each as wide as its share. A part that is not zero is never too thin
 * to see. Two kinds are named at the two ends, however small a part is, and one kind in the centre.
 */
function CarriedBar({ readRps, writeRps, className }: CarriedBarProps) {
  const kinds: readonly CarriedKind[] = [
    { kind: "read", word: "reads", rps: readRps, fill: METER_FILL },
    { kind: "write", word: "writes", rps: writeRps, fill: "bg-(--canvas-gauge)/30" },
  ];
  const carried = kinds.filter(({ rps }) => rps > 0);
  const totalRps = readRps + writeRps;
  const placement = carried.length > 1 ? "justify-between" : "justify-center";
  const accessibleName = carried.length > 0 ? describeCarried(carried) : "Carries nothing";

  return (
    <div
      data-slot="load-bar"
      role="img"
      aria-label={accessibleName}
      className={cn(TRACK, className)}
    >
      <span className="absolute inset-0 flex">
        {carried.map(({ kind, rps, fill }) => {
          const partStyle = { width: `${String((rps / totalRps) * 100)}%` };
          return (
            <span
              key={kind}
              data-slot="load-bar-part"
              data-kind={kind}
              className={cn("h-full min-w-0.75", fill)}
              style={partStyle}
            />
          );
        })}
      </span>
      <span
        data-slot="load-bar-labels"
        className={cn("relative flex px-4 in-data-[size=card]:px-3", placement, TEXT)}
      >
        {carried.map(({ kind, rps }) => (
          <span key={kind} className="flex items-center gap-1">
            <RequestClassKindTag kind={kind} />
            {formatRps(rps)}
          </span>
        ))}
      </span>
    </div>
  );
}

/**
 * The bar of a card, from edge to edge of a panel or of an inspector section: the meter of a node,
 * or what an edge carries. It is shorter inside an element with `data-size="card"`, which the card
 * of a node link or of an edge is, and a thin line with no words inside `data-size="edge"`, the
 * lower edge of a compact header.
 */
export function LoadBar(props: LoadBarProps) {
  if (props.reading === undefined) return <CarriedBar {...props} />;

  return <MeterBar {...props} />;
}
