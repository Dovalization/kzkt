"use client";

import { TRAFFIC_STEP } from "kzkt/simulation/traffic-sweep";
import {
  readWriteRequestClassesFrom,
  toRequestClassEntryRates,
  toSimpleWorkload,
} from "kzkt/simulation/workload";
import { Activity } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatFactor, formatRps } from "@/shared/lib/format";

import { useDesignStore } from "./design-provider";
import { HeadroomMarks, HeadroomPanel, useHeadroom } from "./headroom";
import { RequestClassKindTag } from "./inspector/request-class-kind-tag";
import { ASSUMED_RATE_NOTE, WorkloadPanel } from "./inspector/workload-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { LiveFigure } from "./live-figure";
import { RequestClassLatencies } from "./request-class-latency";
import { useScenario, useSolution, useSolveInput } from "./solution-provider";

import type { RequestClassEntryRate } from "kzkt/simulation/workload";

/**
 * Where the slider can go. 8x is the milestone's own saturation case. The step is the
 * package's, because a breaking point is searched to it.
 */
const TRAFFIC = { min: 0, max: 16, step: TRAFFIC_STEP };

interface EntryRatesProps {
  entries: readonly RequestClassEntryRate[];
  /** The declared split, when a ratio expresses this workload. */
  writePercent: number | undefined;
}

/**
 * Everything about the load: one reading in the bar, every knob behind it.
 *
 * The bar is one row, and the load has four controls — a multiplier, a split,
 * a headline rate and an entry point — so what stays out here is the answer
 * they produce and what goes inside is how you change it. Two triggers side by
 * side were two openings of one subject.
 *
 * `Activity` is the glyph this app already uses for a rate, on a node's own
 * figure row. R and W carry the kind, which is why the labels went.
 */
export function TrafficControl() {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const isSweepingTraffic = useInteraction((state) => state.sweep !== undefined);
  const headroom = useHeadroom();
  const scenario = useScenario();
  const solution = useSolution();
  // The RESOLVED workload, so this reads the same claim `solve()` answered.
  const { workload } = useSolveInput();
  const isOpen = useInteraction((state) => state.isTrafficStripOpen);
  const setIsOpen = interaction.getState().setTrafficStripOpen;

  // Reads, then writes: a design file keeps its classes in canonical order, not the scenario's.
  const entries = [...toRequestClassEntryRates(workload, trafficFactor)].sort(
    (left, right) => Number(left.kind === "write") - Number(right.kind === "write"),
  );
  const simple = toSimpleWorkload(workload);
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
  const writePercent = simple ? Math.round(simple.writeShare * 100) : 0;
  const split = simple
    ? `${String(100 - writePercent)}% reads · ${String(writePercent)}% writes`
    : "";
  const isRateAssumed = workload.provenance?.rps?.source === "assumed";
  const baseRateText =
    typeof workload.rps === "number" && workload.rps > 0
      ? `1× = ${formatRps(workload.rps)} rps`
      : undefined;
  const triggerName = [
    `Traffic, ${formatFactor(trafficFactor)}`,
    ...(simple ? [split] : []),
    ...(isRateAssumed ? ["rate assumed"] : []),
  ].join(", ");
  const headroomPoints = headroom.points ?? [];
  const hasHeadroomMarks = headroomPoints.length > 0 || headroom.recoversUpTo !== undefined;

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 gap-3 font-normal text-muted-foreground"
            aria-label={triggerName}
          />
        }
      >
        <span className="flex items-center gap-1.5">
          <Activity aria-hidden className="size-3.5 shrink-0" />
          <span className="font-mono text-foreground">
            <LiveFigure width={9}>{formatRps(solution.system.totalRps)} rps</LiveFigure>
          </span>
          {isRateAssumed && (
            <span title={ASSUMED_RATE_NOTE} className="flex items-center gap-1 text-xs">
              <PROVENANCE_ICON.assumed aria-hidden className="size-3.5 shrink-0" />
              assumed
            </span>
          )}
        </span>
        <EntryRates entries={entries} writePercent={simple ? writePercent : undefined} />
      </PopoverTrigger>

      <PopoverContent
        aria-label="Traffic"
        side="bottom"
        align="start"
        sideOffset={8}
        collisionAvoidance={{ side: "none", align: "shift", fallbackAxisSide: "none" }}
        className="max-h-(--available-height) w-96 flex-col gap-0 overflow-y-auto p-0"
      >
        {/* The scenario governs every field below, not just the split, so it
            heads the panel rather than sitting between two of them. */}
        {scenario && (
          <p className="border-b border-border px-3 py-2.5 text-sm leading-snug text-muted-foreground">
            Fixed by <span className="text-foreground">{scenario.title}</span> — not editable while
            it is active.
          </p>
        )}

        <div className="flex flex-col gap-4 p-4">
          <label className="flex flex-col gap-1.5">
            <span className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
              <span>
                Traffic
                {baseRateText && (
                  <span
                    className="ml-2 font-mono text-xs"
                    title="The headline rps. The slider and the multiples below multiply it."
                  >
                    {baseRateText}
                  </span>
                )}
              </span>
              <span className="font-mono text-foreground">{formatFactor(trafficFactor)}</span>
            </span>
            {/* Positioned, so the headroom marks can sit in the track's own
                coordinates rather than reimplementing the range input to draw
                inside it. */}
            <span className="relative mb-4 block">
              <input
                type="range"
                min={TRAFFIC.min}
                max={TRAFFIC.max}
                step={TRAFFIC.step}
                value={trafficFactor}
                disabled={isSweepingTraffic}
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
            </span>
          </label>

          <RequestClassLatencies />

          {/* Disabled rather than absent on a scenario: the header says why, and
            the same widget shows the position it would if you could drag it. */}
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
                  disabled={scenario !== undefined}
                  onChange={(event) => {
                    writeShare(event.target.valueAsNumber / 100);
                  }}
                  className="h-1 flex-1 cursor-pointer appearance-none rounded-full bg-border accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                />
                <RequestClassKindTag kind="write" className="text-muted-foreground" />
              </span>
            </label>
          )}
        </div>

        <div className="border-t border-border p-4">
          <WorkloadPanel />
        </div>

        <div className="border-t border-border p-4">
          <HeadroomPanel
            headroom={headroom}
            sliderStep={TRAFFIC.step}
            onPlay={() => {
              setIsOpen(false);
            }}
          />
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The read share when a ratio expresses the workload, rates when it does not.
 *
 * The total sits immediately left, so the rates were that number split in two
 * — arithmetic a user can do. The shares are the thing it cannot: what the
 * load is MADE of, rather than how much of it there is. From the declared split
 * rather than from the rps, so they hold still at 0x where every rate is zero.
 *
 * A workload of three request classes, or one mixing shares with absolute rates, has
 * no single split to report — those keep their rates, and `fixed` stays
 * spelled out on the ones the slider does not move.
 */
function EntryRates({ entries, writePercent }: EntryRatesProps) {
  if (writePercent !== undefined) {
    const isAllWrites = writePercent === 100;
    return (
      <span
        title={`${String(100 - writePercent)}% reads · ${String(writePercent)}% writes`}
        className="flex items-center gap-1.5"
      >
        <span className="font-mono text-foreground">
          <LiveFigure width={4}>{`${String(isAllWrites ? 100 : 100 - writePercent)}%`}</LiveFigure>
        </span>
        <span>{isAllWrites ? "writes" : "reads"}</span>
      </span>
    );
  }

  return (
    <>
      {entries.map((entry) => (
        <span key={entry.requestClassId} title={entry.label} className="flex items-center gap-1.5">
          <RequestClassKindTag isNamed kind={entry.kind} />
          {/* Before its own figure, where it cannot read as the next one's (A25). */}
          {!entry.scalesWithTraffic && <span className="text-xs">fixed</span>}
          <span className="font-mono text-foreground">
            <LiveFigure width={5}>{formatRps(entry.rps)}</LiveFigure>
          </span>
        </span>
      ))}
    </>
  );
}
