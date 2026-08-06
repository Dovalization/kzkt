"use client";

import { simpleWorkloadFrom } from "@/simulation/workload";

import { WeaveSwatch } from "../weave-swatch";

import type { Scenario } from "@/scenario/scenario";
import type { ReactNode } from "react";

interface ScenarioWorkloadPanelProps {
  scenario: Scenario;
  sourceOptions: readonly { id: string; label: string }[];
}

/**
 * The workload as facts rather than fields, while a scenario answers for it.
 *
 * Rows rather than the editable panel's stacked labels: a `FieldSelect` earns
 * its own line because you can open it, and a number you cannot change does
 * not. `disabled` controls were the alternative and read as something to try.
 */
export function ScenarioWorkloadPanel({ scenario, sourceOptions }: ScenarioWorkloadPanelProps) {
  const { workload } = scenario;
  const simple = simpleWorkloadFrom(workload);
  const sourceLabel = (id: string) => sourceOptions.find((option) => option.id === id)?.label ?? id;

  return (
    <section className="flex flex-col gap-2">
      <Row label="Headline rps">
        <span className="font-mono tabular-nums">
          {typeof workload.rps === "number" ? workload.rps : 0}
        </span>
      </Row>

      {simple ? (
        <Row label="Enters at">{sourceLabel(simple.source)}</Row>
      ) : (
        workload.segments.map((trafficSegment) => (
          <div
            key={trafficSegment.id}
            className="flex items-center gap-2 rounded border border-border/60 p-2"
          >
            <WeaveSwatch kind={trafficSegment.kind ?? "read"} />
            <span className="flex-1 text-sm">{trafficSegment.label}</span>
            <span className="text-sm text-muted-foreground">
              {sourceLabel(trafficSegment.source)}
            </span>
          </div>
        ))
      )}
    </section>
  );
}

/** Label left, value right — the shape a fact takes when it is not a field. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-foreground">{children}</span>
    </div>
  );
}
