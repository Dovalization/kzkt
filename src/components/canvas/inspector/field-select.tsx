"use client";

import { ChooseMenu } from "@/components/ui/choose-menu";
import { SelectValue } from "@/components/ui/select";

import { LineSelectTrigger } from "./setting-line";

import type { ChooseEntry } from "@/components/ui/choose-menu";

export interface FieldOption {
  value: string;
  label: string;
  /** What the option does, where its name does not say it. */
  help?: string | undefined;
}

interface FieldSelectProps {
  value: string;
  options: readonly FieldOption[];
  onValueChange: (value: string) => void;
  /** What the model does not count for some of the options, at the bottom of the menu. */
  note?: string;
  /** For a select whose label is a sibling `<span>` rather than a `<label>`. */
  ariaLabel?: string;
  disabled?: boolean;
}

/** One shape for every select in the inspector: a line-width trigger over a `ChooseMenu`. */
export function FieldSelect({
  value,
  options,
  onValueChange,
  note,
  ariaLabel,
  disabled = false,
}: FieldSelectProps) {
  const entries = options.map((option): ChooseEntry<string> => ({
    value: option.value,
    name: option.label,
    ...(option.help !== undefined && { line: option.help }),
  }));

  return (
    <ChooseMenu
      value={value}
      entries={entries}
      onValueChange={onValueChange}
      disabled={disabled}
      {...(note !== undefined && { note })}
    >
      <LineSelectTrigger className="w-full" aria-label={ariaLabel}>
        <SelectValue />
      </LineSelectTrigger>
    </ChooseMenu>
  );
}
