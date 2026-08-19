"use client";

import { PanelRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * Open and close the inspector, from a tab on the panel's own top-left corner.
 *
 * Rendered inside `Sidebar` so it travels with the panel and inherits its
 * transition for free. The offset is what makes that work in both directions:
 * it sits *outside* the panel's left edge, so when the panel slides off-canvas
 * the tab stops at the board's right edge instead of leaving with it.
 *
 * Two offsets rather than one, because a single number cannot be right twice.
 * The container's edge is 8px outside the panel, so measuring from it, `-7`
 * leaves an 8px gap beside the open panel and `-9` leaves an 8px inset from
 * the board's edge once the panel is gone — the same 8px the floating variant
 * puts around the panel itself, read against a different edge each time. The
 * `left` transition matches the container's so the 8px difference glides
 * rather than snapping at the start of the slide.
 *
 * `SidebarTrigger` is the same two lines against the same hook, but it draws
 * `PanelLeftIcon` and is styled for a header slot. An inspector on the right
 * needs the mirror image.
 */
export function InspectorToggle() {
  const { open, toggleSidebar } = useSidebar();

  const label = open ? "Hide the inspector" : "Show the inspector";

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={label}
              className="absolute top-2 -left-7 z-10 bg-card/80 backdrop-blur-sm transition-[left] duration-200 ease-linear group-data-[collapsible=offcanvas]:-left-9"
              onClick={toggleSidebar}
            />
          }
        >
          <PanelRight aria-hidden />
        </TooltipTrigger>
        <TooltipContent side="left">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
