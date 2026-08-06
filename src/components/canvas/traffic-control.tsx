"use client";

import { useState } from "react";

import { Activity, Eye, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatRps } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";
import {
  readWriteSegmentsFrom,
  segmentEntryRatesFrom,
  simpleWorkloadFrom,
} from "@/simulation/workload";

import { useDesignStore } from "./design-provider";
import { WorkloadPanel } from "./inspector/workload-panel";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { useScenario, useSolution, useSolveInput } from "./solution-provider";

import type { SegmentEntryRate } from "@/simulation/workload";

/** Where the slider can go. 8x is the milestone's own saturation case. */
const TRAFFIC = { min: 0, max: 16, step: 0.25 };

const formatFactor = (factor: number) => `${factor.toFixed(2).replace(/\.?0+$/, "")}x`;

interface EntryRatesProps {
  entries: readonly SegmentEntryRate[];
  /** The declared split, when a ratio expresses this workload. */
  writePercent: number | undefined;
}

/**
 * Everything about the load: one readout in the bar, every knob behind it.
 *
 * The bar is one row, and the load has four controls — a multiplier, a split,
 * a headline rate and an entry point — so what stays out here is the answer
 * they produce and what goes inside is how you change it. Two triggers side by
 * side were two openings of one subject.
 *
 * `Activity` is the glyph this app already uses for a rate, on a node's own
 * figure row. Eye and pencil carry the kind, which is why the labels went.
 */
export function TrafficControl() {
  const store = useDesignStore();
  const interaction = useInteractionStore();
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const scenario = useScenario();
  const solution = useSolution();
  // The RESOLVED workload, so this reads the same claim `solve()` answered.
  const { workload } = useSolveInput();
  const [isOpen, setIsOpen] = useState(false);

  const entries = segmentEntryRatesFrom(workload, trafficFactor);
  const simple = simpleWorkloadFrom(workload);
  const writePercent = simple ? Math.round(simple.writeShare * 100) : 0;
  const split = simple
    ? `${String(100 - writePercent)}% reads · ${String(writePercent)}% writes`
    : "";

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-3 font-normal text-muted-foreground"
            title={`${formatFactor(trafficFactor)}${simple ? ` — ${split}` : ""}`}
            aria-label={`Traffic, ${formatFactor(trafficFactor)}${simple ? `, ${split}` : ""}`}
          />
        }
      >
        <span className="flex items-center gap-1.5">
          <Activity aria-hidden className="size-3.5 shrink-0" />
          <span className="font-mono text-foreground tabular-nums">
            {formatRps(solution.system.totalRps)} rps
          </span>
        </span>
        <EntryRates entries={entries} writePercent={simple ? writePercent : undefined} />
      </PopoverTrigger>

      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={8}
        className="w-80 flex-col gap-0 p-0"
      >
        {/* The scenario governs every field below, not just the split, so it
            heads the panel rather than sitting between two of them. */}
        {scenario && (
          <p className="border-b border-border px-4 py-2.5 text-sm leading-snug text-muted-foreground">
            Pinned by <span className="text-foreground">{scenario.title}</span> — not editable while
            it is active.
          </p>
        )}

        <div className="flex flex-col gap-4 p-4">
          <label className="flex flex-col gap-1.5">
            <span className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
              Traffic
              <span className="font-mono text-foreground tabular-nums">
                {formatFactor(trafficFactor)}
              </span>
            </span>
            <input
              type="range"
              min={TRAFFIC.min}
              max={TRAFFIC.max}
              step={TRAFFIC.step}
              value={trafficFactor}
              onChange={(event) => {
                interaction.getState().setTrafficFactor(event.target.valueAsNumber);
              }}
              className="h-1 w-full cursor-pointer appearance-none rounded-full bg-border accent-primary"
            />
          </label>

          {/* Disabled rather than absent on a scenario: the header says why, and
            the same widget shows the position it would if you could drag it. */}
          {simple && (
            <label className="flex flex-col gap-1.5">
              <span className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground">
                Read / write
                <span className="font-mono text-foreground tabular-nums">
                  {100 - writePercent}% · {writePercent}%
                </span>
              </span>
              <span className="flex items-center gap-2">
                <Eye aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={writePercent}
                  disabled={scenario !== undefined}
                  onChange={(event) => {
                    store.getState().setWorkload({
                      ...workload,
                      segments: readWriteSegmentsFrom(
                        simple.source,
                        event.target.valueAsNumber / 100,
                      ),
                    });
                  }}
                  className={cn(
                    "h-1 flex-1 appearance-none rounded-full bg-border accent-primary",
                    scenario ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                  )}
                />
                <Pencil aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              </span>
            </label>
          )}
        </div>

        <div className="border-t border-border p-4">
          <WorkloadPanel />
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Percentages when a ratio expresses the workload, rates when it does not.
 *
 * The total sits immediately left, so the rates were that number split in two
 * — arithmetic a reader can do. The shares are the thing it cannot: what the
 * load is MADE of, rather than how much of it there is. From the declared split
 * rather than from the rps, so they hold still at 0x where every rate is zero.
 *
 * A workload of three segments, or one mixing shares with absolute rates, has
 * no single split to report — those keep their rates, and `fixed` stays
 * spelled out on the ones the slider does not move.
 */
function EntryRates({ entries, writePercent }: EntryRatesProps) {
  return (
    <>
      {entries.map((entry) => {
        const Icon = entry.kind === "write" ? Pencil : Eye;
        const percent =
          writePercent === undefined
            ? undefined
            : entry.kind === "write"
              ? writePercent
              : 100 - writePercent;

        return (
          <span key={entry.segmentId} className="flex items-center gap-1.5">
            <Icon aria-hidden className="size-3.5 shrink-0" />
            <span className="font-mono text-foreground tabular-nums">
              {percent === undefined ? formatRps(entry.rps) : `${String(percent)}%`}
            </span>
            {!entry.scalesWithTraffic && <span className="text-xs">fixed</span>}
          </span>
        );
      })}
    </>
  );
}
