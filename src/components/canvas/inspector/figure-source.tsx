"use client";

import { ChevronDown, Pencil, RotateCcw } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PROVENANCE_ICON } from "@/components/ui/icons";

import type { ProvenanceSource } from "kzkt/primitives";
import type { LucideIcon } from "lucide-react";

export type FigureSource = "default" | "stated" | ProvenanceSource;

/** A user chooses one of these. Only an import writes `derived` or `assumed`. */
export type ChosenSource = "default" | "stated" | "measured";

interface FigureSourceMenuProps {
  /** The label of the field that this source describes. */
  figure: string;
  source: FigureSource;
  /** What a user can choose here, in the order of the menu. */
  offered: readonly ChosenSource[];
  /** The figure that `Default` returns to. Only a setting has one. */
  defaultText?: string;
  onChoose: (source: ChosenSource) => void;
}

export const toFigureSource = (
  value: unknown,
  provenance: ProvenanceSource | undefined,
): FigureSource => provenance ?? (value === undefined ? "default" : "stated");

const SOURCE: Record<FigureSource, { label: string; explains: string; Icon: LucideIcon }> = {
  default: { label: "Default", explains: "The figure of the registry.", Icon: RotateCcw },
  stated: { label: "Stated", explains: "A figure that you chose.", Icon: Pencil },
  measured: {
    label: "Measured",
    explains: "From your own system.",
    Icon: PROVENANCE_ICON.measured,
  },
  derived: {
    label: "Derived",
    explains: "Computed from something measured.",
    Icon: PROVENANCE_ICON.derived,
  },
  assumed: {
    label: "Assumed",
    explains: "The import chose this. Its input did not say.",
    Icon: PROVENANCE_ICON.assumed,
  },
};

const isChosenSource = (source: unknown): source is ChosenSource =>
  source === "default" || source === "stated" || source === "measured";

/**
 * What one figure rests on, as the control that changes it. ADR-040
 *
 * A sibling of the field's `<label>`, never inside it: a button in a label
 * also activates the labelled control, so a click here would toggle a checkbox.
 */
export function FigureSourceMenu({
  figure,
  source,
  offered,
  defaultText,
  onChoose,
}: FigureSourceMenuProps) {
  const { label, Icon } = SOURCE[source];
  const word = label.toLowerCase();
  const triggerName = `Source of ${figure}: ${word}`;
  const isFromOutside = source !== "default" && source !== "stated";

  // The source in force leads the menu when a user cannot choose it.
  const listed: readonly FigureSource[] =
    isChosenSource(source) && offered.includes(source) ? offered : [source, ...offered];

  const choose = (next: unknown): void => {
    if (next === source || !isChosenSource(next)) return;
    onChoose(next);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            aria-label={triggerName}
            className="inline-flex items-center gap-1 rounded-sm text-sm text-muted-foreground-subtle outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:text-foreground"
          />
        }
      >
        {isFromOutside && <Icon className="size-3.5" aria-hidden />}
        {word}
        <ChevronDown className="size-3" aria-hidden />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" sideOffset={6} className="w-64">
        <DropdownMenuRadioGroup value={source} onValueChange={choose}>
          {listed.map((each) => {
            const { Icon: ItemIcon, explains } = SOURCE[each];
            const title =
              each === "default" && defaultText !== undefined
                ? `Default · ${defaultText}`
                : SOURCE[each].label;

            return (
              <DropdownMenuRadioItem key={each} value={each} className="items-start">
                <ItemIcon className="mt-0.5" aria-hidden />
                <span className="flex flex-col">
                  <span>{title}</span>
                  <span className="text-xs text-muted-foreground">{explains}</span>
                </span>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
