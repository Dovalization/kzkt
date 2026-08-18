"use client";

import { type ReactNode } from "react";

import { CircleHelp, Eye, Pencil } from "lucide-react";

import { STATUS_MEANING } from "@/board/node-badges";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { backgroundTone, borderTone, STATUS_COLOUR } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { WeaveSwatch } from "./weave-swatch";

/**
 * Everything the board draws that has to be learned rather than read off a
 * label, plus the keyboard shortcuts.
 *
 * In the page header rather than over the canvas, which is where it started.
 * A control drawn on the board has to dodge whatever else is on that edge —
 * it was displaced twice by the inspector alone — and this one is a reference
 * about the whole board rather than about any part of it, so it has no
 * position on the board to earn.
 *
 * A popover, not a tooltip: this answers "what do these discs mean" in
 * general, read once and referred back to, so it needs to stay open while a
 * reader's eyes move between the key and the board.
 *
 * Deliberately thin: no per-icon key (`StatusBadgeTooltip`'s own hover
 * already teaches that, with the actual number attached), and no
 * critical-path/finding/async row (`EdgePanel` and `EdgeStatusTooltip` state
 * those in words on contact, which teaches more than a legend line would).
 */
export function LegendPopover() {
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="Legend and shortcuts" />}
      >
        <CircleHelp aria-hidden className="size-4" />
      </PopoverTrigger>
      <PopoverContent aria-label="Legend" align="end" sideOffset={8} className="w-72">
        <LegendSection title="Status">
          <TooltipProvider>
            {STATUS_KEY.map(({ level, meaning }) => (
              <Tooltip key={level}>
                <TooltipTrigger
                  render={<div className="flex cursor-default items-center gap-2 text-sm" />}
                >
                  <span
                    aria-hidden
                    className={cn(
                      "size-2.5 shrink-0 rounded-full",
                      backgroundTone({ tone: STATUS_COLOUR[level] }),
                    )}
                  />
                  <span className="text-muted-foreground">{meaning}</span>
                </TooltipTrigger>
                {/*
                  The same panel shell `EdgeStatusTooltip` and `StatusBadgeTooltip` use —
                  bordered in the mark's own colour, a title row over a body row — rather
                  than the primitive's default inverted chip. Three readers of one shape
                  now; a fourth writing its own would be the shape drifting apart, not a
                  fourth version of it.

                  Left and start (top-aligned), so the panel's own TOP-RIGHT corner is what
                  sits against the row — rather than centred on it, which put the panel's
                  middle-right edge there and let it creep both above and below the row it
                  was naming.
                */}
                <TooltipContent
                  side="left"
                  align="start"
                  sideOffset={8}
                  className={cn(
                    "w-64 max-w-none flex-col items-stretch gap-0 border bg-popover p-0 text-popover-foreground shadow-lg",
                    borderTone({ tone: STATUS_COLOUR[level] }),
                  )}
                  arrowClassName="hidden"
                >
                  <span className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
                    <span
                      aria-hidden
                      className={cn(
                        "size-2.5 shrink-0 rounded-full",
                        backgroundTone({ tone: STATUS_COLOUR[level] }),
                      )}
                    />
                    <span className="font-semibold">{meaning}</span>
                  </span>
                  <span className="px-3 pb-2.5 text-xs leading-snug text-muted-foreground">
                    {STATUS_MEANING[level]}
                  </span>
                </TooltipContent>
              </Tooltip>
            ))}
          </TooltipProvider>
        </LegendSection>

        <Separator />

        <LegendSection title="Traffic">
          <LegendRow>
            <Eye aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="text-muted-foreground">Read</span>
            <WeaveSwatch kind="read" />
          </LegendRow>
          <LegendRow>
            <Pencil aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="text-muted-foreground">Write</span>
            <WeaveSwatch kind="write" />
          </LegendRow>
        </LegendSection>

        <Separator />

        <LegendSection title="Shortcuts">
          <LegendRow>
            <span className="text-muted-foreground">Undo</span>
            <KbdGroup className="ml-auto">
              <Kbd>Ctrl</Kbd>
              <Kbd>Z</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Redo</span>
            <KbdGroup className="ml-auto">
              <Kbd>Ctrl</Kbd>
              <Kbd>Shift</Kbd>
              <Kbd>Z</Kbd>
            </KbdGroup>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Delete selection</span>
            <Kbd className="ml-auto">Delete</Kbd>
          </LegendRow>
          <LegendRow>
            <span className="text-muted-foreground">Add to selection</span>
            <KbdGroup className="ml-auto">
              <Kbd>Shift</Kbd>
              <Kbd>Click</Kbd>
            </KbdGroup>
          </LegendRow>
        </LegendSection>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The ramp, named — the six colours `STATUS_COLOUR` declares, in the order it
 * declares them, which is already worst-to-best-to-off-ramp.
 *
 * A node's words, not an edge's. "retrying" names an attempt count that only
 * exists on a track, and forcing one wording to cover both would blur a
 * distinction the engine itself keeps apart — `node-badges.ts` and
 * `edge-marks.ts` are two modules for exactly that reason.
 */
const STATUS_KEY: { level: keyof typeof STATUS_COLOUR; meaning: string }[] = [
  { level: "healthy", meaning: "Keeping up" },
  { level: "queueing", meaning: "Waiting" },
  { level: "shedding", meaning: "Refusing new work" },
  { level: "saturated", meaning: "Losing requests" },
  { level: "down", meaning: "Down" },
  { level: "idle", meaning: "Nothing moving" },
];

function LegendSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 py-2 first:pt-0 last:pb-0">
      <h3 className="cursor-default text-sm tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </div>
  );
}

function LegendRow({ children }: { children: ReactNode }) {
  return <div className="flex cursor-default items-center gap-2 text-sm">{children}</div>;
}
