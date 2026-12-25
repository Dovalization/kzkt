"use client";

import { formatRps } from "kzkt/simulation/figure-format";
import { toRequestClassEntryRates, toSimpleWorkload } from "kzkt/simulation/workload";
import { Activity } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PROVENANCE_ICON } from "@/components/ui/icons";
import { RequestClassKindTag } from "@/components/ui/request-class-kind-tag";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatFactor } from "@/shared/lib/format";

import { sumEntryRps } from "./entry-rps";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { LiveFigure } from "./live-figure";
import { useSolveInput } from "./solution-provider";
import { TRAFFIC_STRIP_ID } from "./traffic-strip";

import type { RequestClassEntryRate } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

interface EntryRatesProps {
  entries: readonly RequestClassEntryRate[];
  /** The declared split, when a ratio expresses this workload. */
  writePercent: number | undefined;
}

interface NamedRateProps {
  name: string;
  children: ReactNode;
}

/**
 * Everything about the load: one reading in the bar, every knob in the strip it opens.
 *
 * The bar is one row, and the load has four controls — a multiplier, a split,
 * a headline rate and an entry point — so what stays out here is the answer
 * they produce and what goes in the strip is how you change it. Two triggers
 * side by side were two openings of one subject.
 *
 * `Activity` is the glyph this app already uses for a rate, on a node's own
 * figure row. R and W carry the kind, which is why the labels went.
 */
export function TrafficControl() {
  const interaction = useInteractionStore();
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const isOpen = useInteraction((state) => state.isTrafficStripOpen);
  // The RESOLVED workload, so this reads the same claim `solve()` answered.
  const { workload } = useSolveInput();

  // Reads, then writes: a design file keeps its classes in canonical order, not the scenario's.
  const entries = [...toRequestClassEntryRates(workload, trafficFactor)].sort(
    (left, right) => Number(left.kind === "write") - Number(right.kind === "write"),
  );
  const totalRps = sumEntryRps(workload, trafficFactor);
  const simple = toSimpleWorkload(workload);
  const writePercent = simple ? Math.round(simple.writeShare * 100) : 0;
  const split = simple
    ? `${String(100 - writePercent)}% reads · ${String(writePercent)}% writes`
    : "";
  const isRateAssumed = workload.provenance?.rps?.source === "assumed";
  const triggerName = [
    `Traffic, ${formatFactor(trafficFactor)}`,
    ...(simple ? [split] : []),
    ...(isRateAssumed ? ["rate inferred"] : []),
  ].join(", ");

  return (
    <Button
      variant="outline"
      size="sm"
      className="shrink-0 gap-3 font-normal text-muted-foreground"
      aria-label={triggerName}
      aria-expanded={isOpen}
      aria-controls={TRAFFIC_STRIP_ID}
      onClick={() => {
        interaction.getState().setTrafficStripOpen(!isOpen);
      }}
    >
      <span className="flex items-center gap-1.5">
        <Activity aria-hidden className="size-3.5 shrink-0" />
        <span data-figure="total" className="font-mono text-foreground">
          <LiveFigure width={9}>{formatRps(totalRps)} rps</LiveFigure>
        </span>
        {isRateAssumed && (
          <span className="flex items-center gap-1 text-xs">
            <PROVENANCE_ICON.assumed aria-hidden className="size-3.5 shrink-0" />
            inferred
          </span>
        )}
      </span>
      <EntryRates entries={entries} writePercent={simple ? writePercent : undefined} />
    </Button>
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
      <span className="flex items-center gap-1.5">
        <span data-figure="read-share" className="font-mono text-foreground">
          <LiveFigure width={4}>{`${String(isAllWrites ? 100 : 100 - writePercent)}%`}</LiveFigure>
        </span>
        <span>{isAllWrites ? "writes" : "reads"}</span>
      </span>
    );
  }

  return (
    <>
      {entries.map((entry) => (
        <NamedRate key={entry.requestClassId} name={entry.label}>
          <RequestClassKindTag isNamed kind={entry.kind} />
          {/* Before its own figure, where it cannot read as the next one's (A25). */}
          {!entry.scalesWithTraffic && <span className="text-xs">fixed</span>}
          <span data-figure={`rate-${entry.requestClassId}`} className="font-mono text-foreground">
            <LiveFigure width={5}>{formatRps(entry.rps)}</LiveFigure>
          </span>
        </NamedRate>
      ))}
    </>
  );
}

/** A rate with the name of its request class in a note. The chip is one button, so the note is for the pointer. */
function NamedRate({ name, children }: NamedRateProps) {
  return (
    <Tooltip>
      <TooltipTrigger render={<span data-request={name} className="flex items-center gap-1.5" />}>
        {children}
      </TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  );
}
