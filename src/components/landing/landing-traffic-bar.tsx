"use client";

import { formatErrorRate, formatRps } from "kzkt/simulation/figure-format";

import { useInteraction } from "@/components/canvas/interaction-provider";
import { useSolution } from "@/components/canvas/solution-provider";
import { BACKGROUND_TONE } from "@/shared/lib/colours";
import { formatFactor } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { BAR_STYLE } from "./landing-frames";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** The bar's scale, as multiples of today's traffic, and the marks along it. */
const RAIL_MAX = 8;
const RAIL_MARKS = [0, 1, 2, 4, 6, 8];
/** A failure share the bar calls out in red. */
const BAD_SHARE = 0.01;

const toRailShare = (factor: number) =>
  `${((Math.min(factor, RAIL_MAX) / RAIL_MAX) * 100).toFixed(2)}%`;

interface LandingTrafficBarProps {
  points: readonly BreakingPoint[];
}

/**
 * The traffic, read off the live solve: how much, where the next part gives way, and what share of
 * requests fails. Compact and centred, at most 740 pixels wide.
 */
export function LandingTrafficBar({ points }: LandingTrafficBarProps) {
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const solution = useSolution();
  const errorRate = solution.system.errorRate;
  const isBad = errorRate >= BAD_SHARE;
  const first = points[0];
  const knobStyle = { left: toRailShare(trafficFactor) };
  const pinStyle = first ? { left: toRailShare(first.atTrafficFactor) } : undefined;
  const pinClass = cn(
    "absolute -top-3 h-[18px] w-0.5 -translate-x-1/2 transition-[left] duration-500",
    BACKGROUND_TONE.warning,
  );

  return (
    <div
      data-landing="bar"
      aria-hidden
      style={BAR_STYLE}
      className="absolute left-1/2 z-10 grid w-[min(740px,calc(100%-32px))] -translate-x-1/2 grid-cols-[88px_minmax(0,1fr)] items-center gap-4 rounded-lg border border-border bg-card/95 px-4 font-mono text-sm opacity-0 sm:grid-cols-[96px_minmax(0,1fr)_150px]"
    >
      <div className="pb-4 leading-tight sm:pb-0">
        <span className="block text-base text-foreground">{formatFactor(trafficFactor)}</span>
        <span className="hidden text-xs text-muted-foreground sm:block">
          {formatRps(solution.system.totalRps)} rps
        </span>
      </div>
      <div
        data-landing="traffic"
        data-max={RAIL_MAX}
        className="relative mb-3 h-1 rounded-full bg-border"
      >
        {pinStyle && <span data-landing="pin" style={pinStyle} className={pinClass} />}
        <span
          style={knobStyle}
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
        />
        {RAIL_MARKS.map((mark) => (
          <span
            key={mark}
            style={{ left: toRailShare(mark) }}
            className="absolute top-2.5 -translate-x-1/2 text-xs text-muted-foreground"
          >
            {mark === 0 ? "0" : formatFactor(mark)}
          </span>
        ))}
      </div>
      <p
        className={cn(
          "absolute bottom-1.5 left-4 text-xs sm:static sm:text-right sm:text-sm",
          isBad ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {formatErrorRate(errorRate)} fail
      </p>
    </div>
  );
}
