import { cn } from "@/shared/utils/cn";

import type { NodeStatus } from "kzkt/primitives";

interface LoadBarProps {
  /** The text of `getMeterReading`: the rate, or the rate against the capacity, with its unit. */
  reading: string;
  utilisation: number;
  status: NodeStatus;
  /** The shed threshold of the component. No tick where it has none. */
  shedAbove?: number | undefined;
  className?: string | undefined;
}

/** The statuses that the fill itself shows. In every other one the bar is the board's meter. */
const FILL_OF_STATUS: Partial<Record<NodeStatus, string>> = {
  shedding: "bg-status-shedding/55",
  saturated: "bg-status-saturated/55",
};

const METER_FILL = "bg-(--canvas-gauge)/55";

/**
 * The meter of a node's card, from edge to edge of a panel or of an inspector section. It is
 * shorter inside an element with `data-size="card"`, which the card of a node link is.
 */
export function LoadBar({ reading, utilisation, status, shedAbove, className }: LoadBarProps) {
  const filledShare = Math.min(Math.max(utilisation, 0), 1);
  const fillStyle = { width: `${String(filledShare * 100)}%` };
  const fillClass = FILL_OF_STATUS[status] ?? METER_FILL;
  const hasTick = shedAbove !== undefined && shedAbove > 0 && shedAbove < 1;
  const tickStyle = hasTick ? { left: `${String(shedAbove * 100)}%` } : undefined;

  return (
    <div
      data-slot="load-bar"
      className={cn(
        "relative h-4.5 w-full shrink-0 bg-(--canvas-meter-track) in-data-[size=card]:h-4",
        className,
      )}
    >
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
      <span className="relative block text-center font-mono text-xs leading-4.5 whitespace-nowrap text-canvas-label in-data-[size=card]:leading-4">
        {reading}
      </span>
    </div>
  );
}
