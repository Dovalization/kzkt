"use client";

import { cloneElement, type ReactElement, type ReactNode, useContext, useId } from "react";

import { cn } from "@/shared/utils/cn";

import { PlainNamesContext } from "./plain-names";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

import type { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";

interface NotedProps {
  /** What the note says. Without it the children stand alone. */
  note: string | undefined;
  /** What a screen reader says in its place, where the note holds a sign that it reads wrong. */
  spokenNote?: string | undefined;
  /** The element that the note explains. Without it, a span that a keyboard can reach. */
  render?: ReactElement | undefined;
  /**
   * For an element whose own panel answers Escape. Otherwise Escape closes the note only, and
   * never the popover or the dialog around it.
   */
  shouldPassEscape?: boolean | undefined;
  className?: string | undefined;
  children: ReactNode;
}

const allowEscape = (_isOpen: boolean, details: TooltipPrimitive.Root.ChangeEventDetails) => {
  if (details.reason === "escape-key") details.allowPropagation();
};

/**
 * Words that explain what is on screen, as a note on hover and on focus. A screen reader reads the
 * note as the description of the element, whether it is open or not.
 */
export function Noted({
  note,
  spokenNote = note,
  render,
  shouldPassEscape,
  className,
  children,
}: NotedProps) {
  const noteId = useId();
  const isPlain = useContext(PlainNamesContext);
  const isNoted = note !== undefined;
  const trigger = render ?? (
    <span tabIndex={0} className={cn("rounded-sm focus-ring", className)} />
  );

  if (isPlain) return <span className={className}>{children}</span>;
  if (!isNoted) {
    // The element stays what it is, a button stays a button, with no note to open.
    if (render) return cloneElement(render, undefined, children);
    return <span className={className}>{children}</span>;
  }

  return (
    <TooltipProvider>
      <Tooltip {...(shouldPassEscape === true && { onOpenChange: allowEscape })}>
        <TooltipTrigger render={trigger} aria-describedby={noteId}>
          {children}
        </TooltipTrigger>
        <TooltipContent variant="note">{note}</TooltipContent>
      </Tooltip>
      <span id={noteId} hidden>
        {spokenNote}
      </span>
    </TooltipProvider>
  );
}
