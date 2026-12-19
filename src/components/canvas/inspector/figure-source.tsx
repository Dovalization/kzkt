"use client";

import { useId, useState } from "react";

import { ChevronDown, Ellipsis, Pencil, RotateCcw } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { splitFirstSentence } from "@/shared/lib/sentences";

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
  stated: { label: "Stated", explains: "You chose this.", Icon: Pencil },
  measured: {
    label: "Measured",
    explains: "From your own system.",
    Icon: PROVENANCE_ICON.measured,
  },
  derived: {
    label: "Derived",
    explains: "The import computed this from its input.",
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

const isFromOutside = (source: FigureSource): source is ProvenanceSource =>
  source !== "default" && source !== "stated";

/** The source in force leads the list when a user cannot choose it. */
const listSources = (
  source: FigureSource,
  offered: readonly ChosenSource[],
): readonly FigureSource[] =>
  isChosenSource(source) && offered.includes(source) ? offered : [source, ...offered];

const toSourceTitle = (source: FigureSource, defaultText: string | undefined): string =>
  source === "default" && defaultText !== undefined
    ? `Default · ${defaultText}`
    : SOURCE[source].label;

interface FigureInfoProps extends FigureSourceMenuProps {
  /** The whole help text of the figure. Its first sentence is already under the field. */
  help?: string | undefined;
}

/**
 * The one ⋯ of a figure: the rest of its help, and the choice of what it rests on. ADR-040
 *
 * ⋯ and not ⓘ, because it holds a choice. An ⓘ holds information only, and opens on hover.
 *
 * It opens on a press and not on hover, as a menu does, because it holds a control. Focus moves
 * into it, so the keyboard reaches the choice. A sibling of the field's `<label>`, never inside it.
 */
export function FigureInfo({
  figure,
  help,
  source,
  offered,
  defaultText,
  onChoose,
}: FigureInfoProps) {
  const [isOpen, setOpen] = useState(false);
  const groupName = useId();
  const word = SOURCE[source].label.toLowerCase();
  const restOfHelp = help === undefined ? "" : splitFirstSentence(help).rest;
  const MarkIcon = isFromOutside(source) ? PROVENANCE_ICON[source] : undefined;

  const choose = (next: FigureSource): void => {
    setOpen(false);
    if (next === source || !isChosenSource(next)) return;
    onChoose(next);
  };

  return (
    <span className="inline-flex items-center gap-1">
      {MarkIcon && <MarkIcon className="size-3.5 text-muted-foreground-subtle" aria-hidden />}
      <Popover open={isOpen} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={`Options for ${figure}: ${word}`}
              className="focus-ring inline-flex size-4 shrink-0 items-center justify-center rounded-full align-text-bottom text-muted-foreground-subtle transition-colors hover:text-foreground data-[popup-open]:text-foreground"
            />
          }
        >
          <Ellipsis aria-hidden className="size-3.5" />
        </PopoverTrigger>

        <PopoverContent side="top" align="start" aria-label={figure} className="w-80">
          {restOfHelp !== "" && help && (
            <p className="leading-snug text-popover-foreground">{help}</p>
          )}
          <fieldset className="flex flex-col gap-0.5">
            <legend className="mb-1 text-xs text-muted-foreground">Source</legend>
            {listSources(source, offered).map((each) => {
              const { Icon, explains } = SOURCE[each];
              const isChoosable = isChosenSource(each) && offered.includes(each);

              return (
                <label
                  key={each}
                  className="flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 hover:bg-accent has-disabled:cursor-default has-disabled:hover:bg-transparent"
                >
                  <input
                    type="radio"
                    name={groupName}
                    value={each}
                    checked={each === source}
                    disabled={!isChoosable}
                    onChange={() => {
                      choose(each);
                    }}
                    className="mt-1 accent-primary"
                  />
                  <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span className="flex flex-col">
                    <span>{toSourceTitle(each, defaultText)}</span>
                    <span className="text-xs text-muted-foreground">{explains}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>
        </PopoverContent>
      </Popover>
    </span>
  );
}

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
            className="inline-flex items-center gap-1 rounded-sm text-xs text-muted-foreground-subtle outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:text-foreground"
          />
        }
      >
        {isFromOutside(source) && <Icon className="size-3.5" aria-hidden />}
        {word}
        <ChevronDown className="size-3" aria-hidden />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" sideOffset={6} className="w-64">
        <DropdownMenuRadioGroup value={source} onValueChange={choose}>
          {listSources(source, offered).map((each) => {
            const { Icon: ItemIcon, explains } = SOURCE[each];
            const title = toSourceTitle(each, defaultText);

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
