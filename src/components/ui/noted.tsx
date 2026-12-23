"use client";

import { cloneElement, type ReactElement, type ReactNode, useId } from "react";

import { cn } from "@/shared/utils/cn";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

import type { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";

interface NotedProps {
  /** What the note says. Without it the children stand alone. */
  note: string | undefined;
  /** The element that the note explains. Without it, a span that a keyboard can reach. */
  render?: ReactElement | undefined;
  className?: string | undefined;
  children: ReactNode;
}

/** Escape closes the note and still reaches what holds the element, such as an open panel. */
const keepEscape = (_isOpen: boolean, details: TooltipPrimitive.Root.ChangeEventDetails) => {
  if (details.reason === "escape-key") details.allowPropagation();
};

/**
 * Words that explain what is on screen, as a note on hover and on focus. A screen reader reads the
 * note as the description of the element, whether it is open or not.
 */
export function Noted({ note, render, className, children }: NotedProps) {
  const noteId = useId();
  const isNoted = note !== undefined;
  const trigger = render ?? (
    <span tabIndex={0} className={cn("rounded-sm focus-ring", className)} />
  );

  if (!isNoted) {
    // The element stays what it is, a button stays a button, with no note to open.
    if (render) return cloneElement(render, undefined, children);
    return <span className={className}>{children}</span>;
  }

  return (
    <TooltipProvider>
      <Tooltip onOpenChange={keepEscape}>
        <TooltipTrigger render={trigger} aria-describedby={noteId}>
          {children}
        </TooltipTrigger>
        <TooltipContent variant="note">{note}</TooltipContent>
      </Tooltip>
      <span id={noteId} hidden>
        {note}
      </span>
    </TooltipProvider>
  );
}
