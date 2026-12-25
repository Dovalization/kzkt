"use client";

import { useId } from "react";

import { PanelRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { NO_SUBJECT_HINT, useHasInspectorSubject } from "./inspector-subject";

/** Marks the control, for a caller that sends the focus to it. */
export const INSPECTOR_TOGGLE_ATTRIBUTE = "data-inspector-toggle";

/**
 * Open and close the inspector, from a tab on the panel's own top-left corner.
 *
 * Rendered inside `Sidebar` so it travels with the panel and inherits its transition. It sits *outside*
 * the panel's left edge, so when the panel slides off-canvas the tab stops at the board's right edge.
 *
 * Two offsets rather than one. The container's edge is 8px outside the panel, so measuring from it, `-7`
 * leaves an 8px gap beside the open panel and `-9` leaves an 8px inset from the board's edge once the
 * panel is gone. The `left` transition matches the container's so the 8px difference glides.
 */
export function InspectorToggle() {
  const { open, toggleSidebar } = useSidebar();
  const hasSubject = useHasInspectorSubject();
  const hintId = useId();

  const label = open ? "Hide the inspector" : "Show the inspector";
  const buttonProps = {
    variant: "outline",
    size: "icon-sm",
    "aria-label": label,
    "aria-disabled": !hasSubject,
    [INSPECTOR_TOGGLE_ATTRIBUTE]: "",
    className:
      "absolute top-2 -left-7 z-10 bg-card/80 backdrop-blur-sm transition-[left] duration-200 ease-linear group-data-[collapsible=offcanvas]:-left-9 aria-disabled:cursor-not-allowed aria-disabled:opacity-50",
  } as const;
  const button = <Button {...buttonProps} onClick={toggleSidebar} />;

  if (!hasSubject)
    return (
      <>
        <Button {...buttonProps} aria-describedby={hintId}>
          <PanelRight aria-hidden />
        </Button>
        <span id={hintId} hidden>
          {NO_SUBJECT_HINT}
        </span>
      </>
    );

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger render={button}>
          <PanelRight aria-hidden />
        </TooltipTrigger>
        <TooltipContent side="left">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
