"use client";

import { useState } from "react";

import { type HeadroomRange, TRAFFIC_LADDER } from "kzkt/simulation/traffic-sweep";

import { useDelayedFlag } from "@/components/ui/use-delayed-flag";
import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatFactor } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useBreakingPointReader } from "../headroom";
import { useHeadroom } from "../headroom-provider";
import { nodeLabel } from "../node-label";
import { components } from "../registry";
import { useSolveInput } from "../solution-provider";
import { useHeadroomReading } from "../use-headroom-reading";
import { BlastRadiusChanges, findTakenWithIt, ImpactRow } from "./blast-radius";
import { WorkingSweep } from "./health-card";
import {
  formatAlreadyCaption,
  formatReachingTraffic,
  formatTakenCaption,
  formatTakenName,
  formatThenCaption,
  hasNoFinishedRung,
  toCellRangeCaption,
  toCellRangeFigure,
} from "./health-card-words";

import type { HealthCellWords } from "./health-card";
import type { BlastRadiusWork } from "./use-blast-radius";
import type { NodeStatus } from "kzkt/primitives";
import type { SolveComparison } from "kzkt/simulation/solve-diff";
import type { ReactNode } from "react";

export interface HealthCellsInput {
  nodeId: string;
  status: NodeStatus;
  statusLabel: string;
  /** "22% utilisation". */
  statusValue: string;
  /** "22%". */
  compactStatusValue: string;
  /** Where the node's states start, and its rate limit. The Now panel says them. */
  notes: readonly string[];
  blastRadius: BlastRadiusWork;
}

export interface HealthCells {
  cells: HealthCellWords[];
  /** Why the node gives way, under the card, only where that names another limit than the notes. */
  reason: string | undefined;
}

/** A settled headroom cell, held while a run is on its way so its words do not blink. */
interface SettledHeadroomCell {
  cell: HealthCellWords;
  reason: string | undefined;
  /** The node gave way at today's traffic, which a quiet status now contradicts. */
  failsToday: boolean;
}

const NO_SOLVES_YET: HeadroomRange = { lowerFactor: 0, upperFactor: undefined };

/** The traffic of today, the first rung of the ladder. */
const BASE_FACTOR = TRAFFIC_LADDER[0] ?? 1;

/** A count of the nodes a stop takes shows after this long, so a quick answer never flickers. */
const WORKING_DELAY_MS = 150;

/** The If this dies panel scrolls past this many rows. */
const IMPACT_ROWS_BEFORE_SCROLL = 12;

const QUIET_STATUSES: readonly NodeStatus[] = ["idle", "healthy"];

const renderMuted = (text: string): ReactNode => (
  <span className="text-muted-foreground-subtle">{text}</span>
);

const renderWorking = (text: string): ReactNode => <span className="working-line">{text}</span>;

const failsAtBaseTraffic = (range: HeadroomRange): boolean =>
  range.upperFactor !== undefined && range.upperFactor <= BASE_FACTOR;

const buildNowCell = (input: HealthCellsInput): HealthCellWords => {
  const tone = STATUS_COLOUR[input.status];

  return {
    kind: "now",
    label: input.statusLabel,
    labelTone: QUIET_STATUSES.includes(input.status) ? undefined : tone,
    tone,
    figure: input.statusValue.split(" ")[0],
    compactFigure: input.compactStatusValue,
    caption: input.statusValue.split(" ").slice(1).join(" "),
    name: `${input.statusLabel}, ${input.statusValue}`,
    detail:
      input.notes.length > 0 &&
      input.notes.map((note) => (
        <p key={note} className="text-muted-foreground">
          {note}
        </p>
      )),
  };
};

/** A node that gives way at today's traffic: no figure, and the status it is already in. */
const buildNoHeadroomCell = (status: NodeStatus, detail?: ReactNode): HealthCellWords => {
  const caption = formatAlreadyCaption(status);
  return {
    kind: "headroom",
    label: "Headroom",
    tone: STATUS_COLOUR[status],
    figure: renderMuted("—"),
    compactFigure: renderMuted("—"),
    caption,
    name: `No headroom: ${caption}`,
    detail,
  };
};

function useHeadroomCell(
  nodeId: string,
  status: NodeStatus,
): { cell: HealthCellWords; reason: string | undefined } {
  const headroom = useHeadroom();
  const readBreakingPoint = useBreakingPointReader();
  const point = headroom.points?.find((candidate) => candidate.nodeId === nodeId);
  const reading = point && readBreakingPoint(point);
  const range = headroom.nodeRanges.get(nodeId) ?? NO_SOLVES_YET;
  const settledReason = reading && !reading.repeatsStatusNote ? reading.detail : undefined;
  const { isUpdateShown, updating } = useHeadroomReading({
    range,
    isRunning: headroom.isRunning,
    settledReason,
  });

  const buildSettled = (): SettledHeadroomCell => {
    const ceiling = formatFactor(TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 1);
    const base = { kind: "headroom" as const, label: "Headroom" };

    if (!point) {
      const figure = `>${ceiling}`;
      return {
        cell: {
          ...base,
          tone: STATUS_COLOUR.healthy,
          figure,
          compactFigure: figure,
          caption: undefined,
          name: `Headroom past ${ceiling}`,
          detail: <p className="text-muted-foreground">{`Holds at ${ceiling}`}</p>,
        },
        reason: undefined,
        failsToday: false,
      };
    }

    const tone = STATUS_COLOUR[point.status];
    const reachingTraffic = <p className="text-muted-foreground">{formatReachingTraffic(point)}</p>;

    if (failsAtBaseTraffic(range)) {
      const detail = (
        <>
          {reading && <p className="text-muted-foreground">{reading.detail}</p>}
          {reachingTraffic}
        </>
      );
      return {
        cell: buildNoHeadroomCell(point.status, detail),
        reason: settledReason,
        failsToday: true,
      };
    }

    const figure = formatFactor(point.atTrafficFactor);
    const caption = formatThenCaption(point.status);
    const holds =
      range.lowerFactor > 0 && `Holds at ${formatFactor(range.lowerFactor)}, not at ${figure}`;

    return {
      cell: {
        ...base,
        tone,
        figure: <span className={TEXT_TONE[tone]}>{figure}</span>,
        compactFigure: <span className={TEXT_TONE[tone]}>{figure}</span>,
        caption,
        name: `Headroom ${figure}, ${caption}`,
        detail: (
          <>
            {reading && <p className="text-muted-foreground">{reading.detail}</p>}
            {holds && <p className="text-muted-foreground">{holds}</p>}
            {reachingTraffic}
          </>
        ),
      },
      reason: settledReason,
      failsToday: false,
    };
  };

  const [held, setHeld] = useState<SettledHeadroomCell | undefined>(undefined);
  const settledNow = headroom.isRunning ? undefined : buildSettled();
  const isHeldStale =
    settledNow !== undefined &&
    (held?.cell.name !== settledNow.cell.name || held.reason !== settledNow.reason);
  if (isHeldStale) setHeld(settledNow);

  // Once the rung at today's traffic fails, the answer is known: the rungs below it only find how
  // far under today the node holds, a figure the card never shows.
  const isKnownToFail =
    headroom.isRunning && failsAtBaseTraffic(range) && !QUIET_STATUSES.includes(status);
  if (isKnownToFail) {
    const cell = buildNoHeadroomCell(status);
    return { cell: { ...cell, announcement: cell.name }, reason: undefined };
  }

  // A held "No headroom" beside a quiet status says two things at once, so the run shows at once.
  const isHeldContradicted =
    headroom.isRunning && held?.failsToday === true && QUIET_STATUSES.includes(status);

  if (isUpdateShown || isHeldContradicted) {
    const isFirstRung = hasNoFinishedRung(range);
    const figure = toCellRangeFigure(range, updating.figure);
    // Before the first rung there is no answer yet, and the sweep alone says the cell is at work.
    const caption = toCellRangeCaption(range);
    const name = isFirstRung
      ? `Headroom: ${updating.reason ?? ""}`
      : `Headroom ${updating.figure}. ${updating.reason ?? ""}`;

    return {
      cell: {
        kind: "headroom",
        label: "Headroom",
        tone: STATUS_COLOUR.idle,
        figure: isFirstRung ? <WorkingSweep size="full" /> : renderWorking(figure),
        compactFigure: isFirstRung ? <WorkingSweep size="compact" /> : renderWorking(figure),
        caption: caption && renderWorking(caption),
        name,
        announcement: "Updating headroom",
      },
      reason: undefined,
    };
  }

  const shown = settledNow ?? held;
  if (!shown) {
    return {
      cell: {
        kind: "headroom",
        label: "Headroom",
        tone: STATUS_COLOUR.idle,
        figure: undefined,
        compactFigure: undefined,
        caption: undefined,
        name: "Headroom",
      },
      reason: undefined,
    };
  }

  return { cell: { ...shown.cell, announcement: shown.cell.name }, reason: shown.reason };
}

function useBlastRadiusCell(nodeId: string, work: BlastRadiusWork): HealthCellWords {
  const { design } = useSolveInput();
  const isWorkingShown = useDelayedFlag(work.kind === "working", WORKING_DELAY_MS);
  const [heldComparison, setHeldComparison] = useState<SolveComparison | undefined>(undefined);
  if (work.kind === "answered" && work.comparison !== heldComparison) {
    setHeldComparison(work.comparison);
  }
  const base = { kind: "dies" as const, label: "If this dies" };

  if (work.kind === "none") {
    return {
      ...base,
      tone: STATUS_COLOUR.idle,
      figure: renderMuted("—"),
      compactFigure: renderMuted("—"),
      caption: undefined,
      name: "If this dies: not checked, it has no capacity of its own",
    };
  }

  // Before the sweep shows, the last answer stays, so a quick solve does not blank the cell.
  const comparison =
    work.kind === "answered" ? work.comparison : isWorkingShown ? undefined : heldComparison;

  if (!comparison) {
    return {
      ...base,
      tone: STATUS_COLOUR.idle,
      figure: isWorkingShown && <WorkingSweep size="full" />,
      compactFigure: isWorkingShown && <WorkingSweep size="compact" />,
      caption: undefined,
      name: "If this dies: checking what breaks",
      announcement: isWorkingShown ? "Checking what breaks" : undefined,
    };
  }

  const taken = findTakenWithIt(comparison, nodeId);
  if (taken.length === 0) {
    const name = "If this dies, nothing else goes down";
    return {
      ...base,
      tone: STATUS_COLOUR.idle,
      figure: (
        <span className="font-sans text-sm leading-5 whitespace-normal text-muted-foreground">
          Nothing else goes down
        </span>
      ),
      compactFigure: renderMuted("—"),
      caption: undefined,
      name,
      announcement: name,
    };
  }

  const count = String(taken.length);
  const caption = formatTakenCaption(taken.length);
  const tone = STATUS_COLOUR.saturated;
  const name = formatTakenName(taken.length);
  const takenRows = taken.map((impact) => ({
    impact,
    label: nodeLabel(impact.nodeId, design, components),
  }));

  return {
    ...base,
    tone,
    figure: <span className={TEXT_TONE[tone]}>{count}</span>,
    compactFigure: <span className={TEXT_TONE[tone]}>{count}</span>,
    caption,
    name,
    announcement: name,
    detail: (
      <>
        <div
          className={cn(
            "flex flex-col gap-1",
            taken.length > IMPACT_ROWS_BEFORE_SCROLL && "max-h-72 overflow-y-auto",
          )}
        >
          {takenRows.map(({ impact, label }) => (
            <ImpactRow key={impact.nodeId} label={label} impact={impact} />
          ))}
        </div>
        <div className="mt-1 border-t border-border pt-2">
          <BlastRadiusChanges comparison={comparison} />
        </div>
      </>
    ),
  };
}

/** The words of the three cells of a node's health card, and the reason that goes under it. */
export function useHealthCells(input: HealthCellsInput): HealthCells {
  const headroom = useHeadroomCell(input.nodeId, input.status);
  const dies = useBlastRadiusCell(input.nodeId, input.blastRadius);

  return { cells: [buildNowCell(input), headroom.cell, dies], reason: headroom.reason };
}
