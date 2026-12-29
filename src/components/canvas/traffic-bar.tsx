"use client";

import { carriesItsTraffic } from "kzkt/scenario/objective";
import { formatErrorRateOf, formatLatencyOf } from "kzkt/simulation/figure-format";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { findStormErrors } from "kzkt/simulation/storm-errors";
import { findUnsettledNodes } from "kzkt/simulation/unsettled-nodes";
import { Maximize, Pause, Play, Plus, Timer, X, ZoomIn, ZoomOut } from "lucide-react";

import { ZOOM_STEP_FACTOR } from "@/board/camera";
import { formatNoEndValue } from "@/board/unsettled-nodes";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { Noted } from "@/components/ui/noted";
import { SpokenFigure } from "@/components/ui/spoken-figure";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useKeyNames } from "@/components/ui/use-key-names";
import { capitaliseLabel, formatAnsweredRate, toSpokenFigure } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { ArrangeControl } from "./arrange-control";
import { BoardSettings } from "./board-settings";
import { PALETTE_BUTTON_ATTRIBUTE } from "./component-palette";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { LiveFigure } from "./live-figure";
import { components } from "./registry";
import { requestClassLatencies } from "./request-class-latency";
import { useSolution, useSolveInput } from "./solution-provider";
import { TrafficControl } from "./traffic-control";

import type { ReactNode } from "react";

interface ToolbarButtonProps {
  label: string;
  /** One key cap each, in the order they are pressed. */
  shortcut: readonly string[];
  onClick: () => void;
  children: ReactNode;
  /** A data attribute that names the button, for code that has to find it. */
  attribute?: string;
}

/**
 * What is going in, what is coming out, and what the tool makes of it — left to
 * right, above the board it describes.
 *
 * Only the transport is a bare control; the load's knobs are behind
 * `TrafficControl`, because a row has one line of width and four sliders do not
 * fit in it. What stays out here is the number each one produces.
 *
 * The scenario is NOT here. It is the question the board answers rather than a
 * control or a stat, so it lives over the canvas — see `ScenarioPanel`.
 */

/**
 * What a headline figure says when there is nothing to measure.
 *
 * An em dash rather than a zero, and rather than hiding the row: the user
 * should see that the tool has a p99 to report and has declined to, which is a
 * different statement from a fast system and from a missing feature.
 * `formatCostUnits` already uses it for the same job.
 */
const NOTHING_MEASURED = "—";

/**
 * Where the bar gives up words, as its own width, in the order it gives them up as it narrows. A word
 * that goes is still read aloud: `sr-only` leaves it in the accessibility tree, and `hidden` would take
 * it out. Its slot shrinks with it. The words of a retry storm take room, so the words before them go
 * at a wider bar.
 */
const CALM_WORDS = {
  slowestClass: "@max-[1096px]:sr-only",
  afterTheName: "ml-3.5 @max-[1096px]:ml-0",
  p50: "@max-[905px]:sr-only",
};
const STORM_WORDS = {
  slowestClass: "@max-[1195px]:sr-only",
  afterTheName: "ml-3.5 @max-[1195px]:ml-0",
  p50: "@max-[1004px]:sr-only",
};
const DROP_STORM_WORDS = "@max-[917px]:sr-only";
const DROP_ERRORS_WORD = "@max-[818px]:sr-only";
const CLOSE_GAP_COLUMN = "@max-[777px]:gap-x-2";
const CLOSE_GAP_READINGS = "@max-[777px]:gap-2";

/** A longer request name is cut with a mark, and the note on the readings gives it whole. */
const SLOWEST_NAME_MAX_LENGTH = 16;

const formatSlowestName = (name: string): string =>
  name.length > SLOWEST_NAME_MAX_LENGTH ? `${name.slice(0, SLOWEST_NAME_MAX_LENGTH - 1)}…` : name;

const NO_TRAFFIC_TITLE = "No traffic reaches a server yet";
const ERRORS_TITLE =
  "The share of requests that fail. It includes the base error rate of each component, which a healthy system has too.";

export function TrafficBar() {
  const interaction = useInteractionStore();
  const isAnimating = useInteraction((state) => state.isAnimating);
  const solution = useSolution();
  const { design, workload } = useSolveInput();
  const unsettledNodes = findUnsettledNodes(design.edges, solution.issues);
  const hasNoEndValue = workload.requestClasses.some((requestClass) =>
    unsettledNodes.has(requestClass.entryNodeId),
  );
  const isMeasurable = carriesItsTraffic(design, workload) && !hasNoEndValue;
  const noEndValueTitle = hasNoEndValue
    ? formatNoEndValue(unsettledNodes, design, components)
    : undefined;

  // One type's pair, so the p50 and the p99 describe one path (A28). Named only
  // when a second type could be confused with it, and when something was measured:
  // with every figure at zero the "slowest" is just whichever class comes first.
  const latencies = requestClassLatencies(solution.system, workload);
  const slowest = latencies[0];
  const slowestName = isMeasurable && latencies.length > 1 ? slowest?.label : undefined;
  // Room for the longest name of the design, so that another slowest request moves nothing.
  const longestNameLength = Math.min(
    SLOWEST_NAME_MAX_LENGTH,
    Math.max(0, ...workload.requestClasses.map((requestClass) => requestClass.label.length)),
  );
  const slowestSlot = { width: `${String(longestNameLength)}ch` };
  const { system } = solution;
  const p50Text = isMeasurable && slowest ? formatLatencyOf(system, slowest.p50) : NOTHING_MEASURED;
  const p99Text = isMeasurable && slowest ? formatLatencyOf(system, slowest.p99) : NOTHING_MEASURED;
  const p50Spoken = toSpokenFigure(p50Text);
  const p99Spoken = toSpokenFigure(p99Text);
  const stormErrors = isMeasurable ? findStormErrors(solution) : undefined;
  const beforeStormTitle =
    stormErrors?.beforeStorm && `${stormErrors.beforeStorm} before the storm starts`;
  const errorsTitle = isMeasurable ? (beforeStormTitle ?? ERRORS_TITLE) : noEndValueTitle;
  const words = stormErrors ? STORM_WORDS : CALM_WORDS;
  const hasVisibleErrors = isMeasurable && solution.system.errorRate >= FAILING_ERROR_SHARE;
  const answeredText = formatAnsweredRate(solution.system.errorRate);
  const errorsMeasured = stormErrors?.inStorm ?? formatErrorRateOf(system, system.errorRate);
  const errorsText = isMeasurable ? errorsMeasured : NOTHING_MEASURED;
  const errorsSpoken = toSpokenFigure(errorsText);
  const slowestTitle = slowestName && `The request with the slowest p99 is ${slowestName}.`;
  const answeredTitle =
    hasVisibleErrors &&
    `The p50 and the p99 are of the ${answeredText} of the requests that get a response.`;
  const readingsTitle =
    noEndValueTitle ?? ([slowestTitle, answeredTitle].filter(Boolean).join(" ") || undefined);

  const { setAnimating: setAnimating } = interaction.getState();
  const flowLabel = isAnimating ? "Freeze the flow animation" : "Animate the flow";

  return (
    <header className="traffic-bar @container border-b border-border bg-card">
      <div
        className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2", CLOSE_GAP_COLUMN)}
      >
        {/* Flow, not traffic — the numbers do not change when this is off, so
          the icon is a transport control and never reads as a stop button for
          the simulation. */}
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  aria-label={flowLabel}
                  variant="outline"
                  size="icon-sm"
                  className="shrink-0"
                  onClick={() => {
                    setAnimating(!isAnimating);
                  }}
                />
              }
            >
              {isAnimating ? <Pause aria-hidden /> : <Play aria-hidden />}
            </TooltipTrigger>
            <TooltipContent>{flowLabel}</TooltipContent>
          </Tooltip>
        </TooltipProvider>

        <PaletteControl />
        <ArrangeControl />
        <BoardSettings />
        <FitControl />
        <ZoomControl />
        <div className="flex items-center border-l border-border pl-2">
          <TrafficControl />
        </div>

        {/*
        Both figures go to a dash when nothing carries the traffic, which is the
        same answer `gradeDesign` already gives and for the same reason: every
        metric here is a question about how the SERVED traffic fared, and
        traffic that reaches nothing fares beautifully. A lone entry node reads
        `p99 0.0ms · 0.0% errors` otherwise — an empty canvas reporting a
        perfect system, which is the overclaim `CLAUDE.md` puts above every
        other rule about this surface.

        The predicate is the grading layer's own rather than a second reading of
        it. `objective.ts` has the argument, including why it is topological: no
        solver output can be tuned into accidentally satisfying it.
      */}
        <div
          className={cn(
            "ml-auto flex items-center gap-4 text-sm text-muted-foreground",
            CLOSE_GAP_READINGS,
          )}
        >
          {/* `Timer` and `X` are the same icons `type-icons.ts` draws beside a
            node's own P99 and errors rows — one vocabulary, learned once,
            whether the figure is about a node or about the system. */}
          {!isMeasurable && !hasNoEndValue && (
            <span data-reading="no-traffic">{NO_TRAFFIC_TITLE}</span>
          )}
          <Noted note={readingsTitle} className="flex items-center gap-1.5">
            <Timer aria-hidden className="size-3.5" />
            {slowestName && (
              <span
                className={cn("flex items-center gap-1 text-muted-foreground", words.slowestClass)}
                data-reading="slowest-class"
              >
                <span>Slowest: </span>
                <span
                  data-figure="slowest"
                  style={slowestSlot}
                  className="inline-block truncate text-foreground"
                >
                  {formatSlowestName(slowestName)}
                </span>
              </span>
            )}
            {/* Apart from the name, as three readings. A name that the bar gives up leaves no room. */}
            <span className={cn(slowestName && words.afterTheName, words.p50)} data-figure="p50">
              p50{" "}
              <LiveFigure width={6} align="right">
                <SpokenFigure figure={p50Text} spokenFigure={p50Spoken} />
              </LiveFigure>
            </span>
            <span className="ml-3.5" data-figure="p99">
              p99{" "}
              <LiveFigure width={6} align="right">
                <SpokenFigure figure={p99Text} spokenFigure={p99Spoken} />
              </LiveFigure>
            </span>
          </Noted>
          {/* Entry failure, not shed fraction — the headline changed meaning
            when it moved to the walked failure rate, and it now includes the
            base error rates a healthy system still carries. Red from 1%: a
            baseline 0.1% glowing red forever is the nagging an advisory must
            not do, and 1 in 100 requests failing is where a user should look
            up. */}
          <Noted
            note={errorsTitle && capitaliseLabel(errorsTitle)}
            spokenNote={errorsTitle && capitaliseLabel(toSpokenFigure(errorsTitle))}
            className={cn("flex items-center gap-1.5", hasVisibleErrors && "text-destructive")}
          >
            <X aria-hidden className="size-3.5" />
            <span data-figure="errors">
              <LiveFigure width={5} align="right">
                <SpokenFigure figure={errorsText} spokenFigure={errorsSpoken} />
              </LiveFigure>
              <span className={cn("font-sans", DROP_ERRORS_WORD)}> errors</span>
              {stormErrors && (
                <span className={cn("font-sans", DROP_STORM_WORDS)}> in a retry storm</span>
              )}
            </span>
          </Noted>
        </div>
      </div>
    </header>
  );
}

/**
 * Frame the whole design, for the camera that has wandered off it.
 *
 * It shares `requestFraming` with Start over rather than framing here, because the camera the fit is
 * computed against lives in the board's own effect: the store carries the REQUEST and `board.tsx`
 * answers it, which is why the field is a counter and not a flag.
 */
function FitControl() {
  const interaction = useInteractionStore();
  const keys = useKeyNames();
  const requestFraming = () => {
    interaction.getState().requestFraming();
  };

  return (
    <ToolbarButton
      label="Frame the whole design"
      shortcut={[keys.shift, "1"]}
      onClick={requestFraming}
    >
      <Maximize aria-hidden />
    </ToolbarButton>
  );
}

/** The palette, from where a first user looks for it (A44). Ctrl+Shift+P stays the fast way. */
function PaletteControl() {
  const interaction = useInteractionStore();
  const keys = useKeyNames();
  const openPalette = () => {
    interaction.getState().setPaletteOpen(true);
  };

  return (
    <ToolbarButton
      label="Add a component"
      shortcut={[keys.primary, keys.shift, "P"]}
      onClick={openPalette}
      attribute={PALETTE_BUTTON_ATTRIBUTE}
    >
      <Plus aria-hidden />
    </ToolbarButton>
  );
}

/** Zoom about the middle of the board. The wheel pans, so zoom needs a control of its own (A76). */
function ZoomControl() {
  const interaction = useInteractionStore();
  const keys = useKeyNames();
  const zoomIn = () => {
    interaction.getState().requestZoom(ZOOM_STEP_FACTOR);
  };
  const zoomOut = () => {
    interaction.getState().requestZoom(1 / ZOOM_STEP_FACTOR);
  };

  return (
    <>
      <ToolbarButton label="Zoom in" shortcut={[keys.primary, "+"]} onClick={zoomIn}>
        <ZoomIn aria-hidden />
      </ToolbarButton>
      <ToolbarButton label="Zoom out" shortcut={[keys.primary, "−"]} onClick={zoomOut}>
        <ZoomOut aria-hidden />
      </ToolbarButton>
    </>
  );
}

function ToolbarButton({ label, shortcut, onClick, children, attribute }: ToolbarButtonProps) {
  const marker = attribute === undefined ? {} : { [attribute]: "" };
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              aria-label={label}
              variant="outline"
              size="icon-sm"
              className="shrink-0"
              onClick={onClick}
              {...marker}
            />
          }
        >
          {children}
        </TooltipTrigger>
        <TooltipContent>
          {label}{" "}
          <KbdGroup>
            {shortcut.map((key) => (
              <Kbd key={key}>{key}</Kbd>
            ))}
          </KbdGroup>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
