"use client";

import { carriesItsTraffic } from "kzkt/scenario/objective";
import { splitLatency } from "kzkt/simulation/figure-format";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";

import { formatAnsweredRate } from "@/shared/lib/format";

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

/** The request types' pairs, where there is a second type to compare. */
const useRows = (): RequestClassLatency[] => {
  const solution = useSolution();
  const { design, workload } = useSolveInput();
  const rows = carriesItsTraffic(design, workload)
    ? requestClassLatencies(solution.system, workload)
    : [];
  return rows.length < 2 ? [] : rows;
};

/** What the figures of the table are for, where some requests get no response. */
export const useAnsweredNote = (): string | undefined => {
  const rows = useRows();
  const { errorRate } = useSolution().system;
  if (rows.length === 0 || errorRate < FAILING_ERROR_SHARE) return undefined;
  return `The times are for the ${formatAnsweredRate(errorRate)} of requests that get a response.`;
};

/**
 * Every request type's pair, in the traffic panel, when there is a second type to compare.
 *
 * The header has room for one type's pair, so it shows the slowest. This is where the others
 * are (A28).
 */
export function RequestClassLatencies() {
  const rows = useRows();
  if (rows.length === 0) return null;

  return (
    <table className="w-full border-collapse text-sm">
      <caption className="sr-only">Latency of requests</caption>
      <thead>
        <tr className="text-xs text-muted-foreground">
          {/* The name takes the width that the figures leave: `max-w-0` alone takes none. */}
          <th scope="col" className="w-full pb-1 text-left text-sm font-semibold text-foreground">
            Requests
          </th>
          <th scope="col" className="pb-1 pl-4 text-right font-mono font-normal">
            p50
          </th>
          <th scope="col" className="pb-1 pl-4 text-right font-mono font-normal">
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
  );
}

function LatencyRow({ row }: LatencyRowProps) {
  return (
    <tr>
      <th
        scope="row"
        className="w-full max-w-0 truncate py-0.5 text-left font-normal text-muted-foreground"
      >
        {row.label}
      </th>
      <LatencyCell ms={row.p50} />
      <LatencyCell ms={row.p99} />
    </tr>
  );
}

function LatencyCell({ ms }: { ms: number }) {
  const { figure, unit } = splitLatency(ms);

  return (
    <td className="pl-4 text-right whitespace-nowrap">
      <span className="font-mono text-base text-foreground">{figure}</span>{" "}
      <span className="text-xs text-muted-foreground">{unit}</span>
    </td>
  );
}
