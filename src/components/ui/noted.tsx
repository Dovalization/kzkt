"use client";

import { type ReactElement, type ReactNode, useId } from "react";

import { cn } from "@/shared/utils/cn";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

interface NotedProps {
  /** What the note says. Without it the children stand alone. */
  note: string | undefined;
  /** The element that the note explains. Without it, a span that a keyboard can reach. */
  render?: ReactElement | undefined;
  className?: string | undefined;
  children: ReactNode;
}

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

  if (!isNoted) return <span className={className}>{children}</span>;

  return (
    <TooltipProvider>
      <Tooltip>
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
