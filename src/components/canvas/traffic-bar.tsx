"use client";

import { Activity, Timer, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ERROR_FLOOR, formatErrorRate, formatLatency, formatRps } from "@/engine/format";
import { classEntryRates } from "@/engine/workload";
import { cn } from "@/lib/utils";
import { MAX_SPEED_FACTOR } from "@/render/flow-dashes";

import { FindingsSummary } from "./findings-summary";
import { useInteraction, useInteractionStore } from "./interaction-provider";
import { SloSummary } from "./slo-summary";
import { useSolution, useSolveInput } from "./solution-provider";

import type { ClassEntryRate } from "@/engine/workload";

/**
 * The traffic controls, and the readout that makes them worth having.
 *
 * The slider is the whole milestone in one widget: turn it up, watch the board
 * change state. Everything else on this bar exists to keep that legible — the
 * per-class breakdown so a total that has doubled can be attributed, and the
 * system numbers so "it went red" has a magnitude attached.
 *
 * Native range inputs rather than a component-library slider. They drag
 * correctly on every pointer type without any of it being our problem, and this
 * is the one control that has to feel right or the milestone answers itself
 * wrongly.
 */

/** Where the slider can go. 8x is the milestone's own saturation case. */
const TRAFFIC = { min: 0, max: 16, step: 0.25 };
// The ceiling comes from the renderer, which is where aliasing is a fact: past
// its bound the flow dashes reverse. See `MAX_SPEED_FACTOR`.
const SPEED = { min: 0.25, max: MAX_SPEED_FACTOR, step: 0.25 };

interface SliderFieldProps {
  label: string;
  value: number;
  range: { min: number; max: number; step: number };
  format: (value: number) => string;
  onValueChange: (value: number) => void;
}

interface ClassReadoutProps {
  entry: ClassEntryRate;
}

export function TrafficBar() {
  // The RESOLVED workload — `useSolveInput().workload`, not the store's raw
  // `state.workload` — so this breakdown is provably the same claim `solve()`
  // answered rather than a second reading that can disagree with it. A
  // scenario-seeded scene is the case that split the two: the store still
  // carries its own workload underneath, but solve() and this bar both have
  // to show the scenario's.
  const { workload } = useSolveInput();
  const interaction = useInteractionStore();
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const speedFactor = useInteraction((state) => state.speedFactor);
  const isRunning = useInteraction((state) => state.isRunning);
  const solution = useSolution();

  const { setTrafficFactor, setSpeedFactor, setRunning } = interaction.getState();
  const entries = classEntryRates(workload, trafficFactor);

  return (
    <header className="traffic-bar flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-border bg-card px-4 py-2">
      <Button
        // Flow, not traffic — the numbers do not change when this is off, and a
        // label saying "stop" over a board still showing 320% would be a lie.
        title={isRunning ? "Freeze the flow animation" : "Animate the flow"}
        variant={isRunning ? "secondary" : "outline"}
        size="sm"
        className="w-20 shrink-0"
        onClick={() => {
          setRunning(!isRunning);
        }}
      >
        {isRunning ? "Pause" : "Play"}
      </Button>

      <SliderField
        label="Traffic"
        value={trafficFactor}
        range={TRAFFIC}
        format={(value) => `${value.toFixed(2).replace(/\.?0+$/, "")}x`}
        onValueChange={setTrafficFactor}
      />

      <SliderField
        label="Speed"
        value={speedFactor}
        range={SPEED}
        format={(value) => `${value}x`}
        onValueChange={setSpeedFactor}
      />

      <div className="flex items-center gap-4 text-sm">
        {entries.map((entry) => (
          <ClassReadout key={entry.classId} entry={entry} />
        ))}
      </div>

      <div className="ml-auto flex items-center gap-4 font-mono text-sm text-muted-foreground">
        {/* `Timer` and `X` are the same icons `type-icons.ts` draws beside a
            node's own P99 and errors rows — one vocabulary, learned once,
            whether the figure is about a node or about the system. */}
        <span className="flex items-center gap-1.5">
          <Activity aria-hidden className="size-3.5" />
          {formatRps(solution.system.totalRps)} rps
        </span>
        <span className="flex items-center gap-1.5">
          <Timer aria-hidden className="size-3.5" />
          p99 {formatLatency(solution.system.p99)}
        </span>
        {/* Entry failure, not shed fraction — the headline changed meaning
            when it moved to the walked failure rate, and it now includes the
            base error rates a healthy system still carries. Red from 1%: a
            baseline 0.1% glowing red forever is the nagging DESIGN.md rules
            out, and 1 in 100 requests failing is where a reader should look
            up. */}
        <span
          className={cn(
            "flex items-center gap-1.5",
            solution.system.errorRate >= ERROR_FLOOR && "text-destructive",
          )}
        >
          <X aria-hidden className="size-3.5" />
          {formatErrorRate(solution.system.errorRate)} errors
        </span>

        <SloSummary />
        <FindingsSummary />
      </div>
    </header>
  );
}

function SliderField({ label, value, range, format, onValueChange }: SliderFieldProps) {
  return (
    <label className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
      <span className="w-11">{label}</span>
      <input
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        onChange={(event) => {
          onValueChange(event.target.valueAsNumber);
        }}
        className="h-1 w-32 cursor-pointer appearance-none rounded-full bg-border accent-primary"
      />
      <span className="w-10 text-right font-mono text-foreground tabular-nums">
        {format(value)}
      </span>
    </label>
  );
}

function ClassReadout({ entry }: ClassReadoutProps) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-muted-foreground">{entry.label}</span>
      <span className="font-mono text-foreground tabular-nums">{formatRps(entry.rps)}</span>
      {/*
        Absolute-rate classes hold still while the slider moves everything else,
        which reads as a stuck number unless the bar says why. The marker is
        cheaper than a legend and sits where the confusion happens.
      */}
      {!entry.scalesWithTraffic && (
        <span className="text-muted-foreground" title="Fixed rate — does not scale with the slider">
          fixed
        </span>
      )}
    </span>
  );
}
