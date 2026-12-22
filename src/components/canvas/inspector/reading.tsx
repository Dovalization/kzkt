import { TextWithArrows } from "@/components/ui/arrow-to";
import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

interface ReadingProps {
  label: string;
  /** Pre-formatted, including its unit. This decides layout, never precision. */
  value: string;
  /** Draws the value as a consequence rather than a fact. */
  isWorse?: boolean;
  /**
   * Why the model has no figure here. The value is then a muted "—", and these words are its
   * name for a screen reader and its hover text (UI.md §8.12).
   */
  noValueReason?: string | undefined;
  /** A mark beside the label — how good the registry's figure is, where it is soft. */
  mark?: ReactNode;
  /** A control after the value, as the ⓘ that opens the formula behind it. */
  info?: ReactNode;
}

interface NoValueProps {
  reason: string;
}

/**
 * One labelled number, the way every panel in the inspector states one.
 *
 * Monospaced and right-aligned so a column of them lines up digit for digit —
 * which is the entire reason this is a shared component rather than a class
 * string copied around: a stack of readings that disagree about alignment
 * reads as unrelated facts instead of one measurement.
 */
export function Reading({
  label,
  value,
  isWorse = false,
  noValueReason,
  mark,
  info,
}: ReadingProps) {
  const shownValue = noValueReason ? (
    <NoValue reason={noValueReason} />
  ) : (
    <TextWithArrows text={value} />
  );
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="flex items-baseline gap-2 text-sm text-muted-foreground">
        {label}
        {mark}
      </span>
      <span className="flex items-baseline gap-1.5">
        <span className={cn("font-mono text-sm", isWorse && TEXT_TONE[STATUS_COLOUR.saturated])}>
          {shownValue}
        </span>
        {info}
      </span>
    </div>
  );
}

/** A muted "—" for a figure the model does not stand behind, with its reason in words. */
export function NoValue({ reason }: NoValueProps) {
  return (
    <span className="text-muted-foreground-subtle" title={reason}>
      <span aria-hidden>—</span>
      <span className="sr-only">{reason}</span>
    </span>
  );
}
