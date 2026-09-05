"use client";

import { useEffect } from "react";

import { Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { setKeepsRoutesOnMove, useKeepsRoutesOnMove } from "./board-preferences";
import { FieldSelect } from "./inspector/field-select";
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
 * three attempts at this copy unclear. A select says both out loud, and it is
 * the shape that grows if a third mode ever turns up.
 */
const MANUAL = "manual";
const AUTOMATIC = "automatic";

const ROUTING_OPTIONS = [
  { value: AUTOMATIC, label: "Automatic" },
  { value: MANUAL, label: "Manual once I edit an edge" },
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

          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted-foreground">Edge routing</span>
            <FieldSelect
              value={keepsRoutes ? MANUAL : AUTOMATIC}
              options={ROUTING_OPTIONS}
              onValueChange={(value) => {
                setKeepsRoutesOnMove(value === MANUAL);
              }}
              ariaLabel="Edge routing"
            />
            <span className="text-sm leading-relaxed text-muted-foreground">
              Automatic re-routes everything as nodes move. Manual leaves any edge you have touched
              alone.
            </span>
          </label>
        </div>
      </PopoverContent>
    </Popover>
  );
}
