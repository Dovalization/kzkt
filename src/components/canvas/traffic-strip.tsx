"use client";

import { useEffect, useId, useRef } from "react";

import { TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";
import { readWriteRequestClassesFrom, toSimpleWorkload, withRps } from "kzkt/simulation/workload";
import { ChevronDown, Play, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatFactor, formatRps } from "@/shared/lib/format";

import { useDesign, useDesignStore } from "./design-provider";
import { HeadroomMarks, HeadroomPanel, useHeadroom, useSweepPlay } from "./headroom";
import { FieldSelect } from "./inspector/field-select";
import { RequestClassKindTag } from "./inspector/request-class-kind-tag";
import { ASSUMED_RATE_NOTE, WorkloadPanel } from "./inspector/workload-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { LiveFigure } from "./live-figure";
import { nodeLabel } from "./node-label";
import { components } from "./registry";
import { RequestClassLatencies } from "./request-class-latency";
import { useScenario, useSolveInput } from "./solution-provider";
import { useTextBuffer } from "./use-text-buffer";

/**
 * Where the slider can go. 8x is the milestone's own saturation case. The step is the
 * package's, because a breaking point is searched to it.
 */
const TRAFFIC = { min: 0, max: 16, step: TRAFFIC_STEP };

/** What `.canvas` and the board's overlays read to sit below the strip. */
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
 * It reports its height as `--traffic-strip-height` on the canvas grid, so the inspector and the
 * scenario panel sit below it rather than under it. A custom property rather than state because
 * the readers are in other components and none of them has to re-render to move.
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
  const scenario = useScenario();
  const { workload, design } = useSolveInput();
  const stripRef = useRef<HTMLElement>(null);
  const baseRateId = useId();
  const nodes = design.nodes;

  useEffect(() => {
    const strip = stripRef.current;
    const canvas = strip?.parentElement;
    if (!strip || !canvas) return;

    const handleResize = (): void => {
      canvas.style.setProperty(TRAFFIC_STRIP_HEIGHT_PROPERTY, `${String(strip.offsetHeight)}px`);
    };
    handleResize();
    const observer = new ResizeObserver(handleResize);
    observer.observe(strip);

    return () => {
      observer.disconnect();
      canvas.style.removeProperty(TRAFFIC_STRIP_HEIGHT_PROPERTY);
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
  const baseRateText =
    typeof workload.rps === "number" && workload.rps > 0
      ? `1× = ${formatRps(workload.rps)} rps`
      : undefined;
  const requestClassesText = simple
    ? `${String(100 - writePercent)}% reads · ${String(writePercent)}% writes`
    : `${String(workload.requestClasses.length)} request classes`;
  const sourceOptions = nodes.map((node) => ({
    value: node.id,
    label: nodeLabel(node.id, { nodes }, components),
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

  const headroomPoints = headroom.points ?? [];
  const hasHeadroomMarks = headroomPoints.length > 0 || headroom.recoversUpTo !== undefined;

  return (
    <section
      ref={stripRef}
      id={TRAFFIC_STRIP_ID}
      aria-label="Traffic"
      className="traffic-strip @container border-b border-border bg-card/90 backdrop-blur-sm"
    >
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-end gap-x-4 gap-y-4 px-4 py-2.5 @min-[80rem]:grid-cols-[auto_auto_minmax(20rem,1fr)_auto_auto_auto_auto_auto]">
        <Button
          variant="outline"

          disabled={isSweeping}
          onClick={play}
          className="gap-1.5"
        >
          <Play aria-hidden className="size-3.5" />
          {isSweeping ? "Running…" : "Play"}
        </Button>

        <div className="flex h-8 flex-col justify-center text-sm leading-tight">
          <span className="text-xs text-muted-foreground">
            Traffic{" "}
            <span className="font-mono text-foreground">
              <LiveFigure width={4}>{formatFactor(trafficFactor)}</LiveFigure>
            </span>
          </span>
          <span
            className="font-mono text-foreground"
            title="The headline rps. The slider and the multiples multiply it."
          >
            {baseRateText ?? "—"}
          </span>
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
          {hasHeadroomMarks && (
            <HeadroomMarks
              points={headroomPoints}
              recoversUpTo={headroom.recoversUpTo}
              max={TRAFFIC.max}
            />
          )}
        </div>

        <div className="col-span-4 col-start-1 row-start-2 flex flex-wrap items-end gap-x-4 gap-y-3 @min-[80rem]:contents">
          <div className="flex w-40 flex-col gap-1">
            <span className="flex h-4 items-center gap-1.5 text-xs text-muted-foreground">
              <label htmlFor={baseRateId}>Base rate</label>
              {isRateAssumed && (
                <span title={ASSUMED_RATE_NOTE} className="flex items-center gap-1">
                  <PROVENANCE_ICON.assumed aria-hidden className="size-3.5 shrink-0" />
                  assumed
                </span>
              )}
            </span>
            <BaseRateField id={baseRateId} disabled={isLocked} />
          </div>

          <div className="flex w-56 flex-col gap-1">
            <span className="flex h-4 items-center text-xs text-muted-foreground">
              Request classes
            </span>
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    variant="outline"

                    className="w-full justify-between font-normal"
                  />
                }
              >
                <span className="truncate">{requestClassesText}</span>
                <ChevronDown aria-hidden className="size-3.5 shrink-0" />
              </PopoverTrigger>
              <PopoverContent
                aria-label="Request classes"
                align="start"
                className="max-h-(--available-height) w-96 gap-0 overflow-y-auto p-0"
              >
                {isLocked && (
                  <p className="border-b border-border px-3 py-2.5 text-sm leading-snug text-muted-foreground">
                    Fixed by <span className="text-foreground">{scenario.title}</span> — not
                    editable while it is active.
                  </p>
                )}
                <div className="flex flex-col gap-4 p-4">
                  {simple && (
                    <label className="flex flex-col gap-1.5">
                      <span className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
                        Reads / writes
                        <span className="font-mono text-foreground">
                          {100 - writePercent}% · {writePercent}%
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <RequestClassKindTag kind="read" className="text-muted-foreground" />
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={writePercent}
                          disabled={isLocked}
                          onChange={(event) => {
                            writeShare(event.target.valueAsNumber / 100);
                          }}
                          className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                        />
                        <RequestClassKindTag kind="write" className="text-muted-foreground" />
                      </span>
                    </label>
                  )}
                  <WorkloadPanel />
                </div>
              </PopoverContent>
            </Popover>
          </div>

          {simple && (
            <label className="flex w-56 flex-col gap-1">
              <span className="flex h-4 items-center text-xs text-muted-foreground">Enters at</span>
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
              aria-label="Details"
              align="end"
              className="max-h-(--available-height) w-96 gap-0 overflow-y-auto p-0"
            >
              <div className="flex flex-col gap-4 p-4">
                <RequestClassLatencies />
              </div>
              <div className="border-t border-border p-4">
                <HeadroomPanel headroom={headroom} sliderStep={TRAFFIC.step} />
              </div>
            </PopoverContent>
          </Popover>
        </div>

        <Button
          variant="ghost"
          size="icon"
          aria-label="Close the traffic strip"
          onClick={onClose}
          className="col-start-4 row-start-1 @min-[80rem]:col-auto @min-[80rem]:row-auto"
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
  const resolved = typeof workload.rps === "number" ? workload.rps : 0;
  const { text, setText, resetText } = useTextBuffer(String(resolved));

  const handleChange = (raw: string): void => {
    setText(raw);
    const parsed = Number(raw);
    if (raw !== "" && !Number.isNaN(parsed)) {
      store.getState().setWorkload(withRps(store.getState().workload, parsed));
    }
  };

  return (
    <Input
      id={id}
      type="number"
      className="font-mono"
      unit="rps"
      min={0}
      step={100}
      value={text}
      disabled={disabled}
      onChange={(event) => {
        handleChange(event.target.value);
      }}
      onBlur={resetText}
    />
  );
}
