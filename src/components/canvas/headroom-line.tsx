"use client";

import { useState } from "react";

import { type HeadroomRange, TRAFFIC_LADDER } from "kzkt/simulation/traffic-sweep";

import { useDelayedFlag } from "@/components/ui/use-delayed-flag";
import { TEXT_TONE, type Tone } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { formatHeadroomRange } from "./headroom-range-words";

const HEADROOM_WORD = "Headroom ";

/** An update shows only after this long, so a quick one never flickers. */
const UPDATE_DELAY_MS = 150;

const CEILING_FACTOR = TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 1;

interface HeadroomLineProps {
  range: HeadroomRange;
  /** A ladder for the design on screen is not finished yet. */
  isRunning: boolean;
  /** Why it gives way there, under a settled figure. Absent where nothing gives way. */
  settledReason: string | undefined;
  /** The tone of the settled figure: the status the node has where it gives way. */
  tone: Tone;
  className?: string | undefined;
}

interface SettledWords {
  figure: string;
  reason: string | undefined;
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
  const words = formatHeadroomRange({
    range,
    isSettled: !isRunning,
    ceilingFactor: CEILING_FACTOR,
  });
  const isUpdateShown = useDelayedFlag(isRunning, UPDATE_DELAY_MS);

  const settled: SettledWords = {
    figure: words.line.slice(HEADROOM_WORD.length),
    reason: settledReason,
  };
  const [lastSettled, setLastSettled] = useState<SettledWords | undefined>(undefined);
  const isSettledChanged =
    !isRunning && (lastSettled?.figure !== settled.figure || lastSettled.reason !== settled.reason);
  if (isSettledChanged) setLastSettled(settled);
  const shownSettled = isRunning ? lastSettled : settled;

  return (
    <div aria-live="polite" className={cn("flex min-h-10 flex-col", className)}>
      {isRunning && isUpdateShown && <span className="sr-only">Updating headroom</span>}
      {isRunning && isUpdateShown && (
        <>
          <p aria-hidden="true" className="working-line text-sm leading-5">
            {words.line}
          </p>
          <p aria-hidden="true" className="working-line text-xs leading-4">
            {words.reason}
          </p>
        </>
      )}
      {!(isRunning && isUpdateShown) && shownSettled && (
        <>
          <p className="text-sm leading-5 text-muted-foreground">
            {HEADROOM_WORD}
            <span className={cn("font-mono", TEXT_TONE[tone])}>{shownSettled.figure}</span>
          </p>
          {shownSettled.reason && (
            <p className="text-xs leading-4 text-muted-foreground-subtle">{shownSettled.reason}</p>
          )}
        </>
      )}
    </div>
  );
}
