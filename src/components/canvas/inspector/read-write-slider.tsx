"use client";

import { RequestClassKindTag } from "./request-class-kind-tag";
import { useLineDescription } from "./setting-line";

interface ReadWriteSliderProps {
  writeShare: number;
  disabled: boolean;
  onWriteShareChange: (share: number) => void;
}

interface ReadWriteRangeProps extends ReadWriteSliderProps {
  id?: string;
}

/** The split of a simple workload between its read class and its write class. */
export function ReadWriteSlider({
  writeShare,
  disabled,
  onWriteShareChange,
}: ReadWriteSliderProps) {
  const writePercent = Math.round(writeShare * 100);

  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
        Reads / writes
        <span className="font-mono text-foreground">
          {100 - writePercent}% · {writePercent}%
        </span>
      </span>
      <ReadWriteRange
        writeShare={writeShare}
        disabled={disabled}
        onWriteShareChange={onWriteShareChange}
      />
    </label>
  );
}

/** The slider alone, between its read and write tags, for a line that gives it its label. */
export function ReadWriteRange({
  id,
  writeShare,
  disabled,
  onWriteShareChange,
}: ReadWriteRangeProps) {
  const writePercent = Math.round(writeShare * 100);
  const descriptionId = useLineDescription();

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2">
      <RequestClassKindTag kind="read" className="text-muted-foreground" />
      <input
        id={id}
        aria-describedby={descriptionId}
        type="range"
        min={0}
        max={100}
        step={1}
        value={writePercent}
        disabled={disabled}
        onChange={(event) => {
          onWriteShareChange(event.target.valueAsNumber / 100);
        }}
        className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary disabled:cursor-not-allowed disabled:opacity-50"
      />
      <RequestClassKindTag kind="write" className="text-muted-foreground" />
    </span>
  );
}
