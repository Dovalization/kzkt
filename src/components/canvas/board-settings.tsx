"use client";

import { Settings2 } from "lucide-react";

import { SNAP_STEPS } from "@/board/grid";
import { Button } from "@/components/ui/button";
import { PanelCardBody, PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { animatesOnOpen } from "@/render/software-renderer";

import { setAnimateOnOpen, useAnimateOnOpenChoice } from "./board-preferences";
import { useInteraction } from "./interaction-provider";

import type { SnapStep } from "@/board/grid";

/**
 * How the board behaves, as opposed to what the design says.
 *
 * Every setting here is a preference of this browser tab and never Design data, so
 * nothing in this popover can change what a design compares as.
 */
const LABEL = "Board settings";

const STEP_NAMES: Record<SnapStep, string> = {
  12: "Fine",
  24: "Normal",
  48: "Wide",
  96: "Very wide",
};

const STEPS = SNAP_STEPS.map((step) => ({ value: String(step), name: STEP_NAMES[step] }));

export function BoardSettings() {
  const snapStep = useInteraction((state) => state.snapStep);
  const setSnapStep = useInteraction((state) => state.setSnapStep);
  const isSoftwareRenderer = useInteraction((state) => state.isSoftwareRenderer);
  const animateOnOpenChoice = useAnimateOnOpenChoice();
  const animatesOnOpenNow = animatesOnOpen(animateOnOpenChoice, isSoftwareRenderer);
  const isPausedByDetection = isSoftwareRenderer && animateOnOpenChoice === undefined;

  const chosenStep = String(snapStep);
  const chooseStep = (value: unknown) => {
    setSnapStep(Number(value) as SnapStep);
  };

  return (
    <Popover>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={
              <PopoverTrigger
                render={
                  <Button
                    aria-label={LABEL}
                    variant="outline"
                    size="icon-sm"
                    className="shrink-0"
                  />
                }
              />
            }
          >
            <Settings2 aria-hidden />
          </TooltipTrigger>
          <TooltipContent>{LABEL}</TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <PopoverContent align="start" className="w-80 gap-0 overflow-hidden p-0 ring-border">
        <PanelCardHeader>
          <PopoverTitle render={<PanelCardTitle />}>{LABEL}</PopoverTitle>
        </PanelCardHeader>
        <PanelCardBody>
          <span className="text-muted-foreground" id="snap-step-label">
            Snap to grid
          </span>
          {/* A ladder rather than a free number: each step divides the next, so two
            people on one design with different steps land on coordinates the other
            also accepts. 50 and 48 would fight forever. */}
          <SegmentedControl
            aria-labelledby="snap-step-label"
            value={chosenStep}
            onValueChange={chooseStep}
          >
            {STEPS.map(({ value, name }) => (
              <SegmentedControlItem key={value} value={value}>
                {name}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
          <label className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Animate the flow when the board opens</span>
            <Switch checked={animatesOnOpenNow} onCheckedChange={setAnimateOnOpen} />
          </label>
          {isPausedByDetection && (
            <p className="text-muted-foreground">
              Paused to keep this browser responsive: it draws the board without a GPU.
            </p>
          )}
        </PanelCardBody>
      </PopoverContent>
    </Popover>
  );
}
