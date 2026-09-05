"use client";

import { useEffect } from "react";

import { Settings2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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

          <label className="flex items-start gap-3">
            <Checkbox
              checked={keepsRoutes}
              onCheckedChange={(checked) => {
                setKeepsRoutesOnMove(checked === true);
              }}
            />
            <span className="flex flex-col gap-1">
              <span className="text-sm">Keep edges I have aimed</span>
              <span className="text-sm leading-relaxed text-muted-foreground">
                Move a node and the edges you aimed or bent stay where you put them. Off, they find
                their own way again.
              </span>
            </span>
          </label>
        </div>
      </PopoverContent>
    </Popover>
  );
}
