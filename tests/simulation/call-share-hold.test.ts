import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve } from "kzkt/simulation/solver";
import { type HoldCall, toMixedMean } from "kzkt/simulation/solver/walk";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";
import type { NodeState } from "kzkt/simulation/output";

const components = { components: buildComponentRegistry() };
const THREAD_COUNT = 64;

const edge = (id: string, from: string, to: string, patch: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...patch,
});

/** A service with 64 threads, which calls a dependency that always takes 1 s. MODEL §8 item 21 */
const serviceWith = (dependencyCall: Edge[]): Design => ({
  title: "A call that a share of the requests makes",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    {
      id: "service",
      componentId: "app-server",
      replicas: 1,
      params: { concurrency: THREAD_COUNT },
    },
    {
      id: "dependency",
      componentId: "external-api",
      replicas: 1,
      params: { serviceTimeP50Ms: 1000, serviceTimeP99Ms: 1000 },
    },
  ],
  edges: [edge("client-service", "client", "service"), ...dependencyCall],
});

const serviceAt = (trafficShare: number | undefined): NodeState => {
  const call = edge(
    "service-dependency",
    "service",
    "dependency",
    trafficShare === undefined ? {} : { trafficShare },
  );
  const service = solveService(serviceWith([call]));
  return service;
};

const solveService = (design: Design): NodeState => {
  const result = solve(
    {
      design,
      workload: { ...buildDefaultWorkload("client"), rps: 1500 },
      registryVersion: "test",
      trafficFactor: 1,
    },
    components,
  );
  const service = result.nodes.service;
  if (service === undefined) throw new Error("the service has no state");
  return service;
};

const ceilingAt = (trafficShare: number): number => {
  const ceilingRps = serviceAt(trafficShare).ceilingDerivation?.result;
  if (ceilingRps === undefined) throw new Error(`no ceiling at a share of ${trafficShare}`);
  return ceilingRps;
};

const termOf = (service: NodeState, label: string): number => {
  const term = service.ceilingDerivation?.terms.find((each) => each.label === label);
  if (term === undefined) throw new Error(`no term ${label}`);
  return term.value;
};

describe("the ceiling of a pool where a share of the requests makes a call", () => {
  it("is the ceiling of a call that each request makes, at a share of 1", () => {
    expect(serviceAt(1)).toEqual(serviceAt(undefined));
  });

  it("is no ceiling for a call that no request makes", () => {
    const withoutCall = solveService(serviceWith([]));
    const atShareOfZero = serviceAt(0);

    expect(atShareOfZero.ceilingDerivation).toBeUndefined();
    expect(atShareOfZero.throughputRps).toBe(withoutCall.throughputRps);
    expect(atShareOfZero.status).toBe(withoutCall.status);
  });

  it("has no step at a share of 0.5", () => {
    const [below, at, above] = [0.49, 0.5, 0.51].map(ceilingAt);
    if (below === undefined || at === undefined || above === undefined) throw new Error("3 shares");

    expect(below / at).toBeGreaterThan(1);
    expect(below / at).toBeLessThan(1.03);
    expect(at / above).toBeGreaterThan(1);
    expect(at / above).toBeLessThan(1.03);
  });

  it("falls as more of the requests make the call", () => {
    const ceilings = [0.1, 0.3, 0.5, 0.7, 0.9, 1].map(ceilingAt);

    expect(ceilings).toEqual([...ceilings].sort((left, right) => right - left));
    expect(new Set(ceilings).size).toBe(ceilings.length);
  });

  it("holds a thread for the own work and the share of the time of the call", () => {
    const eachRequestCalls = serviceAt(1);
    const ownWorkMs = termOf(eachRequestCalls, "ownWork");
    const callWaitMs = termOf(eachRequestCalls, "callWait");

    [0.1, 0.3, 0.5, 0.9].forEach((trafficShare) => {
      const expectedRps = (THREAD_COUNT * 1000) / (ownWorkMs + trafficShare * callWaitMs);

      expect(ceilingAt(trafficShare) / expectedRps, `share ${trafficShare}`).toBeCloseTo(1, 2);
      expect(
        termOf(serviceAt(trafficShare), "callWait") / (trafficShare * callWaitMs),
        `share ${trafficShare}`,
      ).toBeCloseTo(1, 2);
    });
  });
});

/** mulberry32 */
const toUniform = (seed: number): (() => number) => {
  const state = { value: seed };

  return () => {
    state.value = (state.value + 0x6d2b79f5) | 0;
    const drafted = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
    const mixed = (drafted + Math.imul(drafted ^ (drafted >>> 7), 61 | drafted)) ^ drafted;

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const callTo = (index: number): Edge => edge(`call-${index}`, "caller", `target-${index}`);

/** Not linear in its two waits, so a mean of the waits does not pass for a mean of the parts. */
const toPartValue = (waitP50Ms: number, waitP99Ms: number): number =>
  Math.sqrt(1 + waitP50Ms) + waitP99Ms * waitP99Ms;

const sumOverEachSet = (calls: readonly HoldCall[], without: Edge | undefined): number => {
  const kept = calls.filter((call) => call.edge !== without);

  return Array.from({ length: 1 << kept.length }, (_, chosen) => {
    const made = kept.filter((_call, index) => (chosen & (1 << index)) !== 0);
    const skipped = kept.filter((_call, index) => (chosen & (1 << index)) === 0);
    const requestShare =
      made.reduce((product, call) => product * Math.min(1, call.requestShare), 1) *
      skipped.reduce((product, call) => product * (1 - Math.min(1, call.requestShare)), 1);
    const waitP50Ms = Math.max(0, ...made.map((call) => call.waitP50Ms));
    const waitP99Ms = Math.max(0, ...made.map((call) => call.waitP99Ms));

    return requestShare * toPartValue(waitP50Ms, waitP99Ms);
  }).reduce((sum, value) => sum + value, 0);
};

describe("toMixedMean", () => {
  it("is the sum over each set of calls that a request can make", () => {
    const uniform = toUniform(7);
    for (const round of Array.from({ length: 2000 }, (_, index) => index)) {
      const callCount = Math.floor(uniform() * 7);
      const calls: HoldCall[] = Array.from({ length: callCount }, (_, index) => {
        const kind = uniform();
        const requestShare = kind < 0.2 ? 1 : kind < 0.3 ? 0.001 : uniform();
        // Some calls share a wait, so that sets with the same two waits join.
        const waitP50Ms = uniform() < 0.3 ? 10 : uniform() * 100;
        return {
          edge: callTo(index),
          requestShare,
          waitP50Ms,
          waitP99Ms: waitP50Ms + uniform() * 500,
        };
      });
      const without =
        uniform() < 0.4 && callCount > 0
          ? calls[Math.floor(uniform() * callCount)]?.edge
          : undefined;
      const expected = sumOverEachSet(calls, without);

      expect(
        Math.abs(toMixedMean(calls, without, toPartValue) - expected),
        `round ${round}`,
      ).toBeLessThanOrEqual(1e-12 * Math.max(1, Math.abs(expected)));
    }
  });

  it("is the one pair of the longest waits where each request makes each call", () => {
    const calls: HoldCall[] = [
      { edge: callTo(0), requestShare: 1, waitP50Ms: 20, waitP99Ms: 90 },
      { edge: callTo(1), requestShare: 1, waitP50Ms: 35, waitP99Ms: 60 },
    ];

    expect(toMixedMean(calls, undefined, toPartValue)).toBe(toPartValue(35, 90));
    expect(toMixedMean(calls, calls[0]?.edge, toPartValue)).toBe(toPartValue(35, 60));
    expect(toMixedMean([], undefined, toPartValue)).toBe(toPartValue(0, 0));
  });
});
