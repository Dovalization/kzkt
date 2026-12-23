import { describe, expect, it } from "vitest";

import { requestClassLatencies } from "@/components/canvas/request-class-latency";

import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * Each request type's pair, joined to the name the user gave it. A28: the header shows the
 * slowest type's p50 and p99 together, so the two figures describe one path.
 */

const WORKLOAD: WorkloadInput = {
  rps: 1000,
  requestClasses: [
    { id: "checkout", label: "Checkout", entryNodeId: "client", traffic: { share: 0.3 } },
    { id: "status", label: "Order status", entryNodeId: "client", traffic: { share: 0.7 } },
  ],
};

const systemWith = (
  byRequestClass: SolveResult["system"]["byRequestClass"],
): SolveResult["system"] => ({
  totalRps: 1000,
  p50: 0,
  p95: 0,
  p99: 0,
  byRequestClass: byRequestClass,
  errorRate: 0,
  availability: 1,
  costUnits: 0,
});

describe("requestClassLatencies", () => {
  it("puts the slowest tail first, under the name the user gave the type", () => {
    const latencies = requestClassLatencies(
      systemWith({ status: { p50: 5, p99: 20 }, checkout: { p50: 40, p99: 900 } }),
      WORKLOAD,
    );

    expect(latencies.map((row) => row.label)).toEqual(["Checkout", "Order status"]);
    expect(latencies[0]).toMatchObject({ p50: 40, p99: 900 });
  });

  it("leaves out a type that the solve gave no pair", () => {
    // A request class whose `entryNodeId` names no node enters nowhere, so it has no pair.
    const latencies = requestClassLatencies(systemWith({ status: { p50: 5, p99: 20 } }), WORKLOAD);

    expect(latencies.map((row) => row.requestClassId)).toEqual(["status"]);
  });
});
