"use client";

import { useEffect, useId, useRef } from "react";

import { getNodeDisplayName } from "kzkt/design/display-name";
import { TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";
import { readWriteRequestClassesFrom, toSimpleWorkload, withRps } from "kzkt/simulation/workload";
import { ChevronDown, Play, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import { Noted } from "@/components/ui/noted";
import { PanelCardBody, PanelCardHeader, PanelCardTitle } from "@/components/ui/panel";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { formatFactor, formatRps } from "@/shared/lib/format";

import { useDesign, useDesignStore } from "./design-provider";
import { HeadroomPanel, useSweepPlay } from "./headroom";
import { HeadroomPins } from "./headroom-pins";
import { useHeadroom } from "./headroom-provider";
import { formatHeadroomRange } from "./headroom-range-words";
import { BaseRateInput } from "./inspector/base-rate-input";
import { FieldSelect } from "./inspector/field-select";
import { ReadWriteSlider } from "./inspector/read-write-slider";
import { ASSUMED_RATE_NOTE, WorkloadPanel } from "./inspector/workload-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { LiveFigure } from "./live-figure";
import { components } from "./registry";
import { RequestClassLatencies } from "./request-class-latency";
import { useScenario, useSolution, useSolveInput } from "./solution-provider";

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
  const { play } = useSweepPlay(headroom.points, TRAFFIC.step);
  const { band } = formatHeadroomRange({
    range: headroom.designRange,
    isSettled: !headroom.isRunning,
    ceilingFactor: TRAFFIC.max,
  });
  const scenario = useScenario();
  const solution = useSolution();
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
  const isRateAssumed = workload.provenance?.rps?.source === "assumed";
  const readout = `${formatFactor(trafficFactor)} = ${formatRps(solution.system.totalRps)} rps`;
  const requestClassesText = simple
    ? `${String(100 - writePercent)}% reads · ${String(writePercent)}% writes`
    : `${String(workload.requestClasses.length)} request classes`;
  const sourceOptions = nodes.map((node) => ({
    value: node.id,
    label: getNodeDisplayName(node.id, { nodes }, components),
  }));
  const isLocked = scenario !== undefined;

  // From the store at the moment of the write, not from `workload`: that is the SOLVED input, one
  // worker reply behind, and spreading it wrote back a rate typed a moment before.
  const writeShare = (share: number): void => {
    const current = store.getState().workload;
    const currentSimple = toSimpleWorkload(current);
    if (!currentSimple) return;
    store.getState().setWorkload({
      ...current,
      requestClasses: readWriteRequestClassesFrom(currentSimple.source, share),
    });
  };

  const setSource = (source: string): void => {
    const current = store.getState().workload;
    const currentSimple = toSimpleWorkload(current);
    if (!currentSimple) return;
    store.getState().setWorkload({
      ...current,
      requestClasses: readWriteRequestClassesFrom(source, currentSimple.writeShare),
    });
  };

  return (
    <section
      ref={stripRef}
      id={TRAFFIC_STRIP_ID}
      aria-label="Traffic"
      className="traffic-strip @container border-b border-border bg-card/90 backdrop-blur-sm"
    >
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-end gap-x-4 gap-y-4 px-4 pt-2.5 pb-4 @min-[90rem]:grid-cols-[auto_auto_minmax(20rem,1fr)_auto_auto_auto_auto_auto]">
        <Button variant="outline" disabled={isSweeping} onClick={play} className="gap-1.5">
          <Play aria-hidden className="size-3.5" />
          {isSweeping ? "Running…" : "Play"}
        </Button>

        <div className="flex h-8 flex-col justify-center text-sm leading-tight">
          <span className="text-xs text-muted-foreground">Traffic</span>
          <Noted
            note="The multiple of the base rate, and the rps that enters the design at it."
            className="font-mono text-foreground"
          >
            <LiveFigure width={16}>{readout}</LiveFigure>
          </Noted>
        </div>

        <div className="relative flex h-8 items-center">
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
            className="h-1 w-full cursor-pointer appearance-none rounded-full bg-border accent-primary disabled:cursor-not-allowed disabled:opacity-50"
          />
          <HeadroomPins
            points={headroom.points ?? []}
            isAnswered={!headroom.isRunning}
            recoversUpTo={headroom.recoversUpTo}
            band={band}
            max={TRAFFIC.max}
          />
        </div>

        <div className="col-span-4 col-start-1 row-start-2 flex flex-wrap items-end gap-x-4 gap-y-3 @min-[90rem]:contents">
          <div className="flex w-40 flex-col gap-1">
            <span className="flex h-5 items-center gap-1.5 text-sm text-muted-foreground">
              <label htmlFor={baseRateId}>Base rate</label>
              {isRateAssumed && (
                <Noted note={ASSUMED_RATE_NOTE} className="flex items-center gap-1">
                  <PROVENANCE_ICON.assumed aria-hidden className="size-3.5 shrink-0" />
                  filled in
                </Noted>
              )}
            </span>
            <BaseRateField id={baseRateId} disabled={isLocked} />
          </div>

          <div className="flex w-56 flex-col gap-1">
            <span className="flex h-5 items-center text-sm text-muted-foreground">
              Request classes
            </span>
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
                aria-label="Request classes"
                align="start"
                className="max-h-(--available-height) w-96 gap-0 overflow-hidden p-0 ring-border"
              >
                <PanelCardHeader>
                  <PopoverTitle render={<PanelCardTitle />}>Request classes</PopoverTitle>
                </PanelCardHeader>
                <PanelCardBody className="min-h-0 gap-4 overflow-y-auto">
                  {isLocked && (
                    <p className="text-muted-foreground">
                      Fixed by <span className="text-foreground">{scenario.title}</span> — not
                      editable while it is active.
                    </p>
                  )}
                  {simple && (
                    <ReadWriteSlider
                      writeShare={simple.writeShare}
                      disabled={isLocked}
                      onWriteShareChange={writeShare}
                    />
                  )}
                  <WorkloadPanel />
                </PanelCardBody>
              </PopoverContent>
            </Popover>
          </div>

          {simple && (
            <label className="flex w-56 flex-col gap-1">
              <span className="flex h-5 items-center text-sm text-muted-foreground">Enters at</span>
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
                  <HeadroomPanel headroom={headroom} />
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
