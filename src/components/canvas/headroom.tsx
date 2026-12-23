"use client";

import { useMemo, useState } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import { type BreakingPoint, TRAFFIC_LADDER } from "kzkt/simulation/traffic-sweep";
import { toWriteRequestClassIds } from "kzkt/simulation/workload";
import { ChevronRight, Lightbulb } from "lucide-react";

import { InfoHint } from "@/components/ui/info-hint";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { BACKGROUND_TONE, BORDER_TONE, STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatFactor, formatRps, formatUtilisation } from "@/shared/lib/format";
import { prefersReducedMotion } from "@/shared/lib/motion";
import { cn } from "@/shared/utils/cn";

import { HeadroomLine } from "./headroom-line";
import { type Headroom } from "./headroom-provider";
import { failsAtBaseTraffic } from "./headroom-range-words";
import { formatUtilisationReading, STATUS_VERB } from "./inspector/status";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components } from "./registry";
import { useSolution, useSolveInput } from "./solution-provider";
import { SubjectLink } from "./subject-link";
import { findWriteLimitNote } from "./write-limit";

import type { WriteLimitLine, WriteLimitNote } from "./write-limit";

/**
 * How much more traffic this design has in it, and what runs out first.
 *
 * **It lives on the traffic control because it is a fact about the slider.** `TRAFFIC_LADDER` tops out
 * at exactly the slider's own maximum, so a breaking point is a POSITION on the control, and dragging
 * to it is how the claim gets checked.
 *
 * **Still behind an ask.** The button is not a performance gate. It is the pull half of ADR-033: the
 * rules push what they noticed, and headroom answers when asked. `BlastRadius` no longer waits for a
 * click (ADR-052).
 */

/**
 * How long the sweep takes, and how long it sits at the top before returning.
 *
 * A duration for READING a board, not for animating a widget: the first pass at
 * this stepped the nine rungs at 260ms each and the thing being demonstrated
 * was over before it registered. A node changing colour needs long enough to
 * find on the board and see what it became.
 */
const SWEEP_MS = 5000;
const SWEEP_HOLD_MS = 900;

/** The panel is 384 px wide and the track 352 px. */
const TRACK_WIDTH_PX = 352;

/** One character of the `text-xs` monospace label. */
const TICK_LABEL_CHARACTER_WIDTH_PX = 7.2;

/** The clear space that stays between two neighbouring labels. */
const TICK_LABEL_GAP_PX = 8;

const getTickLabelWidthPx = (factor: number): number =>
  formatFactor(factor).length * TICK_LABEL_CHARACTER_WIDTH_PX;

/**
 * The multipliers whose tick shows a label, from left to right. A label that would come within
 * a gap of the last one shown does not show, and two ticks at one multiplier share one label (A78).
 * The distance is in pixels and uses the width of both labels, so "6.75×" needs more room than "2×".
 */
export const shownTickLabels = (factors: readonly number[], max: number): number[] =>
  [...new Set(factors)]
    .sort((left, right) => left - right)
    .reduce<number[]>((shown, factor) => {
      const last = shown.at(-1);
      if (last === undefined) return [factor];
      const distancePx = ((factor - last) / max) * TRACK_WIDTH_PX;
      const neededPx =
        (getTickLabelWidthPx(last) + getTickLabelWidthPx(factor)) / 2 + TICK_LABEL_GAP_PX;
      return distancePx >= neededPx ? [...shown, factor] : shown;
    }, []);

interface WriteLimitLeverProps {
  line: WriteLimitLine;
}

interface HeadroomPanelProps {
  headroom: Headroom;
}

interface HeadroomBarProps {
  nodeId: string;
  /** The node's display name, which the row's button reads out with the detail and the value. */
  label: string;
  detail: string;
  /** Where on the ladder it gives way, as a share of the ladder's top rung. */
  fraction: number;
  tone: (typeof STATUS_COLOUR)[keyof typeof STATUS_COLOUR];
  value: string;
  /** A node that never gives way — drawn as the ground the others read against. */
  isQuiet?: boolean;
  /** Moves the traffic slider to where the row gives way (A78). Absent on a row that holds. */
  onSelect?: () => void;
  /** What does not move this break, in the row's own words. */
  note?: WriteLimitNote | undefined;
}

/**
 * The sweep itself, ungated.
 *
 * Split out of `useHeadroom` so the transport can draw the same marks while a
 * sweep runs without owning an ask of its own — by then somebody has asked, and
 * a second `hasAsked` in a second component would answer "no" to a question
 * already answered.
 */

/**
 * What a node does at its breaking point. A shed and a rate limit name their limit, because each
 * limit is the node's own (A79): the shed threshold the component's, the rate limit the design's.
 */
const describeBreakingPoint = (
  point: BreakingPoint,
  shedAbove: number | undefined,
  /** A stated limit above zero, for all traffic. */
  rateLimitRps: number | undefined,
): string => {
  if (point.status === "limited" && rateLimitRps !== undefined) {
    const ofTheLimit = formatUtilisation(point.offeredRps / rateLimitRps);
    return `refuses above its rate limit of ${formatRps(rateLimitRps)} rps · ${ofTheLimit} of the limit`;
  }
  const utilisation = formatUtilisationReading(point.utilisation, shedAbove);
  const reached = formatUtilisation(point.utilisation, shedAbove);
  if (point.status === "shedding" && shedAbove !== undefined) {
    return `starts shedding above ${formatUtilisation(shedAbove)} utilisation, at ${reached}`;
  }
  if (point.status === "saturated") {
    return `saturates from ${formatUtilisation(1)} utilisation, at ${reached}`;
  }

  return `${STATUS_VERB[point.status]} · ${utilisation}`;
};

/** The limit a node reaches first, as a row's value and as words under the node's name. */
const describeFirstLimit = (
  point: BreakingPoint,
  shedAbove: number | undefined,
  rateLimitRps: number | undefined,
): { firstLimit: string; cause: string } => {
  if (point.status === "limited" && rateLimitRps !== undefined) {
    const rate = `${formatRps(rateLimitRps)} rps`;
    return { firstLimit: "Rate limit", cause: `refuses above ${rate}` };
  }
  if (point.status === "shedding" && shedAbove !== undefined) {
    const threshold = formatUtilisation(shedAbove);
    return { firstLimit: `Refuses above ${threshold}`, cause: `refuses above ${threshold}` };
  }
  if (point.status === "queueing") {
    return { firstLimit: "Concurrency limit", cause: "pool exhausted" };
  }
  if (point.status === "down") return { firstLimit: "No replicas", cause: "no replicas running" };

  return { firstLimit: "Capacity", cause: "capacity reached" };
};

/**
 * Walk the traffic up and let the board be the readout.
 *
 * Quantised to the slider's own step, so the sweep asks for exactly the values a drag would and
 * nothing downstream sees traffic it could not already have been handed. Reduced motion gets the
 * destination rather than the journey — straight to the first rung that breaks, which is what the
 * animation exists to show.
 */
export function useSweepPlay(
  points: readonly BreakingPoint[] | undefined,
  sliderStep: number,
): { play: () => void; isSweeping: boolean } {
  const interaction = useInteractionStore();
  const isSweeping = useInteraction((state) => state.sweep !== undefined);
  const ceiling = TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 1;

  const play = (): void => {
    if (prefersReducedMotion()) {
      interaction.getState().setTrafficFactor(points?.[0]?.atTrafficFactor ?? 1);
      return;
    }

    interaction.getState().sweepTraffic({
      fromTrafficFactor: TRAFFIC_LADDER[0] ?? 1,
      toTrafficFactor: ceiling,
      durationMs: SWEEP_MS,
      trafficFactorStep: sliderStep,
      holdMs: SWEEP_HOLD_MS,
      loop: false,
    });
  };

  return { play, isSweeping };
}

export interface BreakingPointReading {
  label: string;
  /** Why it gives way there, in the words of the row in Details. */
  detail: string;
  /** The limit it reaches first, as the value of a row. */
  firstLimit: string;
  /** The same as words under the node's name, where a run of pins holds more than one. */
  cause: string;
  utilisationText: string;
  /** What moves the break, for a store whose writes are the limit. */
  note: WriteLimitNote | undefined;
}

/**
 * How a breaking point reads: the node's name, the reason it gives way and what moves it. One
 * reading for the rows of Details and for the panel of a pin, so the two cannot say different things.
 */
export function useBreakingPointReader(): (point: BreakingPoint) => BreakingPointReading {
  const { design, workload } = useSolveInput();
  const solution = useSolution();
  const writeRequestClassIds = useMemo(() => toWriteRequestClassIds(workload), [workload]);

  return (point) => {
    const node = design.nodes.find((candidate) => candidate.id === point.nodeId);
    const shedAbove = components.get(node?.componentId ?? "")?.baseline.shedAbove;
    const rateLimitRps =
      typeof node?.rateLimitRps === "number" && node.rateLimitRps > 0
        ? node.rateLimitRps
        : undefined;

    return {
      label: getNodeDisplayName(point.nodeId, design, components),
      detail: describeBreakingPoint(point, shedAbove, rateLimitRps),
      ...describeFirstLimit(point, shedAbove, rateLimitRps),
      utilisationText: formatUtilisation(point.utilisation, shedAbove),
      note: findWriteLimitNote(point.nodeId, design, solution, writeRequestClassIds, components),
    };
  };
}

interface HeadroomMarksProps {
  points: readonly BreakingPoint[];
  recoversUpTo: number | undefined;
  /** The slider's own maximum, so a mark lands where the thumb would. */
  max: number;
}

/**
 * The breaking points as ticks on the track, in the slider's own coordinates.
 *
 * Buttons rather than decorations: a mark you can press takes the slider to the
 * rung it names, which is what turns the answer into something checkable rather
 * than something asserted. Absolutely positioned over the track, so the range
 * input keeps its own behaviour and nothing here has to reimplement dragging.
 */
export function HeadroomMarks({ points, recoversUpTo, max }: HeadroomMarksProps) {
  const interaction = useInteractionStore();
  const { design } = useSolveInput();
  const recoveryLabel = recoversUpTo === undefined ? undefined : recoverySentence(recoversUpTo);
  const recoveryFactors = recoversUpTo !== undefined && recoversUpTo > 0 ? [recoversUpTo] : [];
  const tickLabels = shownTickLabels(
    [...points.map((point) => point.atTrafficFactor), ...recoveryFactors],
    max,
  );

  return (
    <div className="pointer-events-none absolute inset-0">
      {tickLabels.map((factor) => (
        <span
          key={factor}
          aria-hidden="true"
          style={{ left: `${((factor / max) * 100).toString()}%` }}
          className="absolute top-full mt-1 -translate-x-1/2 font-mono text-xs text-muted-foreground"
        >
          {formatFactor(factor)}
        </span>
      ))}
      {recoversUpTo !== undefined && recoversUpTo > 0 && (
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={recoveryLabel}
                style={{ left: `${((recoversUpTo / max) * 100).toString()}%` }}
                onClick={() => {
                  interaction.getState().setTrafficFactor(recoversUpTo);
                }}
                className={cn(
                  "pointer-events-auto absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full border focus-ring",
                  BORDER_TONE.warning,
                )}
              />
            }
          />
          <TooltipContent variant="note">{recoveryLabel}</TooltipContent>
        </Tooltip>
      )}
      {points.map((point) => {
        const tone = STATUS_COLOUR[point.status];
        const named = getNodeDisplayName(point.nodeId, design, components);
        const label = `${formatFactor(point.atTrafficFactor)}, where ${named} ${STATUS_VERB[point.status]}`;

        return (
          <button
            key={point.nodeId}
            type="button"
            aria-label={label}
            title={label}
            style={{ left: `${((point.atTrafficFactor / max) * 100).toString()}%` }}
            onClick={() => {
              interaction.getState().setTrafficFactor(point.atTrafficFactor);
            }}
            className={cn(
              "pointer-events-auto absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full focus-ring",
              BACKGROUND_TONE[tone],
            )}
          />
        );
      })}
    </div>
  );
}

/**
 * The ask, the ordering, and the control that plays it.
 *
 * **Nodes that never give way are listed here**, which the answer itself still
 * omits — `breakingPoints` returns only what breaks, on the argument that
 * "padding it with everything that does not break would bury the one line worth
 * reading". That reasoning was about a LIST, and this is not one: a full quiet
 * bar is the background the short bright ones read against, so the ordering
 * survives and "four of your seven never move" stops being invisible. The
 * engine is unchanged; only the drawing is.
 */
export function HeadroomPanel({ headroom }: HeadroomPanelProps) {
  const { design, workload } = useSolveInput();
  const solution = useSolution();
  const readBreakingPoint = useBreakingPointReader();
  const interaction = useInteractionStore();
  const [isHoldingOpen, setHoldingOpen] = useState(false);
  const { points, recoversUpTo, isRunning, designRange } = headroom;
  const ceiling = TRAFFIC_LADDER[TRAFFIC_LADDER.length - 1] ?? 1;
  const firstPoint = points?.[0];
  const recovery = recoversUpTo === undefined ? undefined : recoverySentence(recoversUpTo);
  const statusNow = firstPoint && solution.nodes[firstPoint.nodeId]?.status;
  const tone = failsAtBaseTraffic(designRange) && statusNow ? STATUS_COLOUR[statusNow] : undefined;
  // Over the list of nodes, the line says its figure again. It stays for a screen reader, which it
  // tells that the answer changed, and on screen while it has more than the figure to say.
  const isRepeat = points !== undefined && !isRunning && recovery === undefined;
  const headroomLine = (
    <HeadroomLine
      range={designRange}
      isRunning={isRunning}
      settledReason={recovery}
      tone={tone}
      className={cn(isRepeat && "sr-only min-h-0")}
    />
  );

  if (points === undefined) return headroomLine;

  const broken = new Set(points.map((point) => point.nodeId));

  // A client is a source, never a bottleneck — its own caveat says so — so
  // listing one as holding is a row that could never have said anything else.
  const holding = design.nodes.filter(
    (node) => !broken.has(node.id) && components.get(node.componentId)?.archetype !== "client",
  );

  const hasFixedRateClass = workload.requestClasses.some(
    (requestClass) => "rps" in requestClass.traffic,
  );
  const fixedRateNote = hasFixedRateClass
    ? "Only user traffic grows. Requests at a fixed rate stay the same."
    : undefined;
  const stormAssumption =
    recovery === undefined
      ? undefined
      : "The storm figure assumes clients that keep sending without waiting for a response.";
  const footnote = [fixedRateNote, stormAssumption].filter(Boolean).join(" ");
  const holdingCount = String(holding.length);
  const holdingNoun = holding.length === 1 ? "node" : "nodes";
  const otherWord = points.length === 0 ? "" : "other ";
  const holdingName = `${holdingCount} ${otherWord}${holdingNoun}`;
  const ceilingText = formatFactor(ceiling);
  const hasHolding = holding.length > 0;
  const toggleHolding = () => {
    setHoldingOpen(!isHoldingOpen);
  };

  return (
    <div className="flex flex-col gap-3">
      {headroomLine}

      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold text-foreground">Headroom by node</p>
        {points.map((point) => {
          const { label, detail, note } = readBreakingPoint(point);

          return (
            <HeadroomBar
              key={point.nodeId}
              nodeId={point.nodeId}
              label={label}
              detail={detail}
              fraction={point.atTrafficFactor / ceiling}
              tone={STATUS_COLOUR[point.status]}
              value={formatFactor(point.atTrafficFactor)}
              note={note}
              onSelect={() => {
                interaction.getState().setTrafficFactor(point.atTrafficFactor);
              }}
            />
          );
        })}

        {hasHolding && (
          <button
            type="button"
            aria-expanded={isHoldingOpen}
            onClick={toggleHolding}
            className="focus-ring flex items-center gap-2 rounded-sm text-sm"
          >
            <span className="text-muted-foreground">{holdingName}</span>
            <span className="ml-auto text-foreground">no limit up to {ceilingText}</span>
            <ChevronRight
              aria-hidden
              className={cn("size-3.5 text-muted-foreground", isHoldingOpen && "rotate-90")}
            />
          </button>
        )}
        {isHoldingOpen &&
          holding.map((node) => (
            <HeadroomBar
              key={node.id}
              nodeId={node.id}
              label={getNodeDisplayName(node.id, design, components)}
              detail="holds"
              fraction={1}
              tone={STATUS_COLOUR.healthy}
              value={`${ceilingText}+`}
              isQuiet
            />
          ))}
      </div>

      {footnote !== "" && (
        <p className="-mx-4 -mb-4 flex items-start gap-2 bg-muted px-4 py-2 text-xs text-muted-foreground">
          <Lightbulb aria-hidden className="mt-px size-3.5 shrink-0" />
          {footnote}
        </p>
      )}
    </div>
  );
}

function HeadroomBar({
  nodeId,
  label,
  detail,
  fraction,
  tone,
  value,
  isQuiet = false,
  onSelect,
  note,
}: HeadroomBarProps) {
  const content = (
    <>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span
          className={cn(
            "flex min-w-0 flex-wrap gap-x-1",
            isQuiet ? "text-muted-foreground" : "text-foreground",
          )}
        >
          <SubjectLink
            subject={{ kind: "node", nodeId }}
            className="pointer-events-auto shrink-0"
          />
          <span className="min-w-0 text-muted-foreground-subtle">{detail}</span>
        </span>
        <span
          className={cn(
            "shrink-0 font-mono",
            isQuiet ? "text-muted-foreground-subtle" : TEXT_TONE[tone],
          )}
        >
          {value}
        </span>
      </div>

      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", BACKGROUND_TONE[tone], isQuiet && "opacity-25")}
          style={{ width: `${(Math.min(1, fraction) * 100).toString()}%` }}
        />
      </div>
    </>
  );

  // The name is a link, and a link cannot be inside a button, so the row's button lies under the
  // row with the row's words as its name. The content lets a click through, except on the link.
  const row =
    onSelect === undefined ? (
      <div className="flex flex-col gap-1">{content}</div>
    ) : (
      <div className="relative -mx-1 px-1 py-0.5">
        <button
          type="button"
          aria-label={`${label} ${detail} ${value}`}
          onClick={onSelect}
          className="absolute inset-0 rounded-sm transition-colors outline-none hover:bg-accent/40 focus-ring"
        />
        <div className="pointer-events-none relative flex flex-col gap-1">{content}</div>
      </div>
    );

  // Outside the row's button, because the shards help holds a button of its own.
  return (
    <div className="flex flex-col gap-1">
      {row}
      {note !== undefined && (
        <ul className="flex flex-col gap-1.5 text-xs text-muted-foreground-subtle">
          <li>
            <WriteLimitLever line={note.replicas} />
          </li>
          {note.shards !== undefined && (
            <li>
              <WriteLimitLever line={note.shards} />{" "}
              <InfoHint subject={note.shards.help.label} text={note.shards.help.help} />
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

export function WriteLimitLever({ line }: WriteLimitLeverProps) {
  return (
    <>
      <span className="font-medium text-muted-foreground">{line.lever}</span> {line.effect}
    </>
  );
}

export const recoverySentence = (recoversUpTo: number): string =>
  recoversUpTo > 0
    ? `Recovers from a storm up to ${formatFactor(recoversUpTo)}.`
    : "Does not recover from a storm at any traffic.";
