"use client";

import { useLineDescription } from "./setting-line";

import type { RequestClassKind } from "kzkt/simulation/workload";
import type { CSSProperties } from "react";

interface ReadWriteSliderProps {
  writeShare: number;
  disabled: boolean;
  onWriteShareChange: (share: number) => void;
}

interface ReadWriteRangeProps extends ReadWriteSliderProps {
  id?: string;
}

interface SplitRangeProps extends ReadWriteRangeProps {
  "aria-describedby"?: string | undefined;
  "aria-label"?: string | undefined;
}

interface ShareProps {
  kind: RequestClassKind;
  percent: number;
}

const RANGE_CLASS =
  "h-1.5 min-w-0 flex-1 cursor-pointer appearance-none rounded-full accent-foreground disabled:cursor-not-allowed disabled:opacity-50";

/** The reads in the blue of the meter and the writes a shade darker, as on an edge's bar. */
const toTrackStyle = (readPercent: number): CSSProperties => {
  const reads = "color-mix(in oklab, var(--canvas-gauge) 45%, transparent)";
  const writes = "color-mix(in oklab, var(--canvas-gauge) 30%, transparent)";
  const split = `${String(readPercent)}%`;

  return {
    background: `linear-gradient(to right, ${reads} 0 ${split}, ${writes} ${split} 100%)`,
  };
};

/** The split of a simple workload between its read class and its write class. */
export function ReadWriteSlider({
  writeShare,
  disabled,
  onWriteShareChange,
}: ReadWriteSliderProps) {
  const writePercent = Math.round(writeShare * 100);

  return (
    <div className="flex flex-col gap-3">
      <span className="flex justify-between">
        <Share kind="read" percent={100 - writePercent} />
        <Share kind="write" percent={writePercent} />
      </span>
      <span className="flex">
        <SplitRange
          aria-label="Reads / writes"
          writeShare={writeShare}
          disabled={disabled}
          onWriteShareChange={onWriteShareChange}
        />
      </span>
    </div>
  );
}

/** The slider alone, for a line that gives it its label and its two figures. */
export function ReadWriteRange({
  id,
  writeShare,
  disabled,
  onWriteShareChange,
}: ReadWriteRangeProps) {
  const descriptionId = useLineDescription();
  const inputId = id === undefined ? {} : { id };

  // A row of its own: in a column, the slider would grow in height and not in width.
  return (
    <span className="flex">
      <SplitRange
        {...inputId}
        aria-describedby={descriptionId}
        writeShare={writeShare}
        disabled={disabled}
        onWriteShareChange={onWriteShareChange}
      />
    </span>
  );
}

/** The reads are the value, so the thumb goes to the right for more reads. */
function SplitRange({ writeShare, disabled, onWriteShareChange, ...inputProps }: SplitRangeProps) {
  const writePercent = Math.round(writeShare * 100);
  const readPercent = 100 - writePercent;
  const trackStyle = toTrackStyle(readPercent);
  const valueText = `${String(readPercent)}% reads, ${String(writePercent)}% writes`;

  return (
    <input
      {...inputProps}
      className={RANGE_CLASS}
      style={trackStyle}
      type="range"
      min={0}
      max={100}
      step={1}
      value={readPercent}
      aria-valuetext={valueText}
      disabled={disabled}
      onChange={(event) => {
        onWriteShareChange((100 - event.target.valueAsNumber) / 100);
      }}
    />
  );
}

/** A figure and its word: "65% reads". */
export function Share({ kind, percent }: ShareProps) {
  return (
    <span className="whitespace-nowrap text-muted-foreground">
      <span className="font-mono text-foreground">{percent}%</span> {kind}s
    </span>
  );
}
