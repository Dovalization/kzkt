"use client";
import { toSimpleWorkload } from "kzkt/simulation/workload";

import { RequestClassKindTag } from "@/components/ui/request-class-kind-tag";

import type { Scenario } from "kzkt/scenario/scenario";
import type { RequestClass } from "kzkt/simulation/workload";
import type { ReactNode } from "react";

interface RequestFactProps {
  requestClass: RequestClass;
  entryLabel: string;
}

const GROUP_HEADING = "text-sm font-semibold text-foreground";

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
  // As the table of requests: a fixed rate comes on top of the base rate, in a group of its own.
  const shared = workload.requestClasses.filter((each) => "share" in each.traffic);
  const fixed = workload.requestClasses.filter((each) => !("share" in each.traffic));
  const isListed = !simple && fixed.length === 0;
  const isGrouped = !simple && fixed.length > 0;
  const toRow = (requestClass: RequestClass) => {
    const entryLabel = findEntryLabel(requestClass.entryNodeId);
    return (
      <RequestFact key={requestClass.id} requestClass={requestClass} entryLabel={entryLabel} />
    );
  };

  return (
    <section className="flex flex-col gap-2">
      <Row label="Base rate">
        <span className="font-mono">{typeof workload.rps === "number" ? workload.rps : 0} rps</span>
      </Row>

      {simple && <Row label="Entry point">{findEntryLabel(simple.source)}</Row>}
      {isListed && shared.map(toRow)}
      {isGrouped && (
        <>
          {shared.length > 0 && <h4 className={GROUP_HEADING}>Share the base rate</h4>}
          {shared.map(toRow)}
          <h4 className={GROUP_HEADING}>Fixed rate, on top</h4>
          {fixed.map(toRow)}
        </>
      )}
    </section>
  );
}

/** One request of a fixed workload: its type, its name and where it enters. */
function RequestFact({ requestClass, entryLabel }: RequestFactProps) {
  return (
    <div className="flex items-center gap-2 rounded-sm border border-border/60 p-2">
      <RequestClassKindTag
        isNamed
        kind={requestClass.kind ?? "read"}
        className="text-muted-foreground"
      />
      <span className="flex-1 text-sm">{requestClass.label}</span>
      <span className="text-sm text-muted-foreground">{entryLabel}</span>
    </div>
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
