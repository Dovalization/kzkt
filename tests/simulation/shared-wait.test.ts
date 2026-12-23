import { getSharedWaitSplit } from "kzkt/simulation/solver/shared-wait";
import { describe, expect, it } from "vitest";

import { solveOnBoard } from "../event-simulation/board";
import { sharedStoreRegime } from "../event-simulation/regimes";

import type { Regime } from "../event-simulation/regimes";
import type { StepCaller } from "kzkt/simulation/solver/shared-wait";

const NO_WAIT_CAP = Infinity;
const RELATIVE_PRECISION = 1e-6;

const wide: StepCaller = {
  nodeId: "a",
  threads: 512,
  holdMs: 20,
  callsPerRequest: 1,
  demandRps: 3000,
};
const narrow: StepCaller = {
  nodeId: "b",
  threads: 128,
  holdMs: 20,
  callsPerRequest: 2,
  demandRps: 900,
};

const loadOf = (callers: readonly StepCaller[], rates: ReadonlyMap<string, number>): number =>
  callers.reduce(
    (sum, caller) => sum + caller.callsPerRequest * (rates.get(caller.nodeId) ?? 0),
    0,
  );

describe("getSharedWaitSplit", () => {
  it("gives each caller what it asks, and no wait, where the callers fit below the step", () => {
    const { waitMs, rates } = getSharedWaitSplit([wide, narrow], 5000, NO_WAIT_CAP);

    expect(waitMs).toBe(0);
    expect(rates).toEqual(
      new Map([
        ["a", 3000],
        ["b", 900],
      ]),
    );
  });

  it("puts the step's load on the node, with each call waiting the same time", () => {
    const { waitMs, rates, isNodeFull } = getSharedWaitSplit([wide, narrow], 2000, NO_WAIT_CAP);

    expect(isNodeFull).toBe(false);
    expect(loadOf([wide, narrow], rates)).toBeCloseTo(2000, 6);
    [wide, narrow].forEach((caller) =>
      expect(rates.get(caller.nodeId)).toBeCloseTo(
        Math.min(
          caller.demandRps,
          (caller.threads * 1000) / (caller.holdMs + caller.callsPerRequest * waitMs),
        ),
        6,
      ),
    );
  });

  it("gives the same answer in either order of the callers", () => {
    expect(getSharedWaitSplit([narrow, wide], 2000, NO_WAIT_CAP)).toEqual(
      getSharedWaitSplit([wide, narrow], 2000, NO_WAIT_CAP),
    );
  });

  it("stops the wait at the most that the node's queue holds, and says the node is full", () => {
    const { waitMs, rates, isNodeFull } = getSharedWaitSplit([wide, narrow], 200, 50);

    expect(waitMs).toBe(50);
    expect(isNodeFull).toBe(true);
    expect(loadOf([wide, narrow], rates)).toBeGreaterThan(200);
  });
});

/** The board's figures at a and b, the two callers of the shared store. */
const callerEdges = (regime: Regime) => {
  const nodes = solveOnBoard(regime, "fanout");
  return ["a", "b"].map((id) => {
    const state = nodes[id];
    if (!state) throw new Error(`the board has no ${id}`);
    return {
      throughputRps: state.throughputRps,
      answeredRps: state.offeredRps * (1 - state.errorRate),
      latencyP50Ms: state.latencyP50Ms,
      latencyMs: state.latencyP99Ms,
    };
  });
};

/** b does four times the own work of a, so a defect that mixes up the two callers moves a figure. */
const B_OWN_WORK = { serviceTimeP50Ms: 48, serviceTimeP99Ms: 180 };

const regimeAt = (offers: [number, number], threads: [number, number]): Regime => {
  const regime = sharedStoreRegime("metamorphic", "", offers, threads);
  return {
    ...regime,
    services: regime.services.map((service) =>
      service.id === "b" ? { ...service, params: { ...service.params, ...B_OWN_WORK } } : service,
    ),
  };
};

const withStoreRate = (regime: Regime, replicaCapacityRps: number): Regime => ({
  ...regime,
  services: regime.services.map((service) =>
    service.id === "db" ? { ...service, params: { replicaCapacityRps } } : service,
  ),
});

const expectNotLower = (later: number, earlier: number, label: string): void =>
  expect(later, label).toBeGreaterThanOrEqual(earlier * (1 - RELATIVE_PRECISION));

const OFFERS: [number, number][] = [
  [600, 500],
  [1500, 900],
  [3000, 3000],
  [900, 1500],
];
const THREADS: [number, number][] = [
  [128, 128],
  [512, 128],
  [32, 128],
];

describe("the shared wait, against relations that hold with no right answer to compare", () => {
  OFFERS.forEach((offers) =>
    THREADS.forEach((threads) =>
      (["in the same order", "in the reverse order"] as const).forEach((order) => {
        it(`does not depend on which caller is named first, ${order}, at ${offers.join("/")} rps on ${threads.join("/")} threads`, () => {
          const named = regimeAt(offers, threads);
          const [a, b, store] = named.services;
          if (!a || !b || !store) throw new Error("a shared-store regime has three services");
          const renamed = [{ ...b, id: "a" }, { ...a, id: "b" }, store];
          const swapped: Regime = {
            ...named,
            services: order === "in the same order" ? renamed : renamed.reverse(),
            entryShares: { a: named.entryShares?.["b"] ?? 0, b: named.entryShares?.["a"] ?? 0 },
          };
          const [namedA, namedB] = callerEdges(named);
          const [swappedA, swappedB] = callerEdges(swapped);

          [
            [swappedA, namedB],
            [swappedB, namedA],
          ].forEach(([after, before]) =>
            Object.entries(before ?? {}).forEach(([figure, value]) =>
              expect(after?.[figure as keyof typeof after], figure).toBeCloseTo(value, 6),
            ),
          );
        });
      }),
    ),
  );

  OFFERS.forEach((offers) =>
    it(`never serves less at a caller with more threads, at ${offers.join("/")} rps`, () => {
      const servedByThreads = [16, 32, 64, 128, 256, 512, 1024].map(
        (threads) => callerEdges(regimeAt(offers, [threads, 128]))[0]?.throughputRps ?? 0,
      );

      servedByThreads
        .slice(1)
        .forEach((served, index) =>
          expectNotLower(served, servedByThreads[index] ?? 0, `step ${String(index + 1)}`),
        );
    }),
  );

  OFFERS.forEach((offers) =>
    THREADS.forEach((threads) => {
      it(`never serves or answers less at either caller with a faster store, at ${offers.join("/")} rps on ${threads.join("/")} threads`, () => {
        const byRate = [1500, 2060, 2500, 3000, 4000].map((rps) =>
          callerEdges(withStoreRate(regimeAt(offers, threads), rps)),
        );

        byRate.slice(1).forEach((callers, index) =>
          callers.forEach((caller, callerIndex) => {
            const before = byRate[index]?.[callerIndex];
            expectNotLower(
              caller.throughputRps,
              before?.throughputRps ?? 0,
              `served, step ${String(index + 1)}`,
            );
            expectNotLower(
              caller.answeredRps,
              before?.answeredRps ?? 0,
              `answered, step ${String(index + 1)}`,
            );
          }),
        );
      });
    }),
  );

  OFFERS.forEach((offers) =>
    it(`does not change for a third caller that gets no traffic, at ${offers.join("/")} rps`, () => {
      const pair = regimeAt(offers, [128, 128]);
      const [first] = pair.services;
      if (!first) throw new Error("a shared-store regime has three services");
      const withIdle: Regime = {
        ...pair,
        services: [...pair.services, { ...first, id: "c" }],
        entryShares: { ...pair.entryShares, c: 0 },
      };

      expect(callerEdges(withIdle)).toEqual(callerEdges(pair));
    }),
  );
});
