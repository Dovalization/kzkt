"use client";
import { toSimpleWorkload } from "kzkt/simulation/workload";

import { RequestClassKindTag } from "@/components/ui/request-class-kind-tag";

import type { Scenario } from "kzkt/scenario/scenario";
import type { ReactNode } from "react";

interface ScenarioWorkloadPanelProps {
  scenario: Scenario;
  entryOptions: readonly { value: string; label: string }[];
}

/**
 * The workload as facts rather than fields, while a scenario answers for it.
 *
 * Rows rather than the editable panel's stacked labels: a `FieldSelect` earns
 * its own line because you can open it, and a number you cannot change does
 * not. `disabled` controls were the alternative and read as something to try.
 */
export function ScenarioWorkloadPanel({ scenario, entryOptions }: ScenarioWorkloadPanelProps) {
  const { workload } = scenario;
  const simple = toSimpleWorkload(workload);
  const findEntryLabel = (id: string) =>
    entryOptions.find((option) => option.value === id)?.label ?? id;

  return (
    <section className="flex flex-col gap-2">
      <Row label="Base rate">
        <span className="font-mono">{typeof workload.rps === "number" ? workload.rps : 0} rps</span>
      </Row>

      {simple ? (
        <Row label="Entry point">{findEntryLabel(simple.source)}</Row>
      ) : (
        workload.requestClasses.map((requestClass) => (
          <div
            key={requestClass.id}
            className="flex items-center gap-2 rounded-sm border border-border/60 p-2"
          >
            <RequestClassKindTag
              isNamed
              kind={requestClass.kind ?? "read"}
              className="text-muted-foreground"
            />
            <span className="flex-1 text-sm">{requestClass.label}</span>
            <span className="text-sm text-muted-foreground">
              {findEntryLabel(requestClass.entryNodeId)}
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
