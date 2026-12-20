"use client";

import { WorkingLine } from "@/components/ui/working-line";
import { STATUS_COLOUR, TEXT_TONE } from "@/shared/lib/colours";
import { formatRps, isVisibleChange, signed, signedFixed } from "@/shared/lib/format";
import { cn } from "@/shared/utils/cn";

import { nodeLabel } from "../node-label";
import { components } from "../registry";
import { useSolveInput } from "../solution-provider";
import { Reading } from "./reading";
import { STATUS_LABEL } from "./status";

import type { BlastRadiusWork } from "./use-blast-radius";
import type { NodeImpact, SolveComparison } from "kzkt/simulation/solve-diff";

interface BlastRadiusRowProps {
  work: BlastRadiusWork;
  /** The node that stops. It is the premise of the answer, so it is never listed in it. */
  nodeId: string;
}

interface BlastRadiusFootProps {
  work: BlastRadiusWork;
  nodeId: string;
}

interface ImpactRowProps {
  label: string;
  impact: NodeImpact;
}

/** The nodes that the row names. The rest come as a count. */
const NAMED_IMPACT_COUNT = 3;

/**
 * The nodes that stop working with this one, the worst first: the biggest rise in errors, and a
 * node with a change of status and no visible rise in errors after those. The node that died is
 * the premise, not the consequence.
 */
export const findTakenWithIt = (comparison: SolveComparison, nodeId: string): NodeImpact[] =>
  comparison.affected
    .filter((impact) => impact.nodeId !== nodeId)
    .sort((left, right) => right.errorRate - left.errorRate);

const readTakenWithIt = (work: BlastRadiusWork, nodeId: string): NodeImpact[] =>
  work.kind === "answered" ? findTakenWithIt(work.comparison, nodeId) : [];

/**
 * What else stops working if this node does, as the third row of the status block (ADR-052): a
 * one-line answer, and under it the nodes it takes with it, in the type of a note. It needs no
 * click. While a new answer is on its way, the old rows are gone and the working words stand in
 * their place.
 *
 * A node with no capacity has no row: a client has no `replicaCapacityRps`, so stopping it changes
 * nothing, and "nothing happens" would read as the model being wrong rather than the question
 * being inapplicable.
 */
export function BlastRadiusRow({ work, nodeId }: BlastRadiusRowProps) {
  const input = useSolveInput();
  if (work.kind === "none") return null;

  const taken = readTakenWithIt(work, nodeId);
  const named = taken.slice(0, NAMED_IMPACT_COUNT);
  const unnamedCount = taken.length - named.length;

  return (
    <div role="group" aria-label="If this dies" className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted-foreground">If this dies</span>
        {work.kind === "working" && (
          <WorkingLine words="Checking what breaks…" className="font-mono" />
        )}
        {work.kind === "answered" && taken.length === 0 && (
          <span className="font-mono text-sm">Nothing else breaks</span>
        )}
        {work.kind === "answered" && taken.length > 0 && (
          <span className={cn("font-mono text-sm", TEXT_TONE[STATUS_COLOUR.saturated])}>
            {`takes ${String(taken.length)} with it`}
          </span>
        )}
      </div>

      {named.map((impact) => {
        const label = nodeLabel(impact.nodeId, input.design, components);
        return <ImpactRow key={impact.nodeId} label={label} impact={impact} />;
      })}
      {unnamedCount > 0 && (
        <p className="text-xs text-muted-foreground-subtle">{`and ${String(unnamedCount)} more`}</p>
      )}
    </div>
  );
}

/**
 * The two changes of the whole system if this node dies, at the foot of the status block under a
 * small label. The p99 is of the requests that are answered, which is not all of them once the
 * node is down.
 */
export function BlastRadiusFoot({ work, nodeId }: BlastRadiusFootProps) {
  if (work.kind !== "answered" || readTakenWithIt(work, nodeId).length === 0) return null;
  const { comparison } = work;
  const p99Change = signedFixed(comparison.p99Ms, " ms");
  const errorChange = signedFixed(comparison.errorRate * 100, "%", 1);
  const trafficChange = signed(
    comparison.totalRps,
    `${formatRps(Math.abs(comparison.totalRps))} rps`,
  );

  return (
    <div className="mt-2 flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">If this dies</p>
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
function ImpactRow({ label, impact }: ImpactRowProps) {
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
