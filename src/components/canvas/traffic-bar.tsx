"use client";

import { Pause, Play, Timer, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ERROR_FLOOR, formatErrorRate, formatLatency } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useInteraction, useInteractionStore } from "./interaction-provider";
import { LiveFigure } from "./live-figure";
import { useSolution } from "./solution-provider";
import { SweepTransport } from "./sweep-transport";
import { TrafficControl } from "./traffic-control";

/**
 * What is going in, what is coming out, and what the tool makes of it — left to
 * right, above the board it describes.
 *
 * Only the transport is a bare control; the load's knobs are behind
 * `TrafficControl`, because a row has one line of width and four sliders do not
 * fit in it. What stays out here is the number each one produces.
 *
 * The scenario is NOT here. It is the question the board answers rather than a
 * control or a stat, so it lives over the canvas — see `ScenarioLog`.
 */

export function TrafficBar() {
  const interaction = useInteractionStore();
  const isRunning = useInteraction((state) => state.isRunning);
  const solution = useSolution();

  const { setRunning } = interaction.getState();
  const flowLabel = isRunning ? "Freeze the flow animation" : "Animate the flow";

  return (
    <header className="traffic-bar flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-card px-4 py-2">
      {/* Flow, not traffic — the numbers do not change when this is off, so
          the icon is a transport control and never reads as a stop button for
          the simulation. */}
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                aria-label={flowLabel}
                variant={isRunning ? "secondary" : "outline"}
                size="icon-sm"
                className="shrink-0"
                onClick={() => {
                  setRunning(!isRunning);
                }}
              />
            }
          >
            {isRunning ? <Pause aria-hidden /> : <Play aria-hidden />}
          </TooltipTrigger>
          <TooltipContent>{flowLabel}</TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <div className="flex items-center border-l border-border pl-2">
        <TrafficControl />
      </div>

      {/* Nothing at rest. While a ramp runs it takes the width the readings
          below give up, because a progress bar three centimetres wide is a
          decoration rather than a position. */}
      <SweepTransport />

      <div className="ml-auto flex items-center gap-4 font-mono text-sm text-muted-foreground">
        {/* `Timer` and `X` are the same icons `type-icons.ts` draws beside a
            node's own P99 and errors rows — one vocabulary, learned once,
            whether the figure is about a node or about the system. */}
        <span className="flex items-center gap-1.5">
          <Timer aria-hidden className="size-3.5" />
          p99 <LiveFigure width={7}>{formatLatency(solution.system.p99)}</LiveFigure>
        </span>
        {/* Entry failure, not shed fraction — the headline changed meaning
            when it moved to the walked failure rate, and it now includes the
            base error rates a healthy system still carries. Red from 1%: a
            baseline 0.1% glowing red forever is the nagging DESIGN.md rules
            out, and 1 in 100 requests failing is where a reader should look
            up. */}
        <span
          className={cn(
            "flex items-center gap-1.5",
            solution.system.errorRate >= ERROR_FLOOR && "text-destructive",
          )}
        >
          <X aria-hidden className="size-3.5" />
          <LiveFigure width={11}>{formatErrorRate(solution.system.errorRate)} errors</LiveFigure>
        </span>
      </div>
    </header>
  );
}
