"use client";

import { useRef, useState } from "react";

import { PROVENANCE_ICON } from "@/components/ui/icons";
import { PanelCardBody, PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";

import { isFromOutside, SOURCE } from "./figure-source";
import { SourceChoice } from "./source-choice";

import type { ProvenanceSource } from "kzkt/primitives";

interface BaseRatePanelProps {
  /** What the rate rests on, where the design says it did not come from the user. */
  source: ProvenanceSource | undefined;
  onConfirm: () => void;
}

/** The name of the base rate, dotted, and the panel that says what the figure is. */
export function BaseRatePanel({ source, onConfirm }: BaseRatePanelProps) {
  const [isOpen, setOpen] = useState(false);
  const chosenRef = useRef<HTMLButtonElement>(null);
  const MarkIcon = source && isFromOutside(source) ? PROVENANCE_ICON[source] : undefined;
  const triggerName = source
    ? `Options for Base rate: ${SOURCE[source].label.toLowerCase()}`
    : "More about Base rate";

  const handleConfirm = (): void => {
    setOpen(false);
    onConfirm();
  };

  return (
    <span className="inline-flex items-center gap-1">
      {MarkIcon && <MarkIcon className="size-3.5 text-muted-foreground-subtle" aria-hidden />}
      <Popover open={isOpen} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={triggerName}
              className="focus-ring cursor-pointer rounded-sm underline decoration-muted-foreground decoration-dotted underline-offset-4 hover:text-foreground"
            />
          }
        >
          Base rate
        </PopoverTrigger>
        <PopoverContent side="top" align="start" className="gap-0 overflow-hidden p-0 ring-border">
          <PanelCardHeader>
            <PopoverTitle render={<PanelCardTitle />}>Base rate</PopoverTitle>
          </PanelCardHeader>
          <PanelCardBody>
            <p>The traffic at 1×. The slider multiplies it.</p>
            {source && (
              <>
                <SourceChoice
                  source={source}
                  offered={["stated"]}
                  onChoose={handleConfirm}
                  entryRef={chosenRef}
                />
                <p className="text-xs text-muted-foreground">{SOURCE[source].explains}</p>
              </>
            )}
          </PanelCardBody>
        </PopoverContent>
      </Popover>
    </span>
  );
}
