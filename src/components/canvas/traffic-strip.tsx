"use client";

import { useEffect, useId, useRef } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import { TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";
import {
  toSimpleWorkload,
  withEntryNode,
  withoutRpsSource,
  withRps,
} from "kzkt/simulation/workload";
import { ChevronDown, Play, Repeat, Square, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Noted } from "@/components/ui/noted";
import { PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatFactor } from "@/shared/lib/format";

import { useDesign, useDesignStore } from "./design-provider";
import { HeadroomPanel, useSweepPlay } from "./headroom";
import { HeadroomPins } from "./headroom-pins";
import { useHeadroom } from "./headroom-provider";
import { formatHeadroomRange } from "./headroom-range-words";
import { BaseRateInput } from "./inspector/base-rate-input";
import { BaseRatePanel } from "./inspector/base-rate-panel";
import { FieldSelect } from "./inspector/field-select";
import { ASSUMED_RATE_NOTE, WorkloadPanel } from "./inspector/workload-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { components } from "./registry";
import { RequestClassLatencies, useAnsweredNote } from "./request-class-latency";
import { useScenario, useSolveInput } from "./solution-provider";
import { TrafficReadout } from "./traffic-readout";

/**
 * Where the slider can go. 8x is the milestone's own saturation case. The step is the
 * package's, because a breaking point is searched to it.
 */
const TRAFFIC = { min: 0, max: 16, step: TRAFFIC_STEP };

/** What the board's overlays and the messages read to sit below the strip. */
export const TRAFFIC_STRIP_HEIGHT_PROPERTY = "--traffic-strip-height";

export const TRAFFIC_STRIP_ID = "traffic-strip";

/**
 * Everything about the load, in a strip over the top of the board.
 *
 * One panel anchored to the board's top edge rather than a popover over it: a popover shows one
 * thing at a time and the load has a slider, a headline rate, a split and an entry point that read
 * together. It is the width of the board's cell, so it is one row where the cell is wide and two
 * where it is not — decided by the strip's own width, not the window's, because the board's cell
 * is the thing that varies.
 *
 * It reports its height as `--traffic-strip-height` on the document, so the inspector, the
 * scenario panel and the messages sit below it rather than under it. A custom property rather than
 * state because the readers are in other components and none of them has to re-render to move.
 */
export function TrafficStrip() {
  const interaction = useInteractionStore();
  const isOpen = useInteraction((state) => state.isTrafficStripOpen);

  if (!isOpen) return null;

  const handleClose = (): void => {
    interaction.getState().setTrafficStripOpen(false);
  };

  return <OpenTrafficStrip onClose={handleClose} />;
}

function OpenTrafficStrip({ onClose }: { onClose: () => void }) {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const isSweeping = useInteraction((state) => state.sweep !== undefined);
  const headroom = useHeadroom();
  const answeredNote = useAnsweredNote();
  const { play } = useSweepPlay(headroom.points, TRAFFIC.step);
  const { band } = formatHeadroomRange({
    range: headroom.designRange,
    isSettled: !headroom.isRunning,
    ceilingFactor: TRAFFIC.max,
  });
  const scenario = useScenario();
  const { workload, design } = useSolveInput();
  const stripRef = useRef<HTMLElement>(null);
  const baseRateId = useId();
  const nodes = design.nodes;

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    // The document and not the canvas: the messages are mounted outside the canvas.
    const root = document.documentElement;

    const handleResize = (): void => {
      root.style.setProperty(TRAFFIC_STRIP_HEIGHT_PROPERTY, `${String(strip.offsetHeight)}px`);
    };
    handleResize();
    const observer = new ResizeObserver(handleResize);
    observer.observe(strip);

    return () => {
      observer.disconnect();
      root.style.removeProperty(TRAFFIC_STRIP_HEIGHT_PROPERTY);
    };
  }, []);

  /*
   * On the window and not on the strip: the chip that opened it keeps the focus, and an Escape
   * pressed there must close it too. Limited to keys pressed in the strip or on the chip, so an
   * Escape that belongs to the board (a card in hand, an edge being pulled) is left alone.
   */
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const isInStrip = stripRef.current?.contains(target) === true;
      const isChip = target.getAttribute("aria-controls") === TRAFFIC_STRIP_ID;
      if (isInStrip || isChip) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const simple = toSimpleWorkload(workload);
  const writePercent = simple ? Math.round(simple.writeShare * 100) : 0;
  const rateSource = workload.provenance?.rps?.source;
  const isRateAssumed = rateSource === "assumed";
  const requestClassesText = simple
    ? `${String(100 - writePercent)}% reads · ${String(writePercent)}% writes`
    : `${String(workload.requestClasses.length)} requests`;
  const sourceOptions = nodes.map((node) => ({
    value: node.id,
    label: getNodeDisplayName(node.id, { nodes }, components),
  }));
  const isLocked = scenario !== undefined;

  const handleConfirmRate = (): void => {
    store.getState().setWorkload(withoutRpsSource(store.getState().workload));
  };

  // From the store at the moment of the write, not from `workload`: that is the SOLVED input, one
  // worker reply behind, and spreading it wrote back a rate typed a moment before.
  const setSource = (source: string): void => {
    const current = store.getState().workload;
    if (!toSimpleWorkload(current)) return;
    store.getState().setWorkload(withEntryNode(current, source));
  };

  return (
    <section
      ref={stripRef}
      id={TRAFFIC_STRIP_ID}
      aria-label="Traffic"
      className="traffic-strip @container border-b border-border bg-card/90 backdrop-blur-sm"
    >
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-end gap-x-5 gap-y-4 px-4 pt-2.5 pb-3 @min-[90rem]:grid-cols-[auto_auto_minmax(20rem,1fr)_auto_auto_auto_auto_auto]">
        <SweepControls onPlay={play} />

        <TrafficReadout />

        {/*
          `--thumb` is the width of the thumb: its centre moves from half of it to the track's end
          less half of it, and the marks and the numbers take the same path.
        */}
        <div className="min-w-0 [--thumb:1rem]">
          <div className="relative h-8">
            <input
              type="range"
              aria-label="Traffic multiplier"
              min={TRAFFIC.min}
              max={TRAFFIC.max}
              step={TRAFFIC.step}
              value={trafficFactor}
              disabled={isSweeping}
              onChange={(event) => {
                interaction.getState().setTrafficFactor(event.target.valueAsNumber);
              }}
              className="absolute top-[7px] h-1 w-full cursor-pointer appearance-none rounded-full bg-border disabled:cursor-not-allowed disabled:opacity-50 [&::-moz-range-thumb]:size-(--thumb) [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-primary [&::-webkit-slider-thumb]:size-(--thumb) [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-primary"
            />
            <HeadroomPins
              points={headroom.points ?? []}
              isAnswered={!headroom.isRunning}
              recoversUpTo={headroom.recoversUpTo}
              band={band}
              max={TRAFFIC.max}
            />
          </div>
        </div>

        <div className="col-span-4 col-start-1 row-start-2 flex flex-wrap items-end gap-x-4 gap-y-3 @min-[90rem]:contents">
          <div className="flex w-40 flex-col gap-1">
            <span className="flex h-5 items-center gap-1.5 text-sm text-muted-foreground">
              <BaseRatePanel source={rateSource} onConfirm={handleConfirmRate} />
              <label htmlFor={baseRateId} className="sr-only">
                Base rate
              </label>
              {isRateAssumed && <Noted note={ASSUMED_RATE_NOTE}>filled in</Noted>}
            </span>
            <BaseRateField id={baseRateId} disabled={isLocked} />
          </div>

          <div className="flex w-56 flex-col gap-1">
            <span className="flex h-5 items-center text-sm text-muted-foreground">Requests</span>
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    variant="outline"
                    // It holds a value and opens on it, so it is a field: the outline and the
                    // ground of the fields beside it, not the fill of a button.
                    className="w-full justify-between border-input bg-input/30 font-normal hover:bg-input/50 active:bg-input/50 active:not-aria-[haspopup]:translate-y-0 aria-expanded:bg-input/50"
                  />
                }
              >
                <span className="truncate">{requestClassesText}</span>
                <ChevronDown aria-hidden className="size-3.5 shrink-0" />
              </PopoverTrigger>
              <PopoverContent
                aria-label="Requests"
                align="start"
                className="max-h-(--available-height) w-auto gap-0 overflow-hidden p-0 ring-border"
              >
                <PanelCardHeader>
                  <PopoverTitle render={<PanelCardTitle />}>Requests</PopoverTitle>
                </PanelCardHeader>
                <div className="min-h-0 overflow-y-auto">
                  {isLocked && (
                    <p className="px-3 pt-4 text-muted-foreground">
                      Fixed by <span className="text-foreground">{scenario.title}</span> — not
                      editable while it is active.
                    </p>
                  )}
                  <WorkloadPanel />
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {simple && (
            <label className="flex w-56 flex-col gap-1">
              <span className="flex h-5 items-center text-sm text-muted-foreground">
                Entry point
              </span>
              <FieldSelect
                value={simple.source}
                options={sourceOptions}
                onValueChange={setSource}
                disabled={isLocked}
              />
            </label>
          )}

          <Popover>
            <PopoverTrigger
              render={<Button variant="outline" className="ml-auto gap-1.5 font-normal" />}
            >
              Details
              <ChevronDown aria-hidden className="size-3.5 shrink-0" />
            </PopoverTrigger>
            <PopoverContent
              aria-label="Traffic details"
              align="end"
              className="max-h-(--available-height) w-96 gap-0 overflow-hidden p-0"
            >
              <PanelCardHeader>
                <PanelCardTitle>Traffic details</PanelCardTitle>
              </PanelCardHeader>
              <div className="min-h-0 overflow-y-auto">
                <div className="p-4 empty:hidden">
                  <RequestClassLatencies />
                </div>
                {/* A line parts two sections, so there is none directly under the title bar. */}
                <div className="p-4 [div:not(:empty)+&]:border-t [div:not(:empty)+&]:border-border">
                  <HeadroomPanel headroom={headroom} answeredNote={answeredNote} />
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Close the traffic strip"
          onClick={onClose}
          className="col-start-4 row-start-1 @min-[90rem]:col-auto @min-[90rem]:row-auto"
        >
          <X aria-hidden />
        </Button>
      </div>
    </section>
  );
}

function BaseRateField({ id, disabled }: { id: string; disabled: boolean }) {
  const store = useDesignStore();
  // The document's rate while it is yours to edit, so a lagging reply cannot resync the field to
  // a figure typed a moment ago. A scenario's rate is the one `solve()` reads.
  const stored = useDesign((state) => state.workload);
  const { workload: solved } = useSolveInput();
  const workload = disabled ? solved : stored;

  const writeRate = (rps: number): void => {
    store.getState().setWorkload(withRps(store.getState().workload, rps));
  };

  return <BaseRateInput id={id} workload={workload} disabled={disabled} onRateChange={writeRate} />;
}

/**
 * Play, or Stop while a run goes, and whether a run starts again at its end. One place and one
 * size for each, so a run moves nothing.
 */
function SweepControls({ onPlay }: { onPlay: () => void }) {
  const interaction = useInteractionStore();
  const isSweeping = useInteraction((state) => state.sweep !== undefined);
  const isLooping = useInteraction((state) => state.isSweepLooping);
  const runLabel = isSweeping ? "Stop" : `Play the traffic from 1× to ${formatFactor(TRAFFIC.max)}`;

  const handleRun = (): void => {
    if (isSweeping) interaction.getState().stopSweep();
    else onPlay();
  };
  const handleLoop = (isOn: boolean): void => {
    interaction.getState().setSweepLoop(isOn);
  };

  return (
    <TooltipProvider>
      <div className="flex h-8 items-center gap-4">
        <Tooltip>
          <TooltipTrigger
            render={
              <Button variant="outline" size="icon" aria-label={runLabel} onClick={handleRun} />
            }
          >
            {isSweeping ? (
              <Square aria-hidden className="size-3 fill-current" />
            ) : (
              <Play aria-hidden />
            )}
          </TooltipTrigger>
          <TooltipContent>{runLabel}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <Switch
                icon={Repeat}
                aria-label="Loop"
                checked={isLooping}
                onCheckedChange={handleLoop}
              />
            }
          />
          <TooltipContent>Start again at the end</TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  );
}
