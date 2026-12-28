"use client";

import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatFactor } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";
import type { ReactNode } from "react";

interface TrafficRangeProps {
  label: string;
  value: number;
  max: number;
  step: number;
  /** What a screen reader says for the value, where the number alone does not say what it is of. */
  valueText?: string | undefined;
  isDisabled?: boolean | undefined;
  onChange: (trafficFactor: number) => void;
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
  children,
}: TrafficRangeProps) {
  return (
    <div className="min-w-0 [--thumb:1rem]">
      <div className="relative h-8">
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
          className="absolute top-[7px] h-1 w-full cursor-pointer touch-pan-y appearance-none rounded-full bg-border disabled:cursor-not-allowed disabled:opacity-50 [&::-moz-range-thumb]:size-(--thumb) [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary [&::-webkit-slider-thumb]:size-(--thumb) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary"
        />
        <div className="@container pointer-events-none absolute top-0 right-[calc(var(--thumb)/2)] bottom-3.5 left-[calc(var(--thumb)/2)]">
          {children}
        </div>
      </div>
    </div>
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
