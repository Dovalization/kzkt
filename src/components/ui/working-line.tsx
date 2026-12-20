"use client";

import { useEffect, useState } from "react";

import { cn } from "@/shared/utils/cn";

const WORKING_LINE_DELAY_MS = 150;

interface WorkingLineProps {
  words: string;
  className?: string | undefined;
}

/**
 * The words that stand where an answer is being worked out. They show after a short delay, so a
 * fast answer never flickers, and they shimmer as long as the answer is not there. With reduced
 * motion they stay still, in the quiet tone.
 *
 * A screen reader hears the words once, when they appear, from a polite live region. The visible
 * copy is hidden from it, so the shimmer does not make it read them again.
 */
export function WorkingLine({ words, className }: WorkingLineProps) {
  const [isShown, setIsShown] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsShown(true);
    }, WORKING_LINE_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, []);

  return (
    <>
      <p
        data-slot="working-line"
        aria-hidden="true"
        className={cn("working-line min-h-5 text-sm leading-5", !isShown && "invisible", className)}
      >
        {words}
      </p>
      <span role="status" className="sr-only">
        {isShown ? words : ""}
      </span>
    </>
  );
}
