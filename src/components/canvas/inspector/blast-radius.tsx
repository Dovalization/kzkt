"use client";

import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatRps, isVisibleChange, signed, signedFixed } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { Reading } from "./reading";
import { STATUS_LABEL } from "./status";

import type { NodeImpact, SolveComparison } from "kzkt/simulation/solve-diff";

interface BlastRadiusChangesProps {
  comparison: SolveComparison;
}

interface ImpactRowProps {
  label: string;
  impact: NodeImpact;
}

/**
 * The nodes that stop working with this one, the worst first: the biggest rise in errors, and a
 * node with a change of status and no visible rise in errors after those. The node that died is
 * the premise, not the consequence.
 */
export const findTakenWithIt = (comparison: SolveComparison, nodeId: string): NodeImpact[] =>
  comparison.affected
    .filter((impact) => impact.nodeId !== nodeId)
    .sort((left, right) => right.errorRate - left.errorRate);

/**
 * The changes of the whole system if this node dies. The p99 is of the requests that are answered,
 * which is not all of them once the node is down.
 */
export function BlastRadiusChanges({ comparison }: BlastRadiusChangesProps) {
  const p99Change = signedFixed(comparison.p99Ms, " ms");
  const errorChange = signedFixed(comparison.errorRate * 100, "%", 1);
  const trafficChange = signed(
    comparison.totalRps,
    `${formatRps(Math.abs(comparison.totalRps))} rps`,
  );

  return (
    <div className="flex flex-col gap-1">
      <Reading
        label="p99 of the answered"
        value={p99Change}
        isWorse={comparison.p99Ms > 0 && isVisibleChange(comparison.p99Ms)}
      />
      <Reading
        label="errors"
        value={errorChange}
        isWorse={comparison.errorRate > 0 && isVisibleChange(comparison.errorRate * 100, 1)}
      />
      {/*
        Only when it moved. `system.totalRps` is the rate ENTERING the graph, so a node kill never
        changes it, and a permanent "+0 rps" row reads as a number that failed to update rather
        than one that correctly did not. It does move for the traffic sweep, which is why the
        field stays on `SolveComparison`.
      */}
      {comparison.totalRps !== 0 && (
        <Reading label="traffic" value={trafficChange} isWorse={comparison.totalRps < 0} />
      )}
    </div>
  );
}

/**
 * Errors first, because that is usually the whole answer. A hard-down dependency fails fast
 * rather than hanging, so callers keep their status and lose their requests, and showing only a
 * status change would leave this empty in exactly the case it exists for.
 */
export function ImpactRow({ label, impact }: ImpactRowProps) {
  const isErrorChangeVisible = isVisibleChange(impact.errorRate * 100, 1);
  // A status change with no visible change in errors says all it has to without "+0.0% errors".
  const showsErrors = isErrorChangeVisible || impact.status === undefined;

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="ml-auto text-right font-mono">
        {impact.status && (
          <>
            <span className="text-muted-foreground">{STATUS_LABEL[impact.status.from]}</span>
            <span className="text-muted-foreground-subtle"> → </span>
            {/*
              The status's OWN colour, not one red for all of them. The board keeps five distinct
              positions on the ramp -- queueing amber, shedding orange, saturated red, down violet --
              and one red for all of them would make a node that started queueing read exactly like
              one that fell over.
            */}
            <span className={TEXT_TONE[STATUS_COLOUR[impact.status.to]]}>
              {STATUS_LABEL[impact.status.to]}
            </span>
            {showsErrors && <span className="text-muted-foreground-subtle"> · </span>}
          </>
        )}
        {showsErrors && (
          <span
            className={cn(
              impact.errorRate > 0 && isErrorChangeVisible
                ? TEXT_TONE[STATUS_COLOUR.saturated]
                : "text-muted-foreground",
            )}
          >
            {signedFixed(impact.errorRate * 100, "% errors", 1)}
          </span>
        )}
      </span>
    </div>
  );
}
