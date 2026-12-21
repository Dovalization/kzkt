"use client";

import { useState } from "react";

import { type HeadroomRange, TRAFFIC_LADDER } from "kzkt/simulation/traffic-sweep";

import { useDelayedFlag } from "@/components/ui/use-delayed-flag";
import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatFactor } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { useBreakingPointReader } from "../headroom";
import { useHeadroom } from "../headroom-provider";
import { formatAtMostBase, formatPastCeiling } from "../headroom-range-words";
import { nodeLabel } from "../node-label";
import { components } from "../registry";
import { useSolveInput } from "../solution-provider";
import { BlastRadiusChanges, findTakenWithIt, ImpactRow } from "./blast-radius";
import { WorkingSweep } from "./health-card";
import {
  formatHeadroomCause,
  formatReachingTraffic,
  formatTakenCaption,
  formatTakenName,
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
}

/** A settled headroom cell, held while a run is on its way so its words do not blink. */
interface SettledHeadroomCell {
  cell: HealthCellWords;
  /** Why the node gives way, which the panel says and the name does not. */
  limit: string | undefined;
  /** The node gave way at today's traffic, which a quiet status now contradicts. */
  failsToday: boolean;
}

const NO_SOLVES_YET: HeadroomRange = { lowerFactor: 0, upperFactor: undefined };

/** The traffic of today, the first rung of the ladder. */
const BASE_FACTOR = TRAFFIC_LADDER[0] ?? 1;

const CEILING_FACTOR = TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 1;
const CEILING = formatFactor(CEILING_FACTOR);
const NO_FAILURES = "no failures";

/** The name and hover text of a Headroom cell at work. */
const TRYING_WORDS = `Trying traffic up to ${CEILING}`;

/** A count of the nodes a stop takes shows after this long, so a quick answer never flickers. */
const WORKING_DELAY_MS = 150;

/** The If this dies panel scrolls past this many rows. */
const IMPACT_ROWS_BEFORE_SCROLL = 12;

const QUIET_STATUSES: readonly NodeStatus[] = ["idle", "healthy"];

const renderMuted = (text: string): ReactNode => (
  <span className="text-muted-foreground-subtle">{text}</span>
);

const failsAtBaseTraffic = (range: HeadroomRange): boolean =>
  range.upperFactor !== undefined && range.upperFactor <= BASE_FACTOR;

const buildNowCell = (input: HealthCellsInput): HealthCellWords => {
  const tone = STATUS_COLOUR[input.status];
  const figureTone = QUIET_STATUSES.includes(input.status) ? undefined : TEXT_TONE[tone];

  return {
    kind: "now",
    label: input.statusLabel,
    status: input.status,
    tone,
    figure: <span className={figureTone}>{input.statusValue.split(" ")[0]}</span>,
    compactFigure: <span className={figureTone}>{input.compactStatusValue}</span>,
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
/**
 * A node that gives way at today's traffic. Its figure is the one figure in the row that takes a
 * colour, the tone of the status that the node is in now, because the failure is already here.
 */
const buildNoHeadroomCell = (
  status: NodeStatus,
  causeStatus: NodeStatus,
  detail?: ReactNode,
): HealthCellWords => {
  const caption = formatHeadroomCause(causeStatus);
  const { figure, spokenFigure } = formatAtMostBase(BASE_FACTOR);
  const tone = STATUS_COLOUR[status];
  const figureTone = QUIET_STATUSES.includes(status) ? undefined : TEXT_TONE[tone];
  const name = `Headroom ${spokenFigure}`;
  return {
    kind: "headroom",
    label: "Headroom",
    tone,
    figure: <span className={figureTone}>{figure}</span>,
    compactFigure: <span className={figureTone}>{figure}</span>,
    caption,
    name: caption ? `${name}, ${caption}` : name,
    detail,
  };
};

/** Whether a cell is at work, and whether the wait has lasted long enough to show the sweep. */
interface CellWait {
  isWaiting: boolean;
  isShown: boolean;
}

function useHeadroomCell(nodeId: string, status: NodeStatus, wait: CellWait): HealthCellWords {
  const headroom = useHeadroom();
  const readBreakingPoint = useBreakingPointReader();
  const point = headroom.points?.find((candidate) => candidate.nodeId === nodeId);
  const reading = point && readBreakingPoint(point);
  const range = headroom.nodeRanges.get(nodeId) ?? NO_SOLVES_YET;

  const buildSettled = (): SettledHeadroomCell => {
    const base = { kind: "headroom" as const, label: "Headroom" };

    if (!point) {
      const { figure, spokenFigure } = formatPastCeiling(CEILING_FACTOR);
      return {
        cell: {
          ...base,
          tone: STATUS_COLOUR.healthy,
          figure,
          compactFigure: figure,
          caption: NO_FAILURES,
          name: `Headroom ${spokenFigure}, ${NO_FAILURES}`,
          detail: <p className="text-muted-foreground">{`Holds at ${CEILING}`}</p>,
        },
        limit: undefined,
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
        cell: buildNoHeadroomCell(status, point.status, detail),
        limit: reading?.detail,
        failsToday: true,
      };
    }

    const figure = formatFactor(point.atTrafficFactor);
    const caption = formatHeadroomCause(point.status);
    const holds =
      range.lowerFactor > 0 && `Holds at ${formatFactor(range.lowerFactor)}, not at ${figure}`;

    return {
      cell: {
        ...base,
        tone,
        figure,
        compactFigure: figure,
        caption,
        name: caption ? `Headroom ${figure}, ${caption}` : `Headroom ${figure}`,
        detail: (
          <>
            {reading && <p className="text-muted-foreground">{reading.detail}</p>}
            {holds && <p className="text-muted-foreground">{holds}</p>}
            {reachingTraffic}
          </>
        ),
      },
      limit: reading?.detail,
      failsToday: false,
    };
  };

  const [held, setHeld] = useState<SettledHeadroomCell | undefined>(undefined);
  const settledNow = headroom.isRunning ? undefined : buildSettled();
  const isHeldStale =
    !wait.isWaiting &&
    settledNow !== undefined &&
    (held?.cell.name !== settledNow.cell.name || held.limit !== settledNow.limit);
  if (isHeldStale) setHeld(settledNow);

  // A held "No headroom" beside a quiet status says two things at once, so the wait shows at once.
  const isHeldContradicted =
    wait.isWaiting && held?.failsToday === true && QUIET_STATUSES.includes(status);

  if (wait.isShown || isHeldContradicted) {
    return {
      kind: "headroom",
      label: "Headroom",
      tone: STATUS_COLOUR.idle,
      figure: <WorkingSweep size="full" />,
      isFigureWide: true,
      compactFigure: <WorkingSweep size="compact" />,
      caption: undefined,
      name: `Headroom: ${TRYING_WORDS}`,
      announcement: "Updating headroom",
    };
  }

  const shown = wait.isWaiting ? held : (settledNow ?? held);
  if (!shown) {
    return {
      kind: "headroom",
      label: "Headroom",
      tone: STATUS_COLOUR.idle,
      figure: undefined,
      compactFigure: undefined,
      caption: undefined,
      name: "Headroom",
    };
  }

  return { ...shown.cell, announcement: shown.cell.name };
}

function useBlastRadiusCell(
  nodeId: string,
  work: BlastRadiusWork,
  wait: CellWait,
): HealthCellWords {
  const { design } = useSolveInput();
  const [heldComparison, setHeldComparison] = useState<SolveComparison | undefined>(undefined);
  const isNewAnswerShown =
    !wait.isWaiting && work.kind === "answered" && work.comparison !== heldComparison;
  if (isNewAnswerShown) setHeldComparison(work.comparison);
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
  const comparison = wait.isShown
    ? undefined
    : wait.isWaiting || work.kind !== "answered"
      ? heldComparison
      : work.comparison;

  if (!comparison) {
    return {
      ...base,
      tone: STATUS_COLOUR.idle,
      figure: wait.isShown && <WorkingSweep size="full" />,
      isFigureWide: true,
      compactFigure: wait.isShown && <WorkingSweep size="compact" />,
      caption: undefined,
      name: "If this dies: checking what breaks",
      announcement: wait.isShown ? "Checking what breaks" : undefined,
    };
  }

  const taken = findTakenWithIt(comparison, nodeId);
  if (taken.length === 0) {
    const name = "If this dies, nothing else goes down";
    return {
      ...base,
      tone: STATUS_COLOUR.idle,
      figure: (
        <span className="truncate text-xs text-muted-foreground-subtle">
          Nothing else goes down
        </span>
      ),
      isFigureWide: true,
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

/**
 * When each cell is at work (ADR-053). An edit, and the first load, start the ladder and the blast
 * radius of one design together, and both cells wait until the ladder settles and the blast radius
 * answers, so the two answers appear together. A selection or the traffic slider runs the blast
 * radius alone, and the Headroom cell keeps its figure.
 */
function useCellWaits(work: BlastRadiusWork): { headroomWait: CellWait; diesWait: CellWait } {
  const headroom = useHeadroom();
  const [pair, setPair] = useState<{ ladderKey: string; isReleased: boolean } | undefined>(
    undefined,
  );

  const ladderKey = work.kind === "none" ? undefined : work.ladderKey;
  const isPairStarted =
    ladderKey !== undefined &&
    headroom.isRunning &&
    ladderKey === headroom.inputKey &&
    pair?.ladderKey !== ladderKey;
  if (isPairStarted) setPair({ ladderKey, isReleased: false });

  const isBothAnswered = !headroom.isRunning && work.kind === "answered";
  const isPairOpen = isPairStarted || (pair?.ladderKey === ladderKey && pair?.isReleased === false);
  const isPairReleased = isPairOpen && isBothAnswered && ladderKey !== undefined;
  if (isPairReleased) setPair({ ladderKey, isReleased: true });

  const isPairWaiting = isPairOpen && !isBothAnswered;
  const isHeadroomWaiting = headroom.isRunning || isPairWaiting;
  const isDiesWaiting = work.kind === "working" || isPairWaiting;

  return {
    headroomWait: {
      isWaiting: isHeadroomWaiting,
      isShown: useDelayedFlag(isHeadroomWaiting, WORKING_DELAY_MS),
    },
    diesWait: {
      isWaiting: isDiesWaiting,
      isShown: useDelayedFlag(isDiesWaiting, WORKING_DELAY_MS),
    },
  };
}

/** The words of the three cells of a node's health card. */
export function useHealthCells(input: HealthCellsInput): HealthCells {
  const { headroomWait, diesWait } = useCellWaits(input.blastRadius);
  const headroom = useHeadroomCell(input.nodeId, input.status, headroomWait);
  const dies = useBlastRadiusCell(input.nodeId, input.blastRadius, diesWait);

  return { cells: [buildNowCell(input), headroom, dies] };
}
