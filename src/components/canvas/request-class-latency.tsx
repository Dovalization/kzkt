"use client";

import { carriesItsTraffic } from "kzkt/scenario/objective";

import { ERROR_FLOOR, formatAnsweredRate, formatLatency } from "@/shared/lib/format";

import { useSolution, useSolveInput } from "./solution-provider";

import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

export interface RequestClassLatency {
  requestClassId: string;
  label: string;
  p50: number;
  p99: number;
}

interface LatencyRowProps {
  row: RequestClassLatency;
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
    ? requestClassLatencies(solution.system, workload)
    : [];

  if (rows.length < 2) return null;

  const { errorRate } = solution.system;
  const answeredShare = errorRate >= ERROR_FLOOR ? formatAnsweredRate(errorRate) : undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <table className="w-full border-collapse text-sm">
        <caption className="pb-1 text-left font-semibold text-foreground">
          Latency by request class
        </caption>
        <thead>
          <tr className="font-mono text-xs text-muted-foreground">
            {/* The name takes the width that the figures leave: `max-w-0` alone takes none. */}
            <th className="w-full font-normal">
              <span className="sr-only">Request class</span>
            </th>
            <th scope="col" className="pl-4 text-right font-normal">
              p50
            </th>
            <th scope="col" className="pl-4 text-right font-normal">
              p99
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <LatencyRow key={row.requestClassId} row={row} />
          ))}
        </tbody>
      </table>
      {answeredShare && (
        <p className="text-xs text-muted-foreground">
          For the {answeredShare} of requests that get a response
        </p>
      )}
    </div>
  );
}

function LatencyRow({ row }: LatencyRowProps) {
  const p50 = formatLatency(row.p50);
  const p99 = formatLatency(row.p99);

  return (
    <tr>
      <th
        scope="row"
        className="w-full max-w-0 truncate text-left font-normal text-muted-foreground"
      >
        {row.label}
      </th>
      <td className="pl-4 text-right font-mono text-foreground">{p50}</td>
      <td className="pl-4 text-right font-mono text-foreground">{p99}</td>
    </tr>
  );
}
