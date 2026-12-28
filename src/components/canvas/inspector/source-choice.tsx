"use client";

import { useRef } from "react";

import { Noted } from "@/components/ui/noted";
import { CURRENT_CHOICE_TEXT } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { isChosenSource, listSources, SOURCE } from "./figure-source";

import type { ChosenSource, FigureSource } from "./figure-source";
import type { KeyboardEvent, Ref } from "react";

export interface LineSource {
  source: FigureSource;
  /** What a user can choose here, in order. */
  offered: readonly ChosenSource[];
  /** The figure that `Default` returns to. Only a setting has one. */
  defaultText?: string | undefined;
  onChoose: (source: ChosenSource) => void;
  /** What else a source marks, where the design keeps one source for more than this figure. */
  scopeNote?: string | undefined;
}

interface SourceChoiceProps extends LineSource {
  /** The button that takes focus when the keyboard enters the choice: the source in force. */
  entryRef: Ref<HTMLButtonElement>;
}

const NEXT_KEY_STEP: Partial<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/**
 * Where a figure comes from, as one Tab stop. The arrow keys move between the sources, and Enter or
 * Space chooses one, because a choice changes the design: `Default` returns the figure to the
 * registry's.
 */
export function SourceChoice({
  source,
  offered,
  defaultText,
  onChoose,
  scopeNote,
  entryRef,
}: SourceChoiceProps) {
  const groupRef = useRef<HTMLDivElement>(null);
  const sources = listSources(source, offered);
  // Under Default the field already shows the default.
  const isDefaultNamed = defaultText !== undefined && source !== "default";

  const moveFocus = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = NEXT_KEY_STEP[event.key];
    if (step === undefined) return;

    event.preventDefault();
    const buttons = [...(groupRef.current?.querySelectorAll("button") ?? [])];
    const at = buttons.findIndex((button) => button === document.activeElement);
    const next = buttons[(at + step + buttons.length) % buttons.length];
    next?.focus();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <p className="whitespace-nowrap text-muted-foreground">Where it comes from</p>
        <div
          ref={groupRef}
          role="group"
          aria-label="Where it comes from"
          className="ml-auto flex gap-1"
          onKeyDown={moveFocus}
        >
          {sources.map((each) => {
            const isCurrent = each === source;
            const isChoosable = isChosenSource(each) && offered.includes(each);
            const isDimmed = !isChoosable && !isCurrent;
            const handleClick = (): void => {
              const isChange = !isCurrent && isChoosable;
              if (isChange && isChosenSource(each)) onChoose(each);
            };

            return (
              <Noted
                key={each}
                note={SOURCE[each].explains}
                // The panel of the figure takes Escape, and puts the focus back in the field.
                shouldPassEscape
                render={
                  <button
                    ref={isCurrent ? entryRef : undefined}
                    type="button"
                    tabIndex={isCurrent ? 0 : -1}
                    aria-pressed={isCurrent}
                    aria-disabled={!isChoosable}
                    onClick={handleClick}
                    className={cn(
                      "focus-ring rounded-md border border-border px-2.5 py-1 text-sm transition-colors",
                      isCurrent
                        ? cn("bg-accent", CURRENT_CHOICE_TEXT)
                        : "text-muted-foreground hover:bg-accent/50",
                      isDimmed && "cursor-default opacity-50 hover:bg-transparent",
                    )}
                  />
                }
              >
                {SOURCE[each].label}
              </Noted>
            );
          })}
        </div>
      </div>
      {isDefaultNamed && (
        <p className="flex justify-between gap-3">
          <span className="text-muted-foreground">Default</span>
          <span>{defaultText}</span>
        </p>
      )}
      {scopeNote && <p className="text-xs text-muted-foreground">{scopeNote}</p>}
    </div>
  );
}
