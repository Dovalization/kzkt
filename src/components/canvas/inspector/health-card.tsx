"use client";

import { type ReactNode, useId } from "react";

import { Activity, Gauge, Unplug } from "lucide-react";

import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { HoverPanel } from "../hover-panel";

import type { Tone } from "@/shared/lib/colours";

export type HealthCellKind = "now" | "headroom" | "dies";

/** What one cell of the card says, the same in the full card and in the compact one. */
export interface HealthCellWords {
  kind: HealthCellKind;
  label: string;
  /** The status word is in the tone of the status. The other labels have none. */
  labelTone?: Tone | undefined;
  /** The ring of the hover panel. */
  tone: Tone;
  figure: ReactNode;
  /** The figure in a compact cell, where words do not fit. */
  compactFigure: ReactNode;
  caption: ReactNode;
  /** The full words: the name for a screen reader, and the first line of the hover panel. */
  name: string;
  /** What the hover panel says under the name. */
  detail?: ReactNode;
  /** Announced once when it changes: the start of a run, and its answer. */
  announcement?: string | undefined;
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

interface CellTriggerProps {
  cell: HealthCellWords;
  className: string;
  children: ReactNode;
}

const CELL_ICON = { now: Activity, headroom: Gauge, dies: Unplug } as const;

const SWEEP_SIZE = { full: "h-[3px] w-full", compact: "h-0.5 w-full" } as const;

/** The shape of an answer still at work, in the place of its figure. Its motion is in `globals.css`. */
export function WorkingSweep({ size }: WorkingSweepProps) {
  return (
    <span aria-hidden data-slot="working-sweep" className={cn("working-sweep", SWEEP_SIZE[size])} />
  );
}

// The impact rows are a table of a name and its change, and at the default width each row wraps.
const PANEL_CLASS: Partial<Record<HealthCellKind, string>> = { dies: "w-md" };

function CellPanel({ cell }: { cell: HealthCellWords }) {
  return (
    <HoverPanel tone={cell.tone} side="bottom" align="start" className={PANEL_CLASS[cell.kind]}>
      <div className="flex flex-col gap-1.5 p-3 text-xs">
        <p className="font-medium text-foreground">{cell.name}</p>
        {cell.detail}
      </div>
    </HoverPanel>
  );
}

/**
 * A cell is a button so that a keyboard reaches it, and its panel opens on a focus as on a hover.
 * It does nothing when pressed: everything it has to say is in the panel.
 */
function CellTrigger({ cell, className, children }: CellTriggerProps) {
  const descriptionId = useId();
  const describedBy = cell.detail ? descriptionId : undefined;

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label={cell.name}
              aria-describedby={describedBy}
              data-cell={cell.kind}
              className={cn("cursor-default text-left focus-ring", className)}
            />
          }
        >
          {children}
        </TooltipTrigger>
        <CellPanel cell={cell} />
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
 * The status, the headroom and what a stop takes with it, side by side at the top of a node's
 * inspector (ADR-052). The caption row keeps room for two lines, so the card is one height in every
 * state and nothing under it moves when a run settles.
 */
export function HealthCard({ cells, info }: HealthCardProps) {
  return (
    <TooltipProvider>
      <div data-slot="health-card" data-flip="health-card" className="grid grid-cols-3 gap-2">
        {cells.map((cell, index) => {
          const Icon = CELL_ICON[cell.kind];
          const isFirst = index === 0;

          return (
            <div key={cell.kind} className="relative min-w-0 rounded-md bg-muted">
              <CellTrigger
                cell={cell}
                className="flex w-full flex-col gap-0.5 rounded-md px-2.5 py-2"
              >
                <span className="flex items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground">
                  <Icon aria-hidden className="size-3.5 shrink-0" />
                  <span className={cn("truncate", cell.labelTone && TEXT_TONE[cell.labelTone])}>
                    {cell.label}
                  </span>
                </span>
                <span className="flex h-15 flex-col">
                  <span className="flex h-7 items-center font-mono text-base whitespace-nowrap">
                    {cell.figure}
                  </span>
                  <span className="text-xs leading-4 text-balance text-muted-foreground-subtle">
                    {cell.caption}
                  </span>
                </span>
              </CellTrigger>
              {isFirst && info && (
                <span className="absolute top-2 right-2.5 flex h-4 items-center">{info}</span>
              )}
            </div>
          );
        })}
      </div>
      <Announcements cells={cells} />
    </TooltipProvider>
  );
}

/** The card in the compact header: an icon and a figure in each cell, and the status word in the first. */
export function CompactHealthCard({ cells }: CompactHealthCardProps) {
  return (
    <TooltipProvider>
      <div data-slot="health-card" data-flip="health-card" className="flex gap-1.5">
        {cells.map((cell, index) => {
          const Icon = CELL_ICON[cell.kind];

          return (
            <CellTrigger
              key={cell.kind}
              cell={cell}
              className="flex h-7 min-w-0 flex-auto items-center gap-1.5 rounded-md bg-muted px-2 whitespace-nowrap"
            >
              <Icon aria-hidden className="size-3 shrink-0 text-muted-foreground" />
              <span className={cn("font-mono text-sm", index > 0 && "min-w-0 flex-1")}>
                {cell.compactFigure}
              </span>
              {index === 0 && (
                <span
                  className={cn(
                    "truncate text-xs text-muted-foreground",
                    cell.labelTone && TEXT_TONE[cell.labelTone],
                  )}
                >
                  {cell.label}
                </span>
              )}
            </CellTrigger>
          );
        })}
      </div>
      <Announcements cells={cells} />
    </TooltipProvider>
  );
}
