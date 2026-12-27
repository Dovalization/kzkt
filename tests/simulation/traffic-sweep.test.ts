import { buildComponentRegistry } from "kzkt/registry/loader";
import { solve, solveWithRetryStorm } from "kzkt/simulation/solver";
import {
  ASSUMED_RATE_LADDER,
  findBreakingPoints,
  findHighestHoldingRps,
  readLadder,
  solveBreakingPoints,
  TRAFFIC_LADDER,
  TRAFFIC_STEP,
} from "kzkt/simulation/traffic-sweep";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import type { Design, Edge } from "kzkt/design/design";

/**
 * Where a design gives way, and in what order.
 *
 * The answer has to be an ordering rather than a table — "the store goes first,
 * at 2×" — so most of what is asserted here is what the sweep leaves OUT.
 */

const REGISTRY = buildComponentRegistry();

const edge = (id: string, from: string, to: string, rest: Partial<Edge> = {}): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...rest,
});

const design = (nodes: Design["nodes"], edges: Edge[]): Design => ({
  title: "Sweep",
  nodes,
  edges,
});

const sweep = (subject: Design) =>
  findBreakingPoints(
    TRAFFIC_LADDER.map((trafficFactor) => ({
      trafficFactor,
      solution: solve(
        {
          design: subject,
          workload: buildDefaultWorkload("client"),
          registryVersion: "test",
          trafficFactor,
        },
        { components: REGISTRY },
      ),
    })),
  );

const CLIENT = { id: "client", componentId: "client", replicas: 1 };

/** The store gives way well before the app server, which is the whole point. */
const CHAIN = design(
  [
    CLIENT,
    { id: "api", componentId: "app-server", replicas: 6 },
    { id: "db", componentId: "nosql-store", replicas: 1 },
  ],
  [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
);

const SLOW_STORE_CHAIN = design(
  [
    CLIENT,
    { id: "api", componentId: "app-server", replicas: 6 },
    {
      id: "db",
      componentId: "nosql-store",
      replicas: 6,
      params: { serviceTimeP50Ms: 40, serviceTimeP99Ms: 80 },
    },
  ],
  [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
);

describe("TRAFFIC_LADDER", () => {
  it("stays inside the traffic slider's own range", () => {
    // Every answer has to be somewhere the user can go and check.
    expect(Math.min(...TRAFFIC_LADDER)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...TRAFFIC_LADDER)).toBeLessThanOrEqual(16);
  });

  it("is finer than doubling", () => {
    // A ladder of powers of two makes every answer a factor-of-two interval,
    // and "somewhere between 2x and 4x" is not an ordering.
    const ratios = TRAFFIC_LADDER.slice(1).map(
      (rung, index) => rung / (TRAFFIC_LADDER[index] ?? 1),
    );
    expect(Math.max(...ratios)).toBeLessThan(2);
  });
});

describe("findBreakingPoints", () => {
  it("orders by when each node gives way", () => {
    const points = sweep(CHAIN);

    expect(points.map((point) => point.nodeId)).toEqual(["db", "api"]);
    expect(points[0]?.atTrafficFactor).toBeLessThan(points[1]?.atTrafficFactor ?? Infinity);
  });

  it("reports a rung it actually solved", () => {
    // Never an interpolated figure: claiming 3.4x from solves at 3x and 4x
    // would be a precision this model does not have.
    sweep(CHAIN).forEach((point) => {
      expect(TRAFFIC_LADDER).toContain(point.atTrafficFactor);
    });
  });

  it("reports the first strain rather than the first failure", () => {
    /*
     * Behind a store that answers in 40ms and refuses nothing, the api gives
     * way at 6x as `queueing` — every thread blocked on the store, well under
     * its own ceiling — and does not saturate on its own account until 12x.
     * The earlier signal is the more useful answer: "the app server starts
     * queueing at 6x" leaves room to act, where "saturates at 12x" is a
     * report on a decision already made.
     *
     * A store at its rate does not block its caller. A call it refuses returns
     * at once and holds no thread, so behind `CHAIN`'s store the api goes from
     * healthy straight to saturated at 12x.
     *
     * This used to be asserted on the STORE, which crossed a 0.7 utilisation
     * threshold at 1.5x and was reported as strain for it. That branch is gone
     * — a 36-way store at 75% inflates its tail by 1% — so the store now goes
     * straight from healthy at 1.5x to saturated at 2x, and the ladder has no
     * rung inside its shedding band. The claim survives on the node where the
     * strain is real. scope-simulation-audit N6.
     */
    const api = sweep(SLOW_STORE_CHAIN).find((point) => point.nodeId === "api");

    expect(api?.status).toBe("queueing");
    expect(api?.atTrafficFactor).toBe(6);
  });

  it("breaks a tie on how full each one is, not on design order", () => {
    // Backpressure means a service and its store routinely give way on the same
    // rung: the store fills, latency rises, and the caller's concurrency runs
    // out behind it. In document order the caller can come first, which reads
    // as "the app server is the bottleneck" when it is the symptom.
    const roomier = design(
      [
        CLIENT,
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "db", componentId: "nosql-store", replicas: 3 },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    );

    const points = sweep(roomier);
    const tied = points.filter((point) => point.atTrafficFactor === points[0]?.atTrafficFactor);

    expect(tied.length).toBeGreaterThan(1);
    expect(tied[0]?.nodeId).toBe("db");
    expect(tied[0]?.utilisation).toBeGreaterThan(tied[1]?.utilisation ?? 1);
  });

  it("omits nodes that cope all the way up", () => {
    // The client has no capacity and never breaks. Listing it as fine would
    // turn an ordering into a table.
    expect(sweep(CHAIN).map((point) => point.nodeId)).not.toContain("client");
  });

  it("returns nothing when nothing gives way", () => {
    const roomy = design(
      [CLIENT, { id: "db", componentId: "nosql-store", replicas: 200 }],
      [edge("client-db", "client", "db")],
    );

    expect(sweep(roomy)).toEqual([]);
  });

  it("moves when the design is repaired", () => {
    // The reason it stays live in the UI: scale what gives way first, and the
    // ordering changes under you.
    const scaled = design(
      [
        CLIENT,
        { id: "api", componentId: "app-server", replicas: 6 },
        { id: "db", componentId: "nosql-store", replicas: 8 },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { fanout: 3 })],
    );

    const before = sweep(CHAIN);
    const after = sweep(scaled);

    expect(after[0]?.atTrafficFactor).toBeGreaterThan(before[0]?.atTrafficFactor ?? 0);
  });

  it("does not depend on the order rungs are handed to it", () => {
    const forwards = sweep(CHAIN);
    const shuffled = findBreakingPoints(
      [...TRAFFIC_LADDER].reverse().map((trafficFactor) => ({
        trafficFactor,
        solution: solve(
          {
            design: CHAIN,
            workload: buildDefaultWorkload("client"),
            registryVersion: "test",
            trafficFactor,
          },
          { components: REGISTRY },
        ),
      })),
    );

    expect(shuffled).toEqual(forwards);
  });
});

describe("solveBreakingPoints", () => {
  const along = (subject: Design) =>
    solveBreakingPoints(
      { design: subject, workload: buildDefaultWorkload("client"), registryVersion: "test" },
      REGISTRY,
    );

  /** Twenty workers at 500 rps each hold 10,000 — five times the default 2,000, exactly. */
  const WORKERS = design(
    [CLIENT, { id: "worker", componentId: "worker", replicas: 20 }],
    [edge("client-worker", "client", "worker")],
  );

  it("finds the step between two rungs where a node gives way", () => {
    // A26, A73. The rungs either side are 4 and 6, and the fleet runs out at 5.
    const [worker] = along(WORKERS);

    expect(worker?.nodeId).toBe("worker");
    expect(worker?.atTrafficFactor).toBe(5);
  });

  it("reports only positions the slider can take", () => {
    along(CHAIN).forEach((point) => {
      expect(point.atTrafficFactor % TRAFFIC_STEP).toBe(0);
      expect(point.atTrafficFactor).toBeLessThanOrEqual(16);
    });
  });

  it("never reports a node later than the rungs alone do", () => {
    const onRungs = sweep(CHAIN);

    along(CHAIN).forEach((point) => {
      const rung = onRungs.find((each) => each.nodeId === point.nodeId);
      expect(point.atTrafficFactor).toBeLessThanOrEqual(rung?.atTrafficFactor ?? Infinity);
    });
  });
});

describe("readLadder", () => {
  /**
   * The design of T7: three attempts of 40 ms into one SQL Store. From a storm,
   * each call uses its three attempts and the store stays above its rate from
   * 1,500 rps. From the calm start, the store holds to 3,500 rps.
   */
  const stall = (retry: Edge["retry"]): Design =>
    design(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 4 },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      [edge("client-api", "client", "api"), edge("api-db", "api", "db", { timeoutMs: 40, retry })],
    );
  const read = (subject: Design) =>
    readLadder(
      {
        design: subject,
        workload: { ...buildDefaultWorkload("client"), rps: 1000 },
        registryVersion: "test",
      },
      REGISTRY,
    );

  it("finds the most traffic a retry loop recovers from, below the first break", () => {
    const { points, recoversUpTo } = read(stall({ attempts: 3 }));

    expect(points[0]?.nodeId).toBe("db");
    expect(points[0]?.atTrafficFactor).toBe(3.75);
    expect(recoversUpTo).toBe(1.25);
  });

  it("says nothing when a retry budget lets the design recover at each level", () => {
    // T7 again: a budget of 0.1 removes the second state.
    expect(read(stall({ attempts: 3, budgetShare: 0.1 })).recoversUpTo).toBeUndefined();
  });

  it("breaks where the board shows a retry storm, before the calm solve breaks", () => {
    // Timeout 16 ms: the store holds from the calm start to 1.5×, and the board shows the storm there.
    const subject = design(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 4 },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      [
        edge("client-api", "client", "api"),
        edge("api-db", "api", "db", { timeoutMs: 16, retry: { attempts: 3 } }),
      ],
    );
    const input = {
      design: subject,
      workload: { ...buildDefaultWorkload("client"), rps: 2000 },
      registryVersion: "test",
    };
    const shown = solveWithRetryStorm({ ...input, trafficFactor: 1.5 }, { components: REGISTRY });

    expect(shown.retryStorm?.state).toBe("retry-storm");
    expect(solveBreakingPoints(input, REGISTRY)[0]?.atTrafficFactor).toBe(1.75);
    expect(readLadder(input, REGISTRY).points[0]).toMatchObject({
      nodeId: "db",
      atTrafficFactor: 1.5,
    });
  });

  it("gives the same breaking points as the ladder alone", () => {
    const input = {
      design: CHAIN,
      workload: buildDefaultWorkload("client"),
      registryVersion: "test",
    };

    expect(readLadder(input, REGISTRY).points).toEqual(solveBreakingPoints(input, REGISTRY));
  });
});

describe("findHighestHoldingRps", () => {
  const chain = (apiParams: Record<string, number> = {}) =>
    design(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1, params: apiParams },
      ],
      [edge("client-api", "client", "api")],
    );

  const rateOf = (subject: Design) =>
    findHighestHoldingRps(
      { design: subject, workload: buildDefaultWorkload("client"), registryVersion: "test" },
      REGISTRY,
    );

  const statusAt = (subject: Design, rps: number) =>
    solve(
      {
        design: subject,
        workload: { ...buildDefaultWorkload("client"), rps },
        registryVersion: "test",
        trafficFactor: 1,
      },
      { components: REGISTRY },
    ).nodes.api?.status;

  it("is a rate of the ladder", () => {
    expect(ASSUMED_RATE_LADDER).toContain(rateOf(chain()));
  });

  it("is the highest rate of the ladder at which each node keeps up", () => {
    const subject = chain({ serviceTimeP50Ms: 400, serviceTimeP99Ms: 900 });
    const rate = rateOf(subject);
    const higher = ASSUMED_RATE_LADDER[ASSUMED_RATE_LADDER.indexOf(rate) - 1];

    expect(statusAt(subject, rate)).toBe("healthy");
    expect(higher).toBeDefined();
    expect(statusAt(subject, higher ?? 0)).not.toBe("healthy");
  });

  it("is the highest rate when the design holds there", () => {
    const wide = design(
      [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 40 },
      ],
      [edge("client-api", "client", "api")],
    );

    expect(rateOf(wide)).toBe(ASSUMED_RATE_LADDER[0]);
  });

  it("is the lowest rate when the design holds at none", () => {
    const stuck = chain({ serviceTimeP50Ms: 60_000, serviceTimeP99Ms: 120_000, concurrency: 1 });

    expect(rateOf(stuck)).toBe(ASSUMED_RATE_LADDER.at(-1));
  });
});
