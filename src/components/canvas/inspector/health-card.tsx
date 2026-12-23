"use client";

import { Fragment, type ReactNode, type RefObject, useId, useRef } from "react";

import { Activity, Gauge, Unplug } from "lucide-react";

import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { HoverPanel } from "../hover-panel";
import { StatusIcon } from "../status-icon";
import { PanelHeading } from "./health-panel";

import type { Tone } from "@/shared/lib/colours";
import type { NodeStatus } from "kzkt/primitives";
import type { LucideIcon } from "lucide-react";

export type HealthCellKind = "now" | "headroom" | "dies";

/** What one cell of the card says, the same in the full card and in the compact one. */
export interface HealthCellWords {
  kind: HealthCellKind;
  label: string;
  /** The status of the node, in the Now cell only. Its icon is the board's badge, in `tone`. */
  status?: NodeStatus | undefined;
  /** The icon of the status, for a subject that has no badge on the board, as an edge. */
  icon?: LucideIcon | undefined;
  /** Requests fail behind a quiet status, so the icon is the board's mark for errors. */
  isFailing?: boolean | undefined;
  /** Why the status is what it is, on a line of its own under it. In the Now cell only. */
  cause?: ReactNode;
  /** The ring of the hover panel, and the tone of a status icon. */
  tone: Tone;
  figure: ReactNode;
  /** The figure is words or the working sweep, and takes the room of the caption too. */
  isFigureWide?: boolean | undefined;
  /** The figure in a compact cell, where words do not fit. */
  compactFigure: ReactNode;
  caption: ReactNode;
  /** The full words, for a screen reader. */
  name: string;
  /** The answer at the top of the hover panel, after the icon of the cell. */
  heading: ReactNode;
  /** What the hover panel says under its heading. */
  detail?: ReactNode;
  /** Announced once when it changes: the start of a run, and its answer. */
  announcement?: string | undefined;
  /** The answer as one phrase, on its row of Resilience: "capacity at 2×", "4 nodes go down". */
  answer?: ReactNode;
  /** The answer in words, where it is not plain words or says less than its panel. */
  spokenAnswer?: string | undefined;
}

interface HealthCardProps {
  cells: readonly HealthCellWords[];
  /** A mark in the corner of the first cell, as the ⓘ that opens the formula for utilisation. */
  info?: ReactNode;
}

interface CompactHealthCardProps {
  cells: readonly HealthCellWords[];
}

interface WorkingSweepProps {
  size: "full" | "compact";
}

interface CellIconProps {
  cell: HealthCellWords;
  className: string;
}

interface CellTriggerProps {
  cell: HealthCellWords;
  /** The card, which every panel opens beside, whichever row raised it. */
  cardRef: RefObject<HTMLDivElement | null>;
  className: string;
  children: ReactNode;
  /** A name in place of the cell's, where the trigger shows other words than the cell. */
  name?: string | undefined;
}

interface CellPanelProps {
  cell: HealthCellWords;
  cardRef: RefObject<HTMLDivElement | null>;
}

const CELL_ICON = { now: Activity, headroom: Gauge, dies: Unplug } as const;

const SWEEP_SIZE = { full: "h-[3px] w-full", compact: "h-0.5 w-full" } as const;

/** The shape of an answer still at work, in the place of its figure. Its motion is in `globals.css`. */
export function WorkingSweep({ size }: WorkingSweepProps) {
  return (
    <span aria-hidden data-slot="working-sweep" className={cn("working-sweep", SWEEP_SIZE[size])} />
  );
}

/** A healthy node has no badge on the board, so its cell keeps the neutral Activity icon. */
export function CellIcon({ cell, className }: CellIconProps) {
  if (cell.isFailing) {
    return (
      <StatusIcon
        aria-hidden
        label="errors"
        className={cn("shrink-0", className, TEXT_TONE[cell.tone])}
      />
    );
  }

  const hasStatusBadge = cell.status !== undefined && cell.status !== "healthy";
  if (hasStatusBadge) {
    return (
      <StatusIcon
        aria-hidden
        status={cell.status}
        className={cn("shrink-0", className, TEXT_TONE[cell.tone])}
      />
    );
  }

  const Icon = cell.icon ?? CELL_ICON[cell.kind];
  const iconTone = cell.icon ? TEXT_TONE[cell.tone] : "text-muted-foreground";
  return <Icon aria-hidden className={cn("shrink-0", iconTone, className)} />;
}

/**
 * A panel never opens over a row, or the pointer could not move down to the next row. Without room
 * on the board side it stays there and overflows, rather than moving above or under the card.
 */
const BESIDE_THE_CARD = { side: "none", align: "shift", fallbackAxisSide: "none" } as const;

/** Every panel opens beside the card, on the board side, level with the top of the card. */
function CellPanel({ cell, cardRef }: CellPanelProps) {
  return (
    <HoverPanel
      tone={cell.tone}
      anchor={cardRef}
      side="left"
      sideOffset={8}
      align="start"
      collisionAvoidance={BESIDE_THE_CARD}
      className="w-96"
    >
      <div data-slot="health-panel" className="flex flex-col gap-2 p-3">
        <PanelHeading>
          <CellIcon cell={cell} className="text-foreground" />
          <span className="min-w-0">{cell.heading}</span>
        </PanelHeading>
        {cell.detail && <div className="flex flex-col">{cell.detail}</div>}
      </div>
    </HoverPanel>
  );
}

/**
 * A cell is a button so that a keyboard reaches it, and its panel opens on a focus as on a hover.
 * It does nothing when pressed: everything it has to say is in the panel.
 */
export function CellTrigger({ cell, cardRef, className, children, name }: CellTriggerProps) {
  const descriptionId = useId();
  const describedBy = cell.detail ? descriptionId : undefined;

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={name ?? cell.name}
              aria-describedby={describedBy}
              data-cell={cell.kind}
              className={cn("cursor-default text-left focus-ring", className)}
            />
          }
        >
          {children}
        </TooltipTrigger>
        <CellPanel cell={cell} cardRef={cardRef} />
      </Tooltip>
      {/*
        The panel exists only while it is open, which can be after a focus is announced. A hidden
        copy is always there, and a screen reader reads a hidden description all the same.
      */}
      <div id={descriptionId} hidden>
        {cell.detail}
      </div>
    </>
  );
}

/**
 * The cause as a subtitle of the status: smaller and quieter, on the left edge of the status word,
 * with a line from the status icon to it.
 */
function CauseLine({ cause }: { cause: ReactNode }) {
  return (
    <div
      data-slot="health-cause"
      className="col-span-full grid h-6 grid-cols-subgrid items-start font-sans text-xs text-muted-foreground"
    >
      <span aria-hidden className="relative h-4">
        <span className="absolute -top-px left-[6.5px] h-[9.5px] w-[9.5px] rounded-bl-[4px] border-b border-l border-muted-foreground-subtle" />
      </span>
      <span className="col-span-4 flex min-w-0 items-baseline gap-1 whitespace-nowrap">
        {cause}
      </span>
    </div>
  );
}

// A live region that mounts with its words already in it is not announced, so each one stays
// mounted and only its words change.
function Announcements({ cells }: { cells: readonly HealthCellWords[] }) {
  return cells.map((cell) => (
    <span key={cell.kind} role="status" className="sr-only">
      {cell.announcement}
    </span>
  ));
}

/**
 * The status, the headroom and what a stop takes with it, one row each at the top of a node's
 * inspector (ADR-053). The rows share their columns, so the figures end on one line and the
 * captions start on one line. Each row is one line high in every state, and a status with a cause
 * has the cause under it, before the next rule.
 *
 * The card is set in the figure's font, so the figure column's `5ch` is the width of "4.25×".
 */
export function HealthCard({ cells, info }: HealthCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  return (
    <TooltipProvider closeDelay={0}>
      <div
        ref={cardRef}
        data-slot="health-card"
        data-flip="health-card"
        className="grid grid-cols-[14px_max-content_minmax(calc(5ch+4px),max-content)_1fr_12px] gap-x-[7px] rounded-md bg-muted px-2.5 font-mono text-sm"
      >
        {cells.map((cell, index) => {
          const rowInfo = index === 0 ? info : undefined;
          const hasInfo = Boolean(rowInfo);
          const wideFigureSpan = hasInfo ? "col-span-2" : "col-span-3";

          return (
            <Fragment key={cell.kind}>
              <div
                className={cn(
                  "col-span-full grid grid-cols-subgrid items-center",
                  // The 6 px under a status with a cause go to the cause, so no focus ring crosses it.
                  cell.cause ? "h-[26px] pt-1.5" : "h-8",
                  index > 0 && "border-t border-border",
                )}
              >
                <CellTrigger
                  cell={cell}
                  cardRef={cardRef}
                  className={cn(
                    "grid h-full grid-cols-subgrid items-center",
                    hasInfo ? "col-span-4" : "col-span-full",
                  )}
                >
                  <CellIcon cell={cell} className="size-3.5" />
                  <span
                    className={cn(
                      "font-sans whitespace-nowrap",
                      cell.kind === "now"
                        ? "text-sm font-medium text-foreground"
                        : "text-xs text-muted-foreground",
                    )}
                  >
                    {cell.label}
                  </span>
                  {cell.isFigureWide ? (
                    <span className={cn("flex items-center font-sans", wideFigureSpan)}>
                      {cell.figure}
                    </span>
                  ) : (
                    <>
                      <span className="text-right whitespace-nowrap tabular-nums">
                        {cell.figure}
                      </span>
                      <span
                        className={cn(
                          "min-w-0 truncate font-sans text-xs text-muted-foreground-subtle",
                          !hasInfo && "col-span-2",
                        )}
                      >
                        {cell.caption}
                      </span>
                    </>
                  )}
                </CellTrigger>
                {rowInfo && <span className="flex items-center">{rowInfo}</span>}
              </div>
              {cell.cause && <CauseLine cause={cell.cause} />}
            </Fragment>
          );
        })}
      </div>
      <Announcements cells={cells} />
    </TooltipProvider>
  );
}

/** The card in the compact header: an icon and a figure in each cell. The status is its icon. */
export function CompactHealthCard({ cells }: CompactHealthCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  return (
    <TooltipProvider closeDelay={0}>
      <div ref={cardRef} data-slot="health-card" data-flip="health-card" className="flex gap-1.5">
        {cells.map((cell, index) => (
          <CellTrigger
            key={cell.kind}
            cell={cell}
            cardRef={cardRef}
            className="flex h-7 min-w-0 flex-auto items-center gap-1.5 rounded-md bg-muted px-2 whitespace-nowrap"
          >
            <CellIcon cell={cell} className="size-3" />
            <span className={cn("font-mono text-sm", index > 0 && "min-w-0 flex-1")}>
              {cell.compactFigure}
            </span>
          </CellTrigger>
        ))}
      </div>
      <Announcements cells={cells} />
    </TooltipProvider>
  );
}
