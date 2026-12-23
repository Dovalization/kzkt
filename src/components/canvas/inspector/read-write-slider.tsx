"use client";

import { RequestClassKindTag } from "@/components/ui/request-class-kind-tag";
import { cn } from "@/shared/utils/cn";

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
  className: string;
  style?: CSSProperties | undefined;
}

interface ShareProps {
  kind: RequestClassKind;
  percent: number;
}

const RANGE_CLASS =
  "min-w-0 flex-1 cursor-pointer appearance-none rounded-full disabled:cursor-not-allowed disabled:opacity-50";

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
  const trackStyle = toTrackStyle(100 - writePercent);

  return (
    <div className="flex items-center gap-3">
      <Share kind="read" percent={100 - writePercent} />
      <SplitRange
        aria-label="Reads / writes"
        writeShare={writeShare}
        disabled={disabled}
        onWriteShareChange={onWriteShareChange}
        className={cn(RANGE_CLASS, "h-1.5 accent-foreground")}
        style={trackStyle}
      />
      <Share kind="write" percent={writePercent} />
    </div>
  );
}

/** The slider alone, between its read and write tags, for a line that gives it its label. */
export function ReadWriteRange({
  id,
  writeShare,
  disabled,
  onWriteShareChange,
}: ReadWriteRangeProps) {
  const descriptionId = useLineDescription();
  const inputId = id === undefined ? {} : { id };

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <RequestClassKindTag kind="read" className="text-muted-foreground" />
      <SplitRange
        {...inputId}
        aria-describedby={descriptionId}
        writeShare={writeShare}
        disabled={disabled}
        onWriteShareChange={onWriteShareChange}
        className={cn(RANGE_CLASS, "h-1 bg-border accent-primary")}
      />
      <RequestClassKindTag kind="write" className="text-muted-foreground" />
    </span>
  );
}

/** The reads are the value, so the thumb goes to the right for more reads. */
function SplitRange({ writeShare, disabled, onWriteShareChange, ...inputProps }: SplitRangeProps) {
  const writePercent = Math.round(writeShare * 100);
  const readPercent = 100 - writePercent;
  const valueText = `${String(readPercent)}% reads, ${String(writePercent)}% writes`;

  return (
    <input
      {...inputProps}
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

function Share({ kind, percent }: ShareProps) {
  return (
    <span className="flex items-center gap-1 font-mono text-foreground">
      <RequestClassKindTag kind={kind} className="text-muted-foreground" />
      {percent}%
    </span>
  );
}
