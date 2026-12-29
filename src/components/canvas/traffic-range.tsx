"use client";

import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";

import {
  BACKGROUND_TONE,
  COLOUR_TONE,
  STATUS_COLOUR,
  TEXT_TONE,
  type Tone,
} from "@/shared/lib/colours";
import { formatFactor } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";
import type { CSSProperties, ReactNode } from "react";

/** What the rail under the thumb says about the traffic on each side of the first break. */
export interface TrafficRail {
  /** Where the first part gives way. None while the points are computed, or where none gives way. */
  firstBreak: BreakingPoint | undefined;
  /** From the break to the thumb, bright: what the solve at the thumb's traffic says. */
  pastTone: Tone;
  /** The traffic of that solve. At or past the break, the thumb takes `pastTone` too. */
  trafficFactor: number;
  /** From past both to the end of the rail, faint: what the solve at the end says. */
  aheadTone: Tone;
}

/** Red where requests fail, by the share at which a node's status says so, and orange where a part only degrades. */
export const toRailTone = (errorRate: number): Tone =>
  errorRate >= FAILING_ERROR_SHARE ? STATUS_COLOUR.failing : STATUS_COLOUR.shedding;

interface TrafficRangeProps {
  label: string;
  value: number;
  max: number;
  step: number;
  /** What a screen reader says for the value, where the number alone does not say what it is of. */
  valueText?: string | undefined;
  isDisabled?: boolean | undefined;
  onChange: (trafficFactor: number) => void;
  /** The colours of the rail. Without them the rail is grey from end to end. */
  rail?: TrafficRail | undefined;
  /** The marks on the track: the scale and the pins, in the coordinates of the thumb. */
  children?: ReactNode;
}

interface TrafficScaleProps {
  factors: readonly number[];
  max: number;
  /** The one multiple the scale names in bold: the top of the track, when the design holds to there. */
  emphasisedFactor?: number | undefined;
  /** A word in place of a multiple, where the scale says what the multiple is. */
  names?: Readonly<Record<number, string>> | undefined;
}

interface PinFlagProps {
  /** Where the flag stands, as a CSS length along the track. */
  left: string;
  status: BreakingPoint["status"];
  isLanding: boolean;
}

interface RailWithBreakProps {
  pastTone: Tone;
  aheadTone: Tone;
}

export const toTrackPosition = (factor: number, max: number): string =>
  `${((factor / max) * 100).toString()}%`;

/**
 * The traffic slider: a range input, and over it the marks the caller puts on the track.
 *
 * `--thumb` is the width of the thumb: its centre moves from half of it to the track's end less
 * half of it, and the marks take the same path. The marks' layer ends where the numbers of the
 * scale start, so they stand inside the control row, on its bottom line. The input keeps its own
 * behaviour, so nothing here reimplements dragging. A swipe up or down on it scrolls the page.
 */
export function TrafficRange({
  label,
  value,
  max,
  step,
  valueText,
  isDisabled,
  onChange,
  rail,
  children,
}: TrafficRangeProps) {
  const breakShare = rail?.firstBreak && rail.firstBreak.atTrafficFactor / max;
  const railStyle = {
    "--rail-value": value / max,
    ...(rail &&
      breakShare !== undefined && {
        "--rail-break": breakShare,
        "--rail-past-colour": COLOUR_TONE[rail.pastTone],
        "--rail-solved": rail.trafficFactor / max,
      }),
  } as CSSProperties;

  return (
    <div className="min-w-0 [--thumb:1rem]">
      <div style={railStyle} className="relative h-8">
        <TrafficRailLine max={max} rail={rail} />
        <input
          type="range"
          aria-label={label}
          aria-valuetext={valueText}
          min={0}
          max={max}
          step={step}
          value={value}
          disabled={isDisabled}
          onChange={(event) => {
            onChange(event.target.valueAsNumber);
          }}
          className="absolute top-[7px] h-1 w-full cursor-pointer touch-pan-y appearance-none rounded-full bg-transparent disabled:cursor-not-allowed disabled:opacity-50 [&::-moz-range-thumb]:size-(--thumb) [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-track]:bg-transparent [&::-webkit-slider-thumb]:size-(--thumb) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full traffic-thumb"
        />
        <div className="@container pointer-events-none absolute top-0 right-[calc(var(--thumb)/2)] bottom-3.5 left-[calc(var(--thumb)/2)]">
          {children}
        </div>
      </div>
    </div>
  );
}

/** A length along the rail to the thumb's centre at a share of the range, as CSS. */
const toRailLength = (share: string): string =>
  `calc(var(--thumb) / 2 + (100% - var(--thumb)) * ${share})`;

const PAST_WIDTH = "calc((100% - var(--thumb)) * max(0, var(--rail-value) - var(--rail-break)))";

/**
 * The rail under the thumb: blue up to the thumb while the traffic holds, bright from the first
 * break to the thumb, faint from past both to the end, and grey between the thumb and the break.
 * The thumb's share comes from `--rail-value`, so a move of the thumb draws no React tree again.
 */
function TrafficRailLine({ max, rail }: { max: number; rail: TrafficRail | undefined }) {
  const breakShare = rail?.firstBreak && rail.firstBreak.atTrafficFactor / max;
  const holdsStyle = { width: toRailLength("var(--rail-value)") };
  const parts =
    rail &&
    (breakShare === undefined ? (
      <span style={holdsStyle} className="absolute inset-y-0 left-0 bg-primary" />
    ) : (
      <RailWithBreak pastTone={rail.pastTone} aheadTone={rail.aheadTone} />
    ));

  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-[7px] h-1 overflow-hidden rounded-full bg-border"
    >
      {parts}
    </div>
  );
}

/**
 * The rail round a break, in three parts: blue up to the thumb or the break, bright from the break
 * to the thumb, faint from past both to the end. `--rail-break` is the slider's, which the thumb
 * reads too.
 */
function RailWithBreak({ pastTone, aheadTone }: RailWithBreakProps) {
  const holdsStyle = { width: toRailLength("min(var(--rail-value), var(--rail-break))") };
  const pastStyle = { left: toRailLength("var(--rail-break)"), width: PAST_WIDTH };
  const aheadStyle = { left: toRailLength("max(var(--rail-value), var(--rail-break))") };

  return (
    <span className="absolute inset-0">
      <span style={holdsStyle} className="absolute inset-y-0 left-0 bg-primary" />
      <span style={pastStyle} className={cn("absolute inset-y-0", BACKGROUND_TONE[pastTone])} />
      <span
        style={aheadStyle}
        className={cn("absolute inset-y-0 right-0 opacity-25", BACKGROUND_TONE[aheadTone])}
      />
    </span>
  );
}

/** The labelled multiples of the scale, under the track. */
export function TrafficScale({ factors, max, emphasisedFactor, names }: TrafficScaleProps) {
  return factors.map((factor) => (
    <span
      key={factor}
      aria-hidden="true"
      style={{ left: toTrackPosition(factor, max) }}
      className={cn(
        "absolute top-full -translate-x-1/2 font-mono text-2xs leading-[14px] text-muted-foreground-subtle",
        factor === emphasisedFactor && "font-semibold text-muted-foreground",
      )}
    >
      {names?.[factor] ?? (factor === 0 ? "0" : formatFactor(factor))}
    </span>
  ));
}

/**
 * The mark of one breaking point: a stick through the track under a triangle, in the colour of the
 * status it gives way to. It thickens when the button around it has the pointer or the focus.
 */
export function PinFlag({ left, status, isLanding }: PinFlagProps) {
  return (
    <span
      aria-hidden
      style={{ left }}
      className={cn("absolute inset-y-0 w-0", TEXT_TONE[STATUS_COLOUR[status]])}
    >
      <span className="absolute top-1/2 -mt-4 -ml-1 border-x-4 border-t-[6px] border-x-transparent border-t-current" />
      <span
        className={cn(
          "absolute top-1/2 -mt-2.5 -ml-px h-3.5 w-0.5 rounded-full bg-current group-hover:-ml-[1.5px] group-hover:h-[18px] group-hover:w-[3px] group-focus-visible:-ml-[1.5px] group-focus-visible:h-[18px] group-focus-visible:w-[3px]",
          isLanding && "headroom-pin-landing",
        )}
      />
    </span>
  );
}
