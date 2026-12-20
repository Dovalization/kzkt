"use client";

import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatFactor } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { recoverySentence } from "./headroom";
import { buildPinGroups } from "./headroom-pin-groups";
import { STATUS_VERB } from "./inspector/status";
import { useInteractionStore } from "./interaction-provider";
import { nodeLabel } from "./node-label";
import { components } from "./registry";
import { useSolveInput } from "./solution-provider";

import type { BreakingPoint } from "kzkt/simulation/traffic-sweep";

interface HeadroomPinsProps {
  points: readonly BreakingPoint[];
  /** Absent until the ladder has answered. Empty means nothing gives way up to `max`. */
  isAnswered: boolean;
  recoversUpTo: number | undefined;
  /** The slider's own maximum, so a pin lands where the thumb would. */
  max: number;
}

interface PinGroupProps {
  group: readonly BreakingPoint[];
  max: number;
}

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
export function HeadroomPins({ points, isAnswered, recoversUpTo, max }: HeadroomPinsProps) {
  const interaction = useInteractionStore();
  const groups = buildPinGroups(points);
  const hasNoBreakingPoint = isAnswered && points.length === 0;
  const recoveryLabel = recoversUpTo === undefined ? undefined : recoverySentence(recoversUpTo);

  return (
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

      {groups.map((group) => {
        const groupKey = group.map((point) => point.nodeId).join();

        return <PinGroup key={groupKey} group={group} max={max} />;
      })}

      {hasNoBreakingPoint && (
        <button
          type="button"
          aria-label={`Holds to ${formatFactor(max)}`}
          title={`Holds to ${formatFactor(max)}`}
          style={{ left: toTrackPosition(max, max) }}
          onClick={() => {
            interaction.getState().setTrafficFactor(max);
          }}
          className="pointer-events-auto absolute top-1/2 h-5 w-4 -translate-x-1/2 -translate-y-1/2 cursor-pointer focus-ring"
        >
          <span
            aria-hidden
            className="absolute top-1/2 left-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted-foreground"
          />
        </button>
      )}
    </div>
  );
}

/**
 * The pins of one run, under one hit area. Two pins a few pixels apart would otherwise lie one on
 * the other and the nearer would never be reachable, so the run is one button that spans from its
 * first pin to its last, and a press on it goes to the first factor.
 *
 * The marks are drawn in container units: a percentage inside the button would be of the button.
 */
function PinGroup({ group, max }: PinGroupProps) {
  const interaction = useInteractionStore();
  const { design } = useSolveInput();
  const [first] = group;
  const last = group.at(-1);
  if (first === undefined || last === undefined) return null;

  const firstFactor = first.atTrafficFactor;
  const spanPercent = ((last.atTrafficFactor - firstFactor) / max) * 100;
  const label = group
    .map((point) => {
      const named = nodeLabel(point.nodeId, design, components);
      return `${formatFactor(point.atTrafficFactor)}, where ${named} ${STATUS_VERB[point.status]}`;
    })
    .join("; ");

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      style={{
        left: `calc(${toTrackPosition(firstFactor, max)} - 0.5rem)`,
        width: `calc(${spanPercent.toString()}% + 1rem)`,
      }}
      onClick={() => {
        interaction.getState().setTrafficFactor(firstFactor);
      }}
      className="group pointer-events-auto absolute top-1/2 h-8 -translate-y-1/2 cursor-pointer focus-ring"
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
          <span className="absolute top-1/2 -mt-2.5 -ml-px h-3.5 w-0.5 rounded-full bg-current group-hover:-ml-[1.5px] group-hover:h-[18px] group-hover:w-[3px] group-focus-visible:-ml-[1.5px] group-focus-visible:h-[18px] group-focus-visible:w-[3px]" />
        </span>
      ))}
    </button>
  );
}
