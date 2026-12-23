"use client";

import { SpokenFigure } from "@/components/ui/spoken-figure";
import { TEXT_TONE, type Tone } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { useHeadroomReading } from "./use-headroom-reading";

import type { HeadroomRange } from "kzkt/simulation/traffic-sweep";

/** Over the line stands its heading, so only a screen reader gets the words again. */
const HEADROOM_WORD = <span className="sr-only">If traffic grows: </span>;

interface HeadroomLineProps {
  range: HeadroomRange;
  /** A ladder for the design on screen is not finished yet. */
  isRunning: boolean;
  /** Why it gives way there, under a settled figure. Absent where nothing gives way. */
  settledReason: string | undefined;
  /**
   * The tone of the settled figure. Only a failure that is already here gives one, the tone of the
   * status now. A failure at a higher traffic leaves the figure neutral.
   */
  tone?: Tone | undefined;
  className?: string | undefined;
}

/**
 * Headroom as one figure and the reason for it, or while a run narrows it, as the range that the
 * finished solves prove. No old figure shows once the update shows: the words are text that shimmers.
 *
 * A screen reader hears "Updating headroom" once at the start of a run and the settled text once at
 * the end. The lines that change in between are hidden from it.
 */
export function HeadroomLine({
  range,
  isRunning,
  settledReason,
  tone,
  className,
}: HeadroomLineProps) {
  const { isUpdateShown, updating, settled } = useHeadroomReading({
    range,
    isRunning,
    settledReason,
  });

  return (
    <div aria-live="polite" className={cn("flex min-h-10 flex-col", className)}>
      {isUpdateShown && <span className="sr-only">Updating headroom</span>}
      {isUpdateShown && (
        <>
          <p aria-hidden="true" className="working-line text-sm leading-5">
            {HEADROOM_WORD}
            <span className="font-mono">{updating.figure}</span>
          </p>
          <p aria-hidden="true" className="working-line text-xs leading-4">
            {updating.reason}
          </p>
        </>
      )}
      {!isUpdateShown && settled && (
        <>
          <p className="text-sm leading-5 text-muted-foreground">
            {HEADROOM_WORD}
            <SpokenFigure
              figure={settled.figure}
              spokenFigure={settled.spokenFigure}
              className={tone && TEXT_TONE[tone]}
            />
          </p>
          {settled.reason && (
            <p className="text-xs leading-4 text-muted-foreground-subtle">{settled.reason}</p>
          )}
        </>
      )}
    </div>
  );
}
