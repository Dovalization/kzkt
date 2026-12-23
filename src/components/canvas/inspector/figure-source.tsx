"use client";

import { useId, useState } from "react";

import { Ellipsis, Pencil, RotateCcw } from "lucide-react";

import { PROVENANCE_ICON } from "@/components/ui/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { splitFirstSentence } from "@/shared/lib/sentences";

import type { ProvenanceSource } from "kzkt/primitives";
import type { LucideIcon } from "lucide-react";

export type FigureSource = "default" | "stated" | ProvenanceSource;

/** A user chooses one of these. Only an import writes `derived` or `assumed`. */
export type ChosenSource = "default" | "stated" | "measured";

interface FigureInfoProps {
  /** The label of the field that this source describes. */
  figure: string;
  source: FigureSource;
  /** What a user can choose here, in the order of the menu. */
  offered: readonly ChosenSource[];
  /** The figure that `Default` returns to. Only a setting has one. */
  defaultText?: string;
  onChoose: (source: ChosenSource) => void;
  /** The whole help text of the figure, shown when it says more than its first sentence. */
  help?: string | undefined;
  /** What else a source marks, where the design keeps one source for more than this figure. */
  scopeNote?: string | undefined;
}

export const toFigureSource = (
  value: unknown,
  provenance: ProvenanceSource | undefined,
): FigureSource => provenance ?? (value === undefined ? "default" : "stated");

export const SOURCE: Record<FigureSource, { label: string; explains: string; Icon: LucideIcon }> = {
  default: { label: "Default", explains: "The figure of the registry.", Icon: RotateCcw },
  stated: { label: "Assumed", explains: "You picked it. It is not measured.", Icon: Pencil },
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
    label: "Filled in",
    explains: "The import filled this in, because its input did not say.",
    Icon: PROVENANCE_ICON.assumed,
  },
};

export const isChosenSource = (source: unknown): source is ChosenSource =>
  source === "default" || source === "stated" || source === "measured";

export const isFromOutside = (source: FigureSource): source is ProvenanceSource =>
  source !== "default" && source !== "stated";

/** The source in force leads the list when a user cannot choose it. */
export const listSources = (
  source: FigureSource,
  offered: readonly ChosenSource[],
): readonly FigureSource[] =>
  isChosenSource(source) && offered.includes(source) ? offered : [source, ...offered];

const toSourceTitle = (source: FigureSource, defaultText: string | undefined): string =>
  source === "default" && defaultText !== undefined
    ? `Default · ${defaultText}`
    : SOURCE[source].label;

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
  scopeNote,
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
          {scopeNote && <p className="text-xs text-muted-foreground">{scopeNote}</p>}
        </PopoverContent>
      </Popover>
    </span>
  );
}
