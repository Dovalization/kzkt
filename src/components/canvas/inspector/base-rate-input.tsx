"use client";

import { Input } from "@/components/ui/input";

import { useTextBuffer } from "../use-text-buffer";

import type { WorkloadInput } from "kzkt/simulation/workload";

interface BaseRateInputProps {
  id: string;
  workload: WorkloadInput;
  disabled?: boolean;
  /** A number the user typed. An empty or unparsable field writes nothing. */
  onRateChange: (rps: number) => void;
}

/** The workload's base rate, in rps, before the traffic multiplier scales it. */
export function BaseRateInput({
  id,
  workload,
  disabled = false,
  onRateChange,
}: BaseRateInputProps) {
  const resolved = typeof workload.rps === "number" ? workload.rps : 0;
  const { text, setText, resetText } = useTextBuffer(String(resolved));

  const handleChange = (raw: string): void => {
    setText(raw);
    const parsed = Number(raw);
    if (raw !== "" && !Number.isNaN(parsed)) onRateChange(parsed);
  };

  return (
    <Input
      id={id}
      type="number"
      className="font-mono"
      unit="rps"
      min={0}
      step={100}
      value={text}
      disabled={disabled}
      onChange={(event) => {
        handleChange(event.target.value);
      }}
      onBlur={resetText}
    />
  );
}
