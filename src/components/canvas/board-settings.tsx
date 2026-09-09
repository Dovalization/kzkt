"use client";

import { useEffect } from "react";

import { Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { setKeepsRoutesOnMove, useKeepsRoutesOnMove } from "./board-preferences";
import { useInteraction, useInteractionStore } from "./interaction-provider";

/**
 * How the board behaves, as opposed to what the design says.
 *
 * One setting so far, and the shape matters more than the count: everything
 * here is a preference this browser remembers, never Design data — the
 * carve-out invariant 12 names by pointing at "which panel is open, the grid
 * step, theme". Nothing in this popover can change what a design compares as.
 */
const LABEL = "Board settings";

/**
 * Two named modes rather than a checkbox.
 *
 * The thing genuinely has two states and a checkbox only names one of them, so
 * a reader has to infer what unticking it does — which is what made the first
 * three attempts at this copy unclear. Both are named here, and a segmented
 * control shows the one you did not choose without being opened, which a select
 * cannot.
 */
const MANUAL = "manual";
const AUTOMATIC = "automatic";

const ROUTING_OPTIONS = [
  { value: AUTOMATIC, label: "Automatic" },
  { value: MANUAL, label: "Manual" },
];

export function BoardSettings() {
  const interaction = useInteractionStore();
  const keepsRoutes = useKeepsRoutesOnMove();
  const inStore = useInteraction((state) => state.keepsRoutesOnMove);

  /*
   * The stored preference, pushed into the interaction store.
   *
   * The pointer path reads the store — `nodeDragCommands` is called from
   * `viewport-controls`, which is fenced and cannot reach a React hook — and
   * `localStorage` is what makes the answer survive a reload. This is the one
   * place the two meet, which is why it is an effect rather than a read at the
   * call site.
   */
  useEffect(() => {
    if (inStore !== keepsRoutes) interaction.getState().setKeepsRoutesOnMove(keepsRoutes);
  }, [interaction, inStore, keepsRoutes]);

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

      <PopoverContent align="start" className="w-80">
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium">{LABEL}</p>

          <div className="flex flex-col gap-2">
            <span className="text-sm text-muted-foreground" id="edge-routing-label">
              Edge routing
            </span>
            {/*
              A segmented control rather than a select, because there are two
              modes and both fit on one line — so the alternative is READABLE
              rather than something you open the control to discover.
            */}
            <SegmentedControl
              aria-labelledby="edge-routing-label"
              value={keepsRoutes ? MANUAL : AUTOMATIC}
              onValueChange={(value: unknown) => {
                setKeepsRoutesOnMove(value === MANUAL);
              }}
            >
              {ROUTING_OPTIONS.map((option) => (
                <SegmentedControlItem key={option.value} value={option.value}>
                  {option.label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            {/*
              Rewritten 2026-09-08 with the E2 inversion, which made both halves
              false. Automatic never re-routed "everything" again — it releases
              the moved card's own ends and leaves every other card alone. And
              "any edge you have touched" became every edge, because an edge is
              fixed by default now, so Manual holds the whole board rather than the
              part somebody worked on.
            */}
            <span className="text-sm leading-relaxed text-muted-foreground">
              Automatic lets a card you move re-attach its own edges. Manual holds every edge where
              it is, so nothing moves but the card.
            </span>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
