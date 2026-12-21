"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useDelayedFlag } from "@/components/ui/use-delayed-flag";
import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatFactor } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { recoverySentence, useBreakingPointReader, WriteLimitLever } from "./headroom";
import { buildPinGroups, buildPinTag } from "./headroom-pin-groups";
import { formatPastCeiling, type HeadroomBand } from "./headroom-range-words";
import { HoverPanel } from "./hover-panel";
import { STATUS_VERB } from "./inspector/status";
import { useInteractionStore } from "./interaction-provider";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

interface HeadroomPinsProps {
  points: readonly BreakingPoint[];
  /** Absent until the ladder has answered. Empty means nothing gives way up to `max`. */
  isAnswered: boolean;
  recoversUpTo: number | undefined;
  /** What a running ladder still leaves open. Absent when it is not running. */
  band: HeadroomBand | undefined;
  /** The slider's own maximum, so a pin lands where the thumb would. */
  max: number;
}

interface PinGroupProps {
  group: readonly BreakingPoint[];
  /** The pin of the headroom lands as a run ends: it brightens once. Not when the track opens on an answer. */
  isLanding: boolean;
  max: number;
}

interface HeadroomBandProps {
  band: HeadroomBand;
  max: number;
}

/** An update shows only after this long, so a quick one never flickers. */
const BAND_DELAY_MS = 150;

/** The labelled multiples of the scale, on their true places on the linear track. */
const SCALE_FACTORS = [0, 1, 2, 4, 8, 16] as const;

const toTrackPosition = (factor: number, max: number): string =>
  `${((factor / max) * 100).toString()}%`;

/**
 * The scale under the track and the breaking points on it, in the slider's own coordinates.
 *
 * A pin always means that something gives way there. When the ladder has answered and nothing
 * gives way up to the top of the track, the top of the track carries a cap instead, which is not
 * a pin: it states that the design holds to there.
 *
 * Absolutely positioned over the track, so the range input keeps its own behaviour and nothing
 * here reimplements dragging.
 */
export function HeadroomPins({ points, isAnswered, recoversUpTo, band, max }: HeadroomPinsProps) {
  const interaction = useInteractionStore();
  const [hasSeenRun, setHasSeenRun] = useState(!isAnswered);
  if (!isAnswered && !hasSeenRun) setHasSeenRun(true);
  const groups = buildPinGroups(points);
  const hasNoBreakingPoint = isAnswered && points.length === 0;
  const recoveryLabel = recoversUpTo === undefined ? undefined : recoverySentence(recoversUpTo);

  return (
    <TooltipProvider>
      <div className="@container pointer-events-none absolute inset-0">
        {SCALE_FACTORS.map((factor) => (
          <span
            key={factor}
            aria-hidden="true"
            style={{ left: toTrackPosition(factor, max) }}
            className={cn(
              "absolute top-full mt-1.5 -translate-x-1/2 font-mono text-2xs text-muted-foreground-subtle",
              hasNoBreakingPoint && factor === max && "font-semibold text-muted-foreground",
            )}
          >
            {factor === 0 ? "0" : formatFactor(factor)}
          </span>
        ))}

        {recoversUpTo !== undefined && recoversUpTo > 0 && (
          <button
            type="button"
            aria-label={recoveryLabel}
            title={recoveryLabel}
            style={{ left: toTrackPosition(recoversUpTo, max) }}
            onClick={() => {
              interaction.getState().setTrafficFactor(recoversUpTo);
            }}
            className="pointer-events-auto absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border border-warning focus-ring"
          />
        )}

        {band && <HeadroomBand band={band} max={max} />}

        {groups.map((group, index) => {
          const groupKey = group.map((point) => point.nodeId).join();

          return (
            <PinGroup
              key={groupKey}
              group={group}
              isLanding={hasSeenRun && index === 0}
              max={max}
            />
          );
        })}

        {hasNoBreakingPoint && <CapMark max={max} />}
      </div>
    </TooltipProvider>
  );
}

/**
 * The top of the track, when the design holds to there. Not a pin: a pin always means that
 * something gives way.
 */
function CapMark({ max }: { max: number }) {
  const interaction = useInteractionStore();
  const { figure, spokenFigure } = formatPastCeiling(max);

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={`Headroom ${spokenFigure}`}
            style={{ left: toTrackPosition(max, max) }}
            onClick={() => {
              interaction.getState().setTrafficFactor(max);
            }}
            className="pointer-events-auto absolute top-1/2 h-5 w-4 -translate-x-1/2 -translate-y-1/2 cursor-pointer focus-ring"
          />
        }
      >
        <span
          aria-hidden
          className="absolute top-1/2 left-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted-foreground"
        />
      </TooltipTrigger>
      <HoverPanel
        tone={STATUS_COLOUR.healthy}
        width="chip"
        side="top"
        align="end"
        className="text-xs"
      >
        <span aria-hidden>
          Headroom <span className="font-mono">{figure}</span>
        </span>
      </HoverPanel>
    </Tooltip>
  );
}

/**
 * The pins of one run, under one hit area. Two pins a few pixels apart would otherwise lie one on
 * the other and the nearer would never be reachable, so the run is one button that spans from its
 * first pin to its last.
 *
 * Hover and focus show the quick read, a tag over the pins. A press opens the panel: for each node
 * in the run, why it gives way there and what moves it, and one button that takes the slider to
 * the first factor.
 *
 * The marks are drawn in container units: a percentage inside the button would be of the button.
 */
function PinGroup({ group, isLanding, max }: PinGroupProps) {
  const interaction = useInteractionStore();
  const readBreakingPoint = useBreakingPointReader();
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [first] = group;
  const last = group.at(-1);
  if (first === undefined || last === undefined) return null;

  const firstFactor = first.atTrafficFactor;
  const spanPercent = ((last.atTrafficFactor - firstFactor) / max) * 100;
  const tone = STATUS_COLOUR[first.status];
  const label = group
    .map((point) => {
      const { label: named } = readBreakingPoint(point);
      return `${formatFactor(point.atTrafficFactor)}, where ${named} ${STATUS_VERB[point.status]}`;
    })
    .join("; ");
  const tag = buildPinTag(group, (point) => readBreakingPoint(point).label);
  const moveLabel = `Move the slider to ${formatFactor(firstFactor)}`;

  const handleMove = (): void => {
    interaction.getState().setTrafficFactor(firstFactor);
    setIsPanelOpen(false);
  };

  return (
    <Popover open={isPanelOpen} onOpenChange={setIsPanelOpen}>
      <Tooltip disabled={isPanelOpen}>
        <TooltipTrigger
          render={
            <PopoverTrigger
              render={
                <button
                  type="button"
                  aria-label={label}
                  style={{
                    left: `calc(${toTrackPosition(firstFactor, max)} - 0.5rem)`,
                    width: `calc(${spanPercent.toString()}% + 1rem)`,
                  }}
                  className="group pointer-events-auto absolute top-1/2 h-8 -translate-y-1/2 cursor-pointer focus-ring"
                />
              }
            />
          }
        >
          {group.map((point) => (
            <span
              key={point.nodeId}
              aria-hidden
              style={{
                left: `calc(0.5rem + ${(((point.atTrafficFactor - firstFactor) / max) * 100).toString()}cqw)`,
              }}
              className={cn("absolute inset-y-0 w-0", TEXT_TONE[STATUS_COLOUR[point.status]])}
            >
              <span className="absolute top-1/2 -mt-4 -ml-1 border-x-4 border-t-[6px] border-x-transparent border-t-current" />
              <span
                className={cn(
                  "absolute top-1/2 -mt-2.5 -ml-px h-3.5 w-0.5 rounded-full bg-current group-hover:-ml-[1.5px] group-hover:h-[18px] group-hover:w-[3px] group-focus-visible:-ml-[1.5px] group-focus-visible:h-[18px] group-focus-visible:w-[3px]",
                  isLanding && "headroom-pin-landing",
                )}
              />
            </span>
          ))}
        </TooltipTrigger>
        <HoverPanel tone={tone} width="chip" side="top" className={cn("text-xs", TEXT_TONE[tone])}>
          {tag}
        </HoverPanel>
      </Tooltip>

      <PopoverContent
        aria-label={`Headroom ${formatFactor(firstFactor)}`}
        align="start"
        className="w-80 gap-3 p-3"
      >
        {group.map((point, index) => {
          const { label: named, detail, note } = readBreakingPoint(point);

          return (
            <div key={point.nodeId} className="flex flex-col gap-3">
              {index > 0 && <hr className="border-border" />}
              <div className="flex flex-col gap-1">
                <div className="flex items-baseline gap-2">
                  <span className={cn("font-mono", TEXT_TONE[STATUS_COLOUR[point.status]])}>
                    {formatFactor(point.atTrafficFactor)}
                  </span>
                  <span className="font-medium">{named}</span>
                </div>
                <p className="text-muted-foreground">{detail}</p>
                {note !== undefined && (
                  <ul className="flex flex-col gap-1 text-xs text-muted-foreground-subtle">
                    <li>
                      <WriteLimitLever line={note.replicas} />
                    </li>
                    {note.shards !== undefined && (
                      <li>
                        <WriteLimitLever line={note.shards} />
                      </li>
                    )}
                  </ul>
                )}
              </div>
            </div>
          );
        })}
        <Button variant="outline" size="sm" className="self-start" onClick={handleMove}>
          {moveLabel}
        </Button>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The part of the track that the finished solves of a running ladder still leave open. It narrows
 * as solves finish, and it shows only after a short delay, so a quick run never flashes it.
 */
function HeadroomBand({ band, max }: HeadroomBandProps) {
  const isShown = useDelayedFlag(true, BAND_DELAY_MS);
  const lengthFactor = band.upperFactor - band.lowerFactor;

  return (
    <span
      aria-hidden
      data-slot="headroom-band"
      style={{
        left: toTrackPosition(band.lowerFactor, max),
        width: toTrackPosition(lengthFactor, max),
      }}
      className={cn(
        "headroom-band pointer-events-none absolute top-1/2 h-3 -translate-y-1/2 rounded-[3px]",
        !isShown && "invisible",
      )}
    />
  );
}
