"use client";

import { Repeat, RotateCcw, Square } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { HeadroomMarks, useLadderReading } from "./headroom";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { LiveFigure } from "./live-figure";

import type { CSSProperties } from "react";

/**
 * The controls for a sweep that is running, in the bar rather than over the
 * board.
 *
 * **Because the board is the readout.** Playing the ladder closes the traffic
 * popover on purpose — a panel over the thing you are watching makes watching
 * it pointless — and that left the user with no way to stop, repeat or even
 * see how far along it was. A floating HUD would have reintroduced the same
 * problem one layer up; the bar already spans the top and already owns every
 * other fact about load.
 *
 * **The progress bar is the traffic track**, carrying the same breaking-point
 * marks the slider does. That is the answer from inside the popover, surfaced
 * where it can be watched: the fill passes each mark at the moment the node it
 * names gives way on the board below.
 *
 * Present only while a sweep is in flight, so the bar is unchanged at rest.
 */
export function SweepTransport() {
  const interaction = useInteractionStore();
  const sweep = useInteraction((state) => state.sweep);
  const trafficFactor = useInteraction((state) => state.trafficFactor);

  // By the time a sweep is running somebody has asked, so computing the marks
  // here volunteers nothing that was not already on screen.
  const reading = useLadderReading(sweep !== undefined);

  if (!sweep) return null;

  const { stopSweep, restartSweep, setSweepLoop } = interaction.getState();
  const progress = Math.min(1, Math.max(0, trafficFactor / sweep.toTrafficFactor));
  const markedPoints = reading?.points ?? [];
  const recoversUpTo = reading?.recoversUpTo;
  const hasMarks = markedPoints.length > 0 || recoversUpTo !== undefined;
  const loopLabel = sweep.loop ? "Stop looping" : "Loop the sweep";
  /*
   * Always two decimals, and never trimmed. The slider moves in quarters, so
   * this is exact rather than padded — and a trimmed `×2` beside a `×1.25` is a
   * string that changes LENGTH sixty times a second, which reads as a flicker
   * even inside a fixed slot. Two places plus a right-aligned slot fixes the
   * decimal point to one column and nothing on the row moves.
   */
  const factor = trafficFactor.toFixed(2);
  const fill: CSSProperties = { width: `${(progress * 100).toString()}%` };

  return (
    <div className="flex min-w-64 flex-1 items-center gap-3 border-l border-border pl-3">
      <TooltipProvider>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label="Stop the sweep"
                  variant="outline"
                  size="icon-sm"
                  onClick={stopSweep}
                />
              }
            >
              <Square aria-hidden />
            </TooltipTrigger>
            <TooltipContent>Stop the sweep</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label="Run it again from the start"
                  variant="ghost"
                  size="icon-sm"
                  onClick={restartSweep}
                />
              }
            >
              <RotateCcw aria-hidden />
            </TooltipTrigger>
            <TooltipContent>Run it again from the start</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={loopLabel}
                  aria-pressed={sweep.loop}
                  variant={sweep.loop ? "secondary" : "ghost"}
                  size="icon-sm"
                  onClick={() => {
                    setSweepLoop(!sweep.loop);
                  }}
                />
              }
            >
              <Repeat aria-hidden />
            </TooltipTrigger>
            <TooltipContent>{loopLabel}</TooltipContent>
          </Tooltip>
        </div>
      </TooltipProvider>

      {/* The same track the slider draws, at the same scale, with the same
          marks — so the fill crossing one is the moment the board changes. */}
      <div className="relative h-1 min-w-24 flex-1 rounded-full bg-border">
        <div className="h-full rounded-full bg-primary" style={fill} />
        {hasMarks && (
          <HeadroomMarks
            points={markedPoints}
            recoversUpTo={recoversUpTo}
            max={sweep.toTrafficFactor}
          />
        )}
      </div>

      {/* The multiplier alone, as a badge — it is the one thing on this row
          that is a VALUE rather than a control or a track, and an outline reads
          as a readout without competing with the status colours below it.
          The rate it produces is already on the left of this same bar, and
          repeating it here cost the width that made the reading shuffle. */}
      <Badge variant="outline" className="shrink-0 gap-0 font-mono tabular-nums">
        ×
        <LiveFigure width={5} align="right">
          {factor}
        </LiveFigure>
      </Badge>
    </div>
  );
}
