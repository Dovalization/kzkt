"use client";

import { Eye, Pencil } from "lucide-react";

import { Separator } from "@/components/ui/separator";
import { simpleWorkloadOf } from "@/engine/workload";

import { WeaveSwatch } from "../weave-swatch";
import { TrackHealthKey } from "./track-health-key";

import type { Scenario } from "@/engine/schema";

interface ScenarioWorkloadPanelProps {
  scenario: Scenario;
  sourceOptions: readonly { id: string; label: string }[];
}

/**
 * The whole panel, read-only, while a scenario is answering for the workload.
 *
 * Not the editable controls with `disabled` threaded through them — a
 * `FieldSelect` and a `range` input both look like something to try, and
 * `disabled` on a Radix `Select` needs its own prop wired through
 * `FieldSelect` for a state that exists nowhere else in it. A plain readout
 * says "this is fixed" without a reader needing to click it to find out.
 *
 * Reuses `simpleWorkloadOf` on `scenario.workload` for the same reason the
 * editable panel does — one shape, one reading, whichever side of the
 * read-only line it is on.
 *
 * Split out of `workload-panel.tsx` at the 500-line budget, along a real
 * seam: that file decides what a reader can CHANGE, this decides what a
 * reader is TOLD when there is nothing to change. `TrackHealthKey` moved to
 * its own file rather than either one importing it from the other, since
 * `workload-panel.tsx` renders this component and the reverse would cycle.
 */
export function ScenarioWorkloadPanel({ scenario, sourceOptions }: ScenarioWorkloadPanelProps) {
  const { workload } = scenario;
  const simple = simpleWorkloadOf(workload);
  const sourceLabel = (id: string) => sourceOptions.find((option) => option.id === id)?.label ?? id;

  return (
    <>
      <Separator />
      <section className="flex flex-col gap-3 p-4">
        <h3 className="text-sm tracking-wide text-muted-foreground uppercase">Traffic</h3>

        <p className="text-sm text-muted-foreground">
          Pinned by the scenario <span className="text-foreground">{scenario.title}</span> — not
          editable while it is active.
        </p>

        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">Headline rps</span>
          <span className="font-mono text-sm tabular-nums">
            {typeof workload.rps === "number" ? workload.rps : 0}
          </span>
        </div>

        {simple ? (
          <>
            <div className="flex flex-col gap-1">
              <span className="text-sm text-muted-foreground">Enters at</span>
              <span className="text-sm">{sourceLabel(simple.source)}</span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-sm text-muted-foreground">Read / write split</span>
              <div className="flex items-center gap-2">
                <Eye aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-border">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${((1 - simple.writeShare) * 100).toString()}%` }}
                  />
                </div>
                <Pencil aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
              </div>
              <span className="font-mono text-sm text-muted-foreground/70 tabular-nums">
                {Math.round((1 - simple.writeShare) * 100)}% reads ·{" "}
                {Math.round(simple.writeShare * 100)}% writes
              </span>
            </div>
          </>
        ) : (
          workload.classes.map((trafficClass) => (
            <div
              key={trafficClass.id}
              className="flex items-center gap-2 rounded border border-border/60 p-2"
            >
              <WeaveSwatch kind={trafficClass.kind ?? "read"} />
              <span className="flex-1 text-sm">{trafficClass.label}</span>
              <span className="text-sm text-muted-foreground">
                {sourceLabel(trafficClass.source)}
              </span>
            </div>
          ))
        )}

        {workload.classes.length > 0 && <TrackHealthKey />}
      </section>
    </>
  );
}
