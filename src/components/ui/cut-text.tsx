"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useIsCut } from "@/components/ui/use-is-cut";
import { cn } from "@/shared/utils/cn";

import type { ReactNode } from "react";

interface CutTextProps {
  /** The whole text, which the note gives where the element cuts it. */
  text: string;
  /**
   * Whether the keyboard reaches it while it is cut. Not inside a button or a label, which has the
   * focus itself.
   */
  isFocusable?: boolean;
  className?: string;
  /** What shows, where it is more than the text. */
  children?: ReactNode;
}

/** A text that may be cut, with the whole of it in the app's note where it is. */
export function CutText({ text, isFocusable = false, className, children }: CutTextProps) {
  const [ref, isCut] = useIsCut<HTMLSpanElement>(text);
  const tabIndex = isFocusable && isCut ? 0 : undefined;

  return (
    <Tooltip disabled={!isCut}>
      <TooltipTrigger
        render={
          <span
            ref={ref}
            tabIndex={tabIndex}
            className={cn(isFocusable && "rounded-sm focus-ring", className)}
          />
        }
      >
        {children ?? text}
      </TooltipTrigger>
      <TooltipContent variant="note" className="wrap-anywhere">
        {text}
      </TooltipContent>
    </Tooltip>
  );
}
