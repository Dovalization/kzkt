"use client";

import { type ReactNode } from "react";

import { Activity, TrendingUp, Unplug } from "lucide-react";

import { InfoPopover } from "@/components/ui/info-hint";
import {
  PanelCard,
  PanelCardBody,
  PanelCardFigure,
  PanelCardFooter,
  PanelCardHeader,
  PanelCardTitle,
} from "@/components/ui/panel";
import { TEXT_TONE } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { StatusIcon } from "../status-icon";

import type { Tone } from "@/shared/lib/colours";
import type { NodeStatus } from "kzkt/primitives";
import type { LucideIcon } from "lucide-react";

export type HealthCellKind = "now" | "headroom" | "dies";

/** What one cell of the card says. */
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
  caption: ReactNode;
  /** The full words, for a screen reader. */
  name: string;
  /** The rows of the panel. */
  detail?: ReactNode;
  /** The figure at the right of the panel's title bar: "4.25×", "at its limit", "7 nodes". */
  panelFigure?: ReactNode;
  /** The figure at the right of the title bar is words, so it keeps the sans face. */
  isPanelFigureWords?: boolean;
  /** The tone of the panel's title bar, where the answer is a warning. */
  panelTone?: Tone | undefined;
  /** Why the answer is what it is, in the strip at the foot of the panel. */
  footer?: ReactNode;
  /** Announced once when it changes: the start of a run, and its answer. */
  announcement?: string | undefined;
  /** The answer as one phrase, on its row of Resilience: "capacity at 2×", "4 nodes go down". */
  answer?: ReactNode;
  /** The answer in words, where it is not plain words or says less than its panel. */
  spokenAnswer?: string | undefined;
}

interface AnnouncementsProps {
  cells: readonly HealthCellWords[];
}

interface CellIconProps {
  cell: HealthCellWords;
  className: string;
}

interface CellTriggerProps {
  cell: HealthCellWords;
  /** The row's own name, which titles its panel: "If traffic grows". */
  title: string;
  className: string;
  children: ReactNode;
  /** A name in place of the cell's, where the trigger shows other words than the cell. */
  name?: string | undefined;
}

const CELL_ICON = { now: Activity, headroom: TrendingUp, dies: Unplug } as const;

/** The shape of an answer still at work, in the place of its figure. Its motion is in `globals.css`. */
export function WorkingSweep() {
  return <span aria-hidden data-slot="working-sweep" className="working-sweep h-[3px] w-full" />;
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
 * A row of Resilience and the panel that it opens beside the inspector: a press or the keyboard's
 * focus opens it and a press keeps it, as for the panels of the figures, since it holds links.
 */
export function CellTrigger({ cell, title, className, children, name }: CellTriggerProps) {
  const Icon = CELL_ICON[cell.kind];
  const icon = <Icon aria-hidden />;
  const header = cell.panelTone ? { tone: cell.panelTone, icon } : { icon };

  return (
    <InfoPopover
      label={children}
      isRowTrigger
      triggerAttributes={{ "data-cell": cell.kind }}
      buttonLabel={name ?? cell.name}
      popoverLabel={title}
      className={className}
      side="left"
      sideOffset={12}
      align="start"
      anchorSelector="[data-slot=sidebar-container]"
      popoverClassName="w-auto max-w-[90vw] gap-0 bg-transparent p-0 shadow-none ring-0"
    >
      <PanelCard data-slot="health-panel">
        <PanelCardHeader {...header}>
          <PanelCardTitle>{title}</PanelCardTitle>
          {cell.panelFigure && (
            <PanelCardFigure className={cn(cell.isPanelFigureWords && "font-sans")}>
              {cell.panelFigure}
            </PanelCardFigure>
          )}
        </PanelCardHeader>
        {cell.detail && <PanelCardBody className="gap-0">{cell.detail}</PanelCardBody>}
        {cell.footer && <PanelCardFooter>{cell.footer}</PanelCardFooter>}
      </PanelCard>
    </InfoPopover>
  );
}

/**
 * What a screen reader hears when a cell changes: the start of a run, and its answer. A live region
 * that mounts with its words already in it is not announced, so the inspector keeps these mounted
 * under every form of its header, and only their words change.
 */
export function Announcements({ cells }: AnnouncementsProps) {
  return cells.map((cell) => (
    <span key={cell.kind} role="status" className="sr-only">
      {cell.announcement}
    </span>
  ));
}
