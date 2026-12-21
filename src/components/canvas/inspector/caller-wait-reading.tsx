"use client";

import { useId } from "react";

import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

import { HoverPanel } from "../hover-panel";
import { PanelHeading, PanelRow } from "./health-panel";
import { Reading } from "./reading";

interface CallerWaitReadingProps {
  p99Text: string;
  p50Text: string;
}

/** A panel opens on the board side of the inspector and never over the readings. */
const BESIDE_THE_INSPECTOR = { side: "none", align: "shift", fallbackAxisSide: "none" } as const;

/**
 * What the caller waits at p99, as a button whose hover panel holds the p50 too.
 *
 * A button so that a keyboard reaches it, and its panel opens on a focus as on a hover. It does
 * nothing when pressed. The p50 is also its description, because the panel is mounted only while
 * it is open.
 */
export function CallerWaitReading({ p99Text, p50Text }: CallerWaitReadingProps) {
  const descriptionId = useId();

  return (
    <TooltipProvider closeDelay={0}>
      <div className="flex flex-col">
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-describedby={descriptionId}
                className="cursor-default text-left focus-ring"
              />
            }
          >
            <Reading label="Caller wait p99" value={p99Text} />
          </TooltipTrigger>
          <HoverPanel
            tone="status-idle"
            side="left"
            sideOffset={24}
            align="start"
            collisionAvoidance={BESIDE_THE_INSPECTOR}
            className="w-96"
          >
            <div data-slot="caller-wait-panel" className="flex flex-col gap-2 p-3">
              <PanelHeading>Caller wait p99 {p99Text}</PanelHeading>
              <div className="flex flex-col">
                <PanelRow label="p50" value={p50Text} />
                <PanelRow label="p99" value={p99Text} />
              </div>
            </div>
          </HoverPanel>
        </Tooltip>
        <div id={descriptionId} hidden>
          p50 {p50Text}
        </div>
      </div>
    </TooltipProvider>
  );
}
