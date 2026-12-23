import {
  carriesItsTraffic,
  gradeDesign,
  gradeObjective,
  gradeObjectives,
} from "kzkt/scenario/objective";
import { Objective } from "kzkt/scenario/scenario";
import { describe, expect, it } from "vitest";

import type { Design, NodeInstance } from "kzkt/design/design";
import type { SolveResult } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * `solve()` reports rates as shares and an objective writes them as shares, so
 * a case that touches `errorRate` or `availability` compares them as they are.
 */
const system = (overrides: Partial<SolveResult["system"]> = {}): SolveResult["system"] => ({
  totalRps: 2000,
  p50: 20,
  p95: 90,
  p99: 150,
  byRequestClass: {},
  // Fractions, as the solver reports them — 0.4%.
  errorRate: 0.004,
  availability: 0.996,
  costUnits: 0,
  ...overrides,
});

describe("grading one objective", () => {
  it("compares a latency budget in milliseconds, both ways", () => {
    const state = system({ p99: 150, p95: 90 });

    expect(
      gradeObjective(
        Objective.parse({ metric: "latencyP99Ms", comparison: "<=", threshold: 200, unit: "ms" }),
        state,
      ),
    ).toEqual({
      objective: expect.anything(),
      status: "pass",
      value: 150,
    });
    expect(
      gradeObjective(
        Objective.parse({ metric: "latencyP99Ms", comparison: "<=", threshold: 100, unit: "ms" }),
        state,
      ).status,
    ).toBe("fail");

    expect(
      gradeObjective(
        Objective.parse({ metric: "latencyP95Ms", comparison: "<=", threshold: 100, unit: "ms" }),
        state,
      ).status,
    ).toBe("pass");
    expect(
      gradeObjective(
        Objective.parse({ metric: "latencyP95Ms", comparison: "<=", threshold: 50, unit: "ms" }),
        state,
      ).status,
    ).toBe("fail");
  });

  it("reads an error budget as a share, as the solver reports it", () => {
    const state = system({ errorRate: 0.004 });
    const budget = Objective.parse({
      metric: "errorRate",
      comparison: "<=",
      threshold: 0.01,
      unit: "share",
    });

    expect(gradeObjective(budget, state)).toEqual({
      objective: budget,
      status: "pass",
      value: 0.004,
    });

    const failing = gradeObjective(budget, system({ errorRate: 0.02 }));
    expect(failing).toEqual({ objective: budget, status: "fail", value: 0.02 });
  });

  it("reads availability as a share too, and honours `>=`", () => {
    const target = Objective.parse({
      metric: "availability",
      comparison: ">=",
      threshold: 0.999,
      unit: "share",
    });

    expect(gradeObjective(target, system({ availability: 0.9995 })).status).toBe("pass");
    expect(gradeObjective(target, system({ availability: 0.996 }))).toEqual({
      objective: target,
      status: "fail",
      value: 0.996,
    });
  });

  it("grades cost as costUnits times the rate the caller supplies", () => {
    const budget = Objective.parse({
      metric: "costUsdPerMonth",
      comparison: "<=",
      threshold: 500,
      unit: "usd-per-month",
    });

    // 42 units at $10/unit-month is $420 — under budget; at $900 it is not.
    expect(gradeObjective(budget, system({ costUnits: 42 }), 10).status).toBe("pass");
    expect(gradeObjective(budget, system({ costUnits: 90 }), 10).status).toBe("fail");
  });

  it("says a cost SLO is not modelled without a rate, rather than passing it", () => {
    // The wrong answer is `pass` — a green tick for a number never computed.
    // `solve()` never reports a currency, so no rate is the honest default.
    const budget = Objective.parse({
      metric: "costUsdPerMonth",
      comparison: "<=",
      threshold: 500,
      unit: "usd-per-month",
    });

    expect(gradeObjective(budget, system({ costUnits: 42 }))).toEqual({
      objective: budget,
      status: "not-modelled",
    });
  });

  it("holds at the threshold, because both operators include it", () => {
    const state = system({ p99: 200, availability: 0.999 });

    expect(
      gradeObjective(
        Objective.parse({ metric: "latencyP99Ms", comparison: "<=", threshold: 200, unit: "ms" }),
        state,
      ).status,
    ).toBe("pass");
    expect(
      gradeObjective(
        Objective.parse({
          metric: "availability",
          comparison: ">=",
          threshold: 0.999,
          unit: "share",
        }),
        state,
      ).status,
    ).toBe("pass");
  });
});

describe("grading a scenario's whole list", () => {
  it("keeps the declared order, so a reading does not reshuffle between solves", () => {
    const objectives = [
      Objective.parse({ metric: "latencyP99Ms", comparison: "<=", threshold: 200, unit: "ms" }),
      Objective.parse({ metric: "errorRate", comparison: "<=", threshold: 0.01, unit: "share" }),
    ];

    expect(
      gradeObjectives(objectives, system()).map((reading) => reading.objective.metric),
    ).toEqual(["latencyP99Ms", "errorRate"]);
  });
});

describe("the unit a metric has to be written in", () => {
  it("refuses an error rate written as a bare fraction", () => {
    const parsed = Objective.safeParse({
      metric: "errorRate",
      comparison: "<=",
      threshold: 0.01,
      unit: "count",
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toContain("share");
    expect(parsed.error?.issues[0]?.path).toEqual(["unit"]);
  });

  it("refuses an error rate written as a percent", () => {
    const parsed = Objective.safeParse({
      metric: "errorRate",
      comparison: "<=",
      threshold: 1,
      unit: "percent",
    });

    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toContain("share");
  });

  it("refuses a latency budget that is not in milliseconds", () => {
    expect(
      Objective.safeParse({
        metric: "latencyP99Ms",
        comparison: "<=",
        threshold: 200,
        unit: "count",
      }).success,
    ).toBe(false);
  });

  it("accepts the four spellings the corpus actually uses", () => {
    expect(
      Objective.safeParse({ metric: "latencyP95Ms", comparison: "<=", threshold: 90, unit: "ms" })
        .success,
    ).toBe(true);
    expect(
      Objective.safeParse({ metric: "latencyP99Ms", comparison: "<=", threshold: 200, unit: "ms" })
        .success,
    ).toBe(true);
    expect(
      Objective.safeParse({ metric: "errorRate", comparison: "<=", threshold: 0.01, unit: "share" })
        .success,
    ).toBe(true);
    expect(
      Objective.safeParse({
        metric: "availability",
        comparison: ">=",
        threshold: 0.999,
        unit: "share",
      }).success,
    ).toBe(true);
  });
});

describe("a design that carries none of its traffic", () => {
  /**
   * The lie this closes: a lone entry node reports its whole workload served at
   * 0ms with full availability, because every SLO metric asks how the SERVED
   * traffic fared. `collab.live-room` opens in that state deliberately, so
   * before `gradeDesign` it scored full marks at any load.
   */
  const workload: WorkloadInput = {
    rps: 500,
    requestClasses: [
      { id: "reads", label: "Reads", entryNodeId: "client", kind: "read", traffic: { share: 1 } },
    ],
  };

  const client: NodeInstance = { id: "client", componentId: "client", replicas: 1 };
  const server: NodeInstance = { id: "api", componentId: "app-server", replicas: 1 };

  const design = (nodes: NodeInstance[], edges: Design["edges"] = []): Design => ({
    title: "Under test",
    nodes,
    edges,
  });

  const edge: Design["edges"][number] = {
    id: "client-api",
    from: { nodeId: "client" },
    to: { nodeId: "api" },
    mode: "sync",
    fanout: 1,
  };

  const objectives: Objective[] = [
    { metric: "latencyP99Ms", comparison: "<=", threshold: 200, unit: "ms" },
    { metric: "errorRate", comparison: "<=", threshold: 0.01, unit: "share" },
  ];

  // What a lone client actually solves to, which is the whole problem.
  const perfect = {
    totalRps: 500,
    p50: 0,
    p95: 0,
    p99: 0,
    byRequestClass: {},
    errorRate: 0,
    availability: 1,
    costUnits: 0,
  };

  it("grades as unmeasurable rather than perfect", () => {
    const readings = gradeDesign(objectives, design([client]), workload, perfect);

    expect(readings.map((reading) => reading.status)).toEqual(["not-modelled", "not-modelled"]);
    // The point of the change: `gradable` is what the panel counts, and it is
    // now zero rather than two-of-two passing.
    expect(readings.filter((reading) => reading.status !== "not-modelled")).toHaveLength(0);
  });

  it("grades normally the moment one path exists", () => {
    const readings = gradeDesign(objectives, design([client, server], [edge]), workload, perfect);

    expect(readings.map((reading) => reading.status)).toEqual(["pass", "pass"]);
  });

  it("reads the edge's `carries`, so a request class routed around is not carried", () => {
    const elsewhere = { ...edge, carries: ["writes"] };

    expect(carriesItsTraffic(design([client, server], [elsewhere]), workload)).toBe(false);
    expect(carriesItsTraffic(design([client, server], [edge]), workload)).toBe(true);

    // One class of two carried is traffic carried: the design does something with it.
    const writes = { id: "writes", label: "Writes", entryNodeId: "client", kind: "write" as const };
    const both = {
      ...workload,
      requestClasses: [...workload.requestClasses, { ...writes, traffic: { share: 1 } }],
    };
    const readsOnly = { ...edge, carries: ["reads"] };
    expect(carriesItsTraffic(design([client, server], [readsOnly]), both)).toBe(true);
  });

  it("an edge INTO the entry node is not the entry carrying anything", () => {
    const inbound = { ...edge, from: { nodeId: "api" }, to: { nodeId: "client" } };

    expect(carriesItsTraffic(design([client, server], [inbound]), workload)).toBe(false);
  });
});
