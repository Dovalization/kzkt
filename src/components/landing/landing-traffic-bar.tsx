"use client";

import { formatRps } from "kzkt/simulation/figure-format";

import { useSolution, useSolveInput } from "@/components/canvas/solution-provider";
import { BACKGROUND_TONE } from "@/shared/lib/colours";
import { formatFactor } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { BAR_STYLE } from "./landing-frames";
import { BAD_SHARE } from "./landing-story";
import { describeFailingShare } from "./landing-story-words";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

/** The marks along the rail, as multiples of today's traffic, for each place the rail can end. */
const RAIL_MARKS: Record<number, readonly number[]> = {
  8: [0, 1, 2, 4, 6, 8],
  16: [0, 2, 4, 8, 12, 16],
};

interface LandingTrafficBarProps {
  points: readonly BreakingPoint[];
  /** The traffic at the rail's right end, as a multiple of today's. */
  railEnd: number;
}

/**
 * The traffic, read off the live solve: how much, where the next part gives way, and what share of
 * requests fails. Every figure is the same solve's, so the traffic never stands beside the
 * failures of the traffic before it. Compact and centred, at most 740 pixels wide.
 */
export function LandingTrafficBar({ points, railEnd }: LandingTrafficBarProps) {
  const toRailShare = (factor: number) =>
    `${((Math.min(factor, railEnd) / railEnd) * 100).toFixed(2)}%`;
  const marks = RAIL_MARKS[railEnd] ?? [0, railEnd];
  const trafficFactor = useSolveInput().trafficFactor ?? 1;
  const solution = useSolution();
  const errorRate = solution.system.errorRate;
  const isBad = errorRate >= BAD_SHARE;
  const failingText = describeFailingShare(errorRate).figure;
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
      className="absolute left-1/2 z-10 grid w-[min(740px,calc(100%-32px))] -translate-x-1/2 grid-cols-[144px_minmax(0,1fr)] items-center gap-4 rounded-lg border border-border bg-card/95 px-4 font-mono text-sm opacity-0 sm:grid-cols-[96px_minmax(0,1fr)_180px]"
    >
      <div className="pb-4 leading-tight sm:pb-0">
        <span className="block text-base text-foreground">{formatFactor(trafficFactor)}</span>
        <span className="hidden text-xs text-muted-foreground sm:block">
          {formatRps(solution.system.totalRps)} rps
        </span>
      </div>
      <div
        data-landing="traffic"
        data-max={railEnd}
        className="relative mb-3 h-1 rounded-full bg-border"
      >
        {pinStyle && <span data-landing="pin" style={pinStyle} className={pinClass} />}
        <span
          style={knobStyle}
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
        />
        {marks.map((mark) => (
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
          "absolute bottom-1.5 left-4 text-xs whitespace-nowrap sm:static sm:text-right sm:text-sm",
          isBad ? "text-destructive" : "text-muted-foreground",
        )}
      >
        {failingText} fail
      </p>
    </div>
  );
}
