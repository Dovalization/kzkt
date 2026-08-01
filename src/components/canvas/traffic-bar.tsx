"use client";

import { useStore } from "zustand";

import { classEntryRates } from "@/engine/workload";
import { cn } from "@/lib/utils";

import { useInteraction, useInteractionStore } from "./interaction-provider";
import { useSceneStore } from "./scene-provider";
import { useSolution } from "./solution-provider";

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
const SPEED = { min: 0.25, max: 4, step: 0.25 };

const formatRps = (rps: number): string =>
  rps >= 1000 ? `${(rps / 1000).toFixed(rps >= 10000 ? 0 : 1)}k` : `${Math.round(rps)}`;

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
  const store = useSceneStore();
  const workload = useStore(store, (state) => state.workload);
  const interaction = useInteractionStore();
  const trafficFactor = useInteraction((state) => state.trafficFactor);
  const speedFactor = useInteraction((state) => state.speedFactor);
  const isRunning = useInteraction((state) => state.isRunning);
  const solution = useSolution();

  const { setTrafficFactor, setSpeedFactor, setRunning } = interaction.getState();
  const entries = classEntryRates(workload, trafficFactor);

  return (
    <header className="col-span-2 flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-card px-4 py-2">
      <button
        type="button"
        onClick={() => {
          setRunning(!isRunning);
        }}
        // Flow, not traffic — the numbers do not change when this is off, and a
        // label saying "stop" over a board still showing 320% would be a lie.
        title={isRunning ? "Freeze the flow animation" : "Animate the flow"}
        className={cn(
          "h-7 w-20 shrink-0 rounded-md border border-border text-xs font-medium transition-colors",
          isRunning ? "bg-muted text-foreground" : "bg-transparent text-muted-foreground",
        )}
      >
        {isRunning ? "Pause" : "Play"}
      </button>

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

      <div className="flex items-center gap-4 text-xs">
        {entries.map((entry) => (
          <ClassReadout key={entry.classId} entry={entry} />
        ))}
      </div>

      <div className="ml-auto flex items-center gap-4 font-mono text-xs text-muted-foreground">
        <span>{formatRps(solution.system.totalRps)} rps</span>
        <span>p99 {Math.round(solution.system.p99)}ms</span>
        <span className={cn(solution.system.errorRate > 0 && "text-destructive")}>
          {(solution.system.errorRate * 100).toFixed(1)}% shed
        </span>
        {!solution.converged && (
          <span className="text-destructive" title="Load keeps growing each pass">
            diverging
          </span>
        )}
      </div>
    </header>
  );
}

function SliderField({ label, value, range, format, onValueChange }: SliderFieldProps) {
  return (
    <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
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
