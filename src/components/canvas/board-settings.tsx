"use client";

import { Settings2 } from "lucide-react";

import { SNAP_STEPS } from "@/board/grid";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { useInteraction } from "./interaction-provider";

import type { SnapStep } from "@/board/grid";

/**
 * How the board behaves, as opposed to what the design says.
 *
 * Every setting here is a preference of this browser tab and never Design data, so
 * nothing in this popover can change what a design compares as.
 */
const LABEL = "Board settings";

const STEPS = SNAP_STEPS.map((step) => ({ value: String(step), name: `${step} units` }));

export function BoardSettings() {
  const snapStep = useInteraction((state) => state.snapStep);
  const setSnapStep = useInteraction((state) => state.setSnapStep);
  const isSoftwareRenderer = useInteraction((state) => state.isSoftwareRenderer);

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

      <PopoverContent align="start" className="w-auto">
        <PopoverHeader>
          <PopoverTitle>{LABEL}</PopoverTitle>
        </PopoverHeader>
        <span className="text-muted-foreground" id="snap-step-label">
          Snap to grid, in units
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
            <SegmentedControlItem key={value} value={value} aria-label={name}>
              {value}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {isSoftwareRenderer && (
          <p className="text-muted-foreground">
            The flow animation starts off here. This browser draws the board on the CPU.
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}
