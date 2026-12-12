"use client";

import { carriesItsTraffic } from "kzkt/scenario/objective";

import { formatLatency } from "@/shared/lib/format";

import { useSolution, useSolveInput } from "./solution-provider";

import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

export interface RequestClassLatency {
  requestClassId: string;
  label: string;
  p50: number;
  p99: number;
}

/**
 * Each request type's p50 and p99, the slowest tail first, under the name the user gave it.
 *
 * The label joins here, at the surface that shows it: a solve carries request class ids and no
 * language (invariant 10).
 */
export const requestClassLatencies = (
  system: SolveResult["system"],
  workload: WorkloadInput,
): RequestClassLatency[] =>
  workload.requestClasses
    .flatMap((requestClass) => {
      const pair = system.byRequestClass[requestClass.id];
      return pair ? [{ requestClassId: requestClass.id, label: requestClass.label, ...pair }] : [];
    })
    .sort((left, right) => right.p99 - left.p99);

/**
 * Every request type's pair, in the traffic panel, when there is a second type to compare.
 *
 * The header has room for one type's pair, so it shows the slowest. This is where the others
 * are (A28).
 */
export function RequestClassLatencies() {
  const solution = useSolution();
  const { design, workload } = useSolveInput();
  const rows = carriesItsTraffic(design, workload)
    ? requestClassLatencies(solution.system, workload).map((row) => ({
        requestClassId: row.requestClassId,
        label: row.label,
        figures: `p50 ${formatLatency(row.p50)} · p99 ${formatLatency(row.p99)}`,
      }))
    : [];

  if (rows.length < 2) return null;

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm text-muted-foreground">Latency by request class</span>
      {rows.map((row) => (
        <div key={row.requestClassId} className="flex items-baseline justify-between gap-2 text-sm">
          <span className="min-w-0 truncate text-foreground">{row.label}</span>
          <span className="shrink-0 font-mono text-muted-foreground">{row.figures}</span>
        </div>
      ))}
    </div>
  );
}
