"use client";

import { useId } from "react";

import { OptionText } from "@/components/ui/option-text";
import { Select, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";

import { LineSelectTrigger } from "./setting-line";

export interface FieldOption {
  value: string;
  label: string;
  /** What the option does, where its name does not say it. */
  help?: string | undefined;
  caveat?: string | undefined;
}

interface FieldSelectProps {
  value: string;
  options: readonly FieldOption[];
  onValueChange: (value: string) => void;
  /** For a select whose label is a sibling `<span>` rather than a `<label>`. */
  ariaLabel?: string;
  disabled?: boolean;
}

/**
 * One shape for every select in the inspector.
 *
 * Five of them — edge mode, enum params, and the workload panel's source, rate
 * and kind — so the Root/Trigger/Content/Item boilerplate is written once. That
 * is the rule of three twice over, and the alternative is five places to
 * remember `items` in when a sixth is added.
 *
 * `items` is what `SelectValue` reads to render a LABEL for the closed trigger.
 * Without it Base UI shows the raw value, which for the source select would be
 * a node id — the exact thing `nodeLabel` exists to keep off the screen.
 */
export function FieldSelect({
  value,
  options,
  onValueChange,
  ariaLabel,
  disabled = false,
}: FieldSelectProps) {
  const listId = useId();
  const hasLines = options.some((option) => option.help !== undefined);

  return (
    <Select
      items={Object.fromEntries(options.map((option) => [option.value, option.label]))}
      value={value}
      disabled={disabled}
      onValueChange={(next: unknown) => {
        onValueChange(String(next));
      }}
    >
      <LineSelectTrigger className="w-full" aria-label={ariaLabel}>
        <SelectValue />
      </LineSelectTrigger>
      {/* A line under a name needs more room than the field gives. */}
      <SelectContent {...(hasLines && { className: "min-w-72" })}>
        {options.map((option) => {
          const descriptionId = option.help === undefined ? undefined : `${listId}-${option.value}`;
          return (
            <SelectItem
              key={option.value}
              value={option.value}
              label={option.label}
              {...(descriptionId !== undefined && {
                className: "py-1.5",
                "aria-label": option.label,
                "aria-describedby": descriptionId,
              })}
            >
              <OptionText {...option} descriptionId={descriptionId} />
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}
