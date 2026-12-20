"use client";

import { STATUS_COLOUR, TEXT_TONE, type Tone } from "@/shared/lib/colours";
import { cn } from "@/shared/utils/cn";

import { useBreakingPointReader } from "../headroom";
import { useHeadroom } from "../headroom-provider";
import { useHeadroomReading } from "../use-headroom-reading";

import type { HeadroomRange } from "kzkt/simulation/traffic-sweep";

interface StatusHeadroomInput {
  range: HeadroomRange;
  /** A ladder for the design on screen is not finished yet. */
  isRunning: boolean;
  /** Why it gives way there, when that names a limit the status note does not. */
  settledReason: string | undefined;
  /** The tone of the settled figure: the status the node has where it gives way. */
  tone: Tone;
}

interface NodeHeadroomInput {
  nodeId: string;
}

type StatusHeadroomRowProps = StatusHeadroomInput;
type StatusHeadroomFigureProps = StatusHeadroomInput;
type NodeHeadroomRowProps = NodeHeadroomInput;
type NodeHeadroomFigureProps = NodeHeadroomInput;

const NO_SOLVES_YET: HeadroomRange = { lowerFactor: 0, upperFactor: undefined };

/** What a node's headroom rests on: its range, whether a run still narrows it, and its settled reason. */
const useNodeHeadroom = (nodeId: string): StatusHeadroomInput => {
  const headroom = useHeadroom();
  const readBreakingPoint = useBreakingPointReader();
  const point = headroom.points?.find((candidate) => candidate.nodeId === nodeId);
  const reading = point && readBreakingPoint(point);

  return {
    range: headroom.nodeRanges.get(nodeId) ?? NO_SOLVES_YET,
    isRunning: headroom.isRunning,
    settledReason: reading && !reading.repeatsStatusNote ? reading.detail : undefined,
    tone: point ? STATUS_COLOUR[point.status] : STATUS_COLOUR.healthy,
  };
};

/**
 * Headroom as a row of the status block, in the grid of the readings. While a run narrows it, the
 * figure is the range that the finished solves prove, as text that shimmers, with the proof under
 * it. No old figure shows once the update shows. A screen reader hears "Updating headroom" once at
 * the start of a run, and the settled row at the end.
 */
export function StatusHeadroomRow({
  range,
  isRunning,
  settledReason,
  tone,
}: StatusHeadroomRowProps) {
  const { isUpdateShown, updating, settled } = useHeadroomReading({
    range,
    isRunning,
    settledReason,
  });

  return (
    <div role="group" aria-label="Headroom" aria-live="polite" className="flex flex-col gap-1">
      {isUpdateShown && <span className="sr-only">Updating headroom</span>}
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted-foreground">Headroom</span>
        {isUpdateShown && (
          <span aria-hidden="true" className="working-line font-mono text-sm">
            {updating.figure}
          </span>
        )}
        {!isUpdateShown && settled && (
          <span className={cn("font-mono text-sm", TEXT_TONE[tone])}>{settled.figure}</span>
        )}
      </div>
      {isUpdateShown && (
        <p aria-hidden="true" className="working-line text-right text-xs">
          {updating.reason}
        </p>
      )}
      {!isUpdateShown && settled?.reason && (
        <p className="text-right text-xs text-muted-foreground-subtle">{settled.reason}</p>
      )}
    </div>
  );
}

/** The factor after the status figure in the compact header, in its tone. It shimmers while a run narrows it. */
export function StatusHeadroomFigure({
  range,
  isRunning,
  settledReason,
  tone,
}: StatusHeadroomFigureProps) {
  const { isUpdateShown, updating, settled } = useHeadroomReading({
    range,
    isRunning,
    settledReason,
  });
  if (!isUpdateShown && !settled) return null;

  return (
    <span aria-live="polite" className="flex items-baseline gap-1.5">
      <span aria-hidden="true" className="text-sm text-muted-foreground-subtle">
        ·
      </span>
      {isUpdateShown && <span className="sr-only">Updating headroom</span>}
      {isUpdateShown && (
        <span aria-hidden="true" className="working-line font-mono text-sm">
          {updating.figure}
        </span>
      )}
      {!isUpdateShown && settled && (
        <span className={cn("font-mono text-sm", TEXT_TONE[tone])}>{settled.figure}</span>
      )}
    </span>
  );
}

export function NodeHeadroomRow({ nodeId }: NodeHeadroomRowProps) {
  return <StatusHeadroomRow {...useNodeHeadroom(nodeId)} />;
}

export function NodeHeadroomFigure({ nodeId }: NodeHeadroomFigureProps) {
  return <StatusHeadroomFigure {...useNodeHeadroom(nodeId)} />;
}
