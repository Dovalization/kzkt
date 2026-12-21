"use client";

import { RequestClassKindTag } from "./request-class-kind-tag";

interface ReadWriteSliderProps {
  writeShare: number;
  disabled: boolean;
  onWriteShareChange: (share: number) => void;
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
      <span className="flex items-center gap-2">
        <RequestClassKindTag kind="read" className="text-muted-foreground" />
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={writePercent}
          disabled={disabled}
          onChange={(event) => {
            onWriteShareChange(event.target.valueAsNumber / 100);
          }}
          className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary disabled:cursor-not-allowed disabled:opacity-50"
        />
        <RequestClassKindTag kind="write" className="text-muted-foreground" />
      </span>
    </label>
  );
}
