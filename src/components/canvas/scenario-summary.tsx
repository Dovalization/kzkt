"use client";

import { useState } from "react";

import { Target } from "lucide-react";

import { DifficultyBadge } from "@/components/scenarios/difficulty-badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatLatency } from "@/engine/format";
import { gradeSlos } from "@/engine/slo";
import { SEVERITY_COLOUR, STATUS_COLOUR, toCssColour } from "@/render/palette";

import { ScenarioBrief } from "./scenario-brief";
import { useScenario, useSolution } from "./solution-provider";

import type { Slo } from "@/engine/schema";
import type { SloReading } from "@/engine/slo";

/**
 * The scenario, in one popover: what it asks for, and how the design is doing.
 *
 * The brief and the objectives were two triggers side by side, which was two
 * openings of one thing — they are both this scenario's claims, and reading a
 * requirement without the number grading it is half an answer. `FindingsSummary`
 * is the precedent for the shape and the home: the bar is where claims about the
 * whole design live.
 *
 * The trigger carries the title, so "which problem am I on" needs no click. It
 * also carries the count, which is the part that changes as you build.
 */

/** One word each. `errors` and `uptime` match what the bar beside this says. */
const SLO_LABEL: Record<Slo["metric"], string> = {
  p95: "p95",
  p99: "p99",
  availability: "uptime",
  errorRate: "errors",
  costMonthly: "cost",
};

/**
 * Switched on the metric rather than the unit, because `Slo`'s schema check
 * pins one to the other. Not `formatErrorRate` — `gradeSlo` already returned
 * percent, and that one multiplies again.
 */
const formatSloValue = (metric: Slo["metric"], value: number): string => {
  switch (metric) {
    case "p95":
    case "p99":
      return formatLatency(value);
    case "availability":
    case "errorRate":
      return `${value < 10 ? value.toFixed(1) : Math.round(value).toString()}%`;
    case "costMonthly":
      return `$${Math.round(value).toString()}`;
  }
};

const readingColour = (reading: SloReading): string | undefined =>
  reading.status === "not-modelled"
    ? undefined
    : toCssColour(reading.status === "pass" ? STATUS_COLOUR.healthy : SEVERITY_COLOUR.error);

interface SloRowProps {
  reading: SloReading;
}

export function ScenarioSummary() {
  const scenario = useScenario();
  const solution = useSolution();
  const [isOpen, setIsOpen] = useState(false);

  if (!scenario) return null;

  const readings = gradeSlos(scenario.slos, solution.system);
  const met = readings.filter((reading) => reading.status === "pass").length;
  // Neither met nor missed, so out of the denominator rather than counted lost.
  const gradable = readings.filter((reading) => reading.status !== "not-modelled").length;
  const isEveryObjectiveMet = met === gradable;

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="max-w-64 gap-1.5"
            aria-label={`${scenario.title} — ${String(met)} of ${String(gradable)} objectives met`}
          />
        }
      >
        <Target aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{scenario.title}</span>
        {gradable > 0 && (
          <span
            className="shrink-0 font-mono tabular-nums"
            style={{
              color: toCssColour(
                isEveryObjectiveMet ? STATUS_COLOUR.healthy : SEVERITY_COLOUR.error,
              ),
            }}
          >
            {met}/{gradable}
          </span>
        )}
      </PopoverTrigger>

      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        className="w-96 max-w-none flex-col gap-0 p-0"
      >
        <header className="flex items-baseline gap-2 border-b border-border px-4 py-2.5">
          <span className="min-w-0 truncate text-sm text-foreground">{scenario.title}</span>
          <span className="ml-auto shrink-0">
            <DifficultyBadge difficulty={scenario.difficulty} />
          </span>
        </header>

        <div className="p-4">
          <ScenarioBrief scenario={scenario} />
        </div>

        {readings.length > 0 && (
          <div className="flex flex-col border-t border-border">
            <h4 className="px-4 pt-2.5 pb-1 text-sm tracking-wide text-muted-foreground uppercase">
              Objectives
            </h4>
            {readings.map((reading) => (
              <SloRow key={`${reading.slo.metric}-${reading.slo.op}`} reading={reading} />
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/**
 * The card's `2.0k / 18k rps` idiom: a limit means nothing without the reading
 * under it. The palette rather than a Tailwind token, so `healthy` and `error`
 * mean one thing across board and frame — `legend-popover` reaches across too.
 */
function SloRow({ reading }: SloRowProps) {
  const { slo } = reading;
  const target = `${slo.op === "<=" ? "≤" : "≥"} ${formatSloValue(slo.metric, slo.value)}`;

  return (
    <div className="flex items-baseline gap-2 border-b border-border/60 px-4 py-2 last:border-b-0">
      <span className="text-sm text-foreground">{SLO_LABEL[slo.metric]}</span>
      <span className="text-sm text-muted-foreground">{target}</span>

      <span
        className="ml-auto font-mono text-sm tabular-nums"
        style={{ color: readingColour(reading) }}
      >
        {reading.status === "not-modelled"
          ? "not modelled"
          : formatSloValue(slo.metric, reading.actual)}
      </span>
    </div>
  );
}
