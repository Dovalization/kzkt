import { buildScenarioStarterDesign } from "kzkt/design/new-design";
import { buildComponentRegistry, buildScenarioRegistry } from "kzkt/registry/loader";
import { isConverged } from "kzkt/simulation/output";
import { solve, toModelLimits } from "kzkt/simulation/solver";
import { combineErrorRates } from "kzkt/simulation/solver/edge";
import { solveKey } from "kzkt/simulation/solver/solve-key";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { benchWorkload } from "../bench/designs";
import { withTextParamOn } from "../fixtures/text-param";

import type { Design, Edge } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { NodeState, SolveInput } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

const REGISTRY = withTextParamOn(buildComponentRegistry(), "nosql-store");
const components = { components: REGISTRY };

const edge = (id: string, from: string, to: string, fanout = 1): Edge => ({
  id,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout,
});

/**
 * The chain Milestone 1 exists to make behave: a client, an app server, and a
 * datastore the app server hits three times per request.
 *
 * The fan-out is the point. One request in is three queries out, which is what
 * makes the datastore the thing that gives way first — the ordinary case in a
 * real system, and the one a solver that only counted requests would miss.
 */
const chain = (
  replicas = { api: 6, db: 1 },
  dbParams?: Record<string, number>,
  apiParams?: Record<string, number>,
): Design => ({
  title: "Chain",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    {
      id: "api",
      componentId: "app-server",
      replicas: replicas.api,
      ...(apiParams ? { params: apiParams } : {}),
    },
    {
      id: "db",
      componentId: "nosql-store",
      replicas: replicas.db,
      ...(dbParams ? { params: dbParams } : {}),
    },
  ],
  edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", 3)],
});

const at = (trafficFactor: number, design: Design = chain()): SolveInput => ({
  design,
  workload: buildDefaultWorkload("client"),
  registryVersion: "test",
  trafficFactor,
});

describe("the milestone chain", () => {
  it("is green at 1×", () => {
    const result = solve(at(1), components);

    expect(isConverged(result)).toBe(true);
    expect(result.nodes.api?.status).toBe("healthy");
    expect(result.nodes.db?.status).toBe("healthy");
    expect(result.nodes.client?.status).toBe("healthy");
  });

  it("puts the datastore in the red at 8×, and the app server in front of it refuses nothing", () => {
    // The acceptance criterion for step 5, and the whole reason the milestone
    // exists: turn the traffic up and watch the database give way first. A call
    // the store refuses returns at once, so it holds no thread of the api.
    const result = solve(at(8), components);

    expect(result.nodes.db?.status).toBe("saturated");
    expect(result.nodes.db?.utilisation).toBeGreaterThan(1);
    expect(result.nodes.api?.loadStatus).toBe("healthy");
    expect(result.nodes.api?.throughputRps).toBeCloseTo(16000, 6);
  });

  it("carries the fan-out through, so the datastore sees three times the requests", () => {
    const result = solve(at(1), components);

    expect(result.nodes.api?.offeredRps).toBeCloseTo(2000, 6);
    expect(result.nodes.db?.offeredRps).toBeCloseTo(6000, 6);
  });

  it("scales share-based traffic with the slider", () => {
    expect(solve(at(4), components).nodes.api?.offeredRps).toBeCloseTo(8000, 6);
  });

  it("leaves an absolute rate alone when the slider moves", () => {
    // A batch job does not speed up because user traffic did.
    const batch: SolveInput = {
      ...at(8),
      workload: {
        rps: 2000,
        requestClasses: [
          { id: "batch", label: "Nightly batch", entryNodeId: "api", traffic: { rps: 500 } },
        ],
      },
    };

    expect(solve(batch, components).nodes.api?.offeredRps).toBeCloseTo(500, 6);
  });
});

describe("saturation", () => {
  it("serves only what it will accept, and sheds the rest", () => {
    const result = solve(at(8), components);
    const db = result.nodes.db;
    if (!db) throw new Error("db should be in the result");

    expect(db.offeredRps).toBeGreaterThan(db.throughputRps);
    // 90% of 12,000, not 12,000. `shedAbove: 0.9` is a behavioural claim —
    // this store refuses work before saturation to keep its latency bounded —
    // and the ceiling it actually operates at is the shed threshold.
    expect(db.throughputRps).toBeCloseTo(10800, 6);
    expect(db.errorRate).toBeGreaterThan(0);
  });

  it("starts shedding at the declared threshold, not at capacity", () => {
    // The ramp the board shows is six words, and `shedding` used to be a word
    // for something that was not happening: at 95% the store reported
    // `shedding` while serving every request.
    // The chain fans out three times, so db utilisation is half the traffic
    // factor: 1.75× puts it at 87.5% and 1.9× at 95%, either side of the 0.9
    // the nosql store declares.
    const belowThreshold = solve(at(1.75), components).nodes.db;
    const insideBand = solve(at(1.9), components).nodes.db;

    expect(belowThreshold?.utilisation).toBeLessThan(0.9);
    expect(belowThreshold?.throughputRps).toBeCloseTo(belowThreshold?.offeredRps ?? -1, 6);

    expect(insideBand?.status).toBe("shedding");
    expect(insideBand?.utilisation).toBeLessThan(1);
    expect(insideBand?.throughputRps).toBeLessThan(insideBand?.offeredRps ?? 0);
  });

  it("does not call a node shedding while it serves every request", () => {
    /*
     * `toStatus` and `servedFraction` read one threshold, and they have to read
     * it the same way. The served rate is capped at `effectiveRps × shedAbove`,
     * so a node sitting exactly ON its threshold serves everything it was
     * offered; the status said `shedding` there anyway.
     *
     * Not a knife edge, which is why it earns a test. A node whose upstream's
     * shed cap equals its own capacity times its own threshold lands on the
     * threshold EXACTLY and never leaves — two app servers of the same size in
     * a chain do it, because the first is capped at 95% of a capacity the
     * second also has. Found on a real board reading `Shedding 95%` beside
     * `Shed 0.0%`, identical from 3× to 16×.
     * scope-simulation-audit N9.
     */
    const twoOfTheSame: Design = {
      title: "Same component, twice",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "first", componentId: "app-server", replicas: 2 },
        { id: "second", componentId: "app-server", replicas: 2 },
      ],
      edges: [edge("client-first", "client", "first"), edge("first-second", "first", "second")],
    };
    const shedAbove = REGISTRY.get("app-server")?.baseline?.shedAbove;

    expect(shedAbove).toBe(0.95);

    // Every rung past the first node's saturation, not one of them — the fixed side is
    // what makes the contradiction permanent rather than a crossing.
    [3, 4, 8, 16].forEach((trafficFactor) => {
      const second = solve(at(trafficFactor, twoOfTheSame), components).nodes.second;
      if (!second) throw new Error("second should be in the result");

      expect(second.utilisation).toBe(shedAbove);
      expect(second.throughputRps).toBe(second.offeredRps);
      // Not a shedder. `healthy` is what a node ON its threshold reads now that
      // the status has no throughput branch — the tail is 62ms against a
      // declared 45, which the gauge and the p99 carry rather than the word.
      expect(second.status).toBe("healthy");
    });
  });

  it("does not call a queue full while the shedder is holding it short", () => {
    /*
     * `shedAbove` is "the utilisation at which it begins shedding RATHER THAN
     * queueing", so the admitted traffic is exactly what the shedder protects.
     * Reading any refusal at all as a full queue put the drain plateau on a
     * node turning away two requests in a thousand, and every scenario stepped
     * two to six times there — a thousandfold on the stream, whose queue holds
     * a million. Capacity is what fills a queue.
     * scope-simulation-audit §2.
     */
    const shedding = solve(at(1.9), components).nodes.db;
    const atCapacity = solve(at(2), components).nodes.db;
    const declaredP99 = REGISTRY.get("nosql-store")?.baseline?.serviceTimeMs?.p99;

    expect(declaredP99).toBe(18);
    // Shedding 600 of 11,400 and still on the congestion curve: 48 servers at
    // 95% inflate 18ms to 19.4, which is what a wide queue does.
    expect(shedding?.status).toBe("shedding");
    expect(shedding?.throughputRps).toBeLessThan(shedding?.offeredRps ?? 0);
    expect(shedding?.latencyP99Ms).toBeCloseTo(19.3974, 3);

    // At capacity the queue genuinely fills, and the plateau is the number the
    // contributor stated: 18ms plus 1,024 slots draining at 12,000 rps, plus the
    // wait for one of its 256 places — 256 over 12,000 rps, less the 4.04ms
    // mean of its own work.
    expect(atCapacity?.utilisation).toBe(1);
    expect(atCapacity?.latencyP99Ms).toBeCloseTo(120.6308, 3);
  });

  /**
   * Two replicas of an UNSHARDED relational store, and one request class that can be
   * read or written. A read is served by one copy and a write by both, so the
   * same offered rate costs twice as much when it writes — which is what
   * `sql-store` means by calling itself a single-writer store.
   */
  const ledger: Design = {
    title: "One primary",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "ledger", componentId: "sql-store", replicas: 2 },
    ],
    edges: [edge("client-ledger", "client", "ledger")],
  };
  const ledgerAt = (rps: number, kind?: "write"): NodeState | undefined => {
    const workload: WorkloadInput = {
      rps,
      requestClasses: [
        {
          id: "s",
          label: "S",
          entryNodeId: "client",
          ...(kind ? { kind } : {}),
          traffic: { share: 1 },
        },
      ],
    };
    return solve({ ...at(1, ledger), workload }, components).nodes.ledger;
  };

  it("charges a write to every copy that holds it, and sheds what will not fit", () => {
    /*
     * `writeCostMultiplier` reached `utilisation` and `status` and stopped
     * there, so an unsharded store the face reported at 300% served every
     * request — the model's own derivation said the primary was saturated
     * while its behaviour said it was fine.
     * scope-simulation-audit N1.
     *
     * Offered the same 8,000 rps twice: as reads it serves 7,200, as writes
     * 1,800. A quarter — half for the second copy every write lands on, half
     * again because `sql-store` says a write takes twice as long — and the
     * CONTRAST is the assertion; a single number here would pass on any
     * multiplier at all.
     */
    const reading = ledgerAt(8000);
    const writing = ledgerAt(8000, "write");

    expect(reading?.throughputRps).toBeCloseTo(7200, 6);
    expect(writing?.throughputRps).toBeCloseTo(1800, 6);
    // The rate that arrived is untouched — what a write costs is charged
    // against capacity, never against the number the face reports.
    expect(writing?.offeredRps).toBeCloseTo(reading?.offeredRps ?? -1, 6);
    expect(writing?.utilisation).toBeCloseTo((reading?.utilisation ?? 0) * 4, 6);
  });

  it("charges the write to the queue as well as to the ceiling", () => {
    /*
     * The half a shedding fixture cannot reach. Below the shed threshold
     * nothing is refused, so the only thing a write can cost is CONGESTION —
     * and the walk had its own uncharged reading of utilisation, which no test
     * touched until a mutation went looking. At 1,700 rps this store is at 85%
     * of its primary and 21.25% of its fleet; the first queues and the second
     * does not.
     */
    const reading = ledgerAt(1700);
    const writing = ledgerAt(1700, "write");

    // The LATENCY is the discriminator, not the status: both read `healthy`,
    // because neither is blocked and the status no longer speaks for
    // throughput. 85% of a primary against 21.25% of a fleet, and only the
    // first queues — on top of the 64ms a write's own tail declares.
    expect(reading?.throughputRps).toBe(writing?.throughputRps);
    expect(reading?.utilisation).toBeCloseTo((writing?.utilisation ?? 0) / 4, 6);
    expect(reading?.latencyP99Ms).toBeCloseTo(32.0, 3);
    expect(writing?.latencyP99Ms).toBeCloseTo(67.9815, 3);
  });

  it("sheds every request class in proportion rather than choosing between them", () => {
    // `servedFraction` computes one fraction and applies it to the whole
    // vector, which was a decision — "picking which request class to sacrifice is
    // priority shedding, a different feature" — and, with one request class, a
    // decision nothing could tell apart from any other. Two request classes at 3:1
    // come out the far side still at 3:1.
    const skewed: SolveInput = {
      ...at(8),
      workload: {
        rps: 2000,
        requestClasses: [
          { id: "bulk", label: "Bulk", entryNodeId: "client", traffic: { share: 0.75 } },
          { id: "thin", label: "Thin", entryNodeId: "client", traffic: { share: 0.25 } },
        ],
      },
    };
    const db = solve(skewed, components).nodes.db;
    if (!db) throw new Error("db should be in the result");

    expect(db.throughputRps).toBeLessThan(db.offeredRps);
    expect(db.byRequestClass?.bulk?.throughputRps ?? 0).toBeCloseTo(
      (db.byRequestClass?.thin?.throughputRps ?? 0) * 3,
      6,
    );
  });

  it("leaves a component that declares no threshold shedding only at capacity", () => {
    // `shedAbove` defaults to 1, so the change reaches exactly the components
    // that opted into it. `client` declares none and is a source
    // anyway; `app-server` declares 0.95 and is under it here. The
    // store has eight replicas so that the api's thread pool has room: a full
    // pool serves less too, for a different reason.
    const api = solve(at(8, chain({ api: 6, db: 8 })), components).nodes.api;

    expect(api?.utilisation).toBeLessThan(0.95);
    expect(api?.throughputRps).toBeCloseTo(api?.offeredRps ?? -1, 6);
  });

  it("inflates latency toward saturation rather than linearly", () => {
    // The property that makes a chart worth looking at: flat while there is
    // headroom, vertical as it runs out. A linear model would draw a database
    // at 99% as one percent worse than one at 98%.
    // All three below saturation, or the clamp flattens the curve and the test
    // measures nothing. The store saturates at 2×.
    const gentle = solve(at(0.5), components).nodes.db?.latencyP99Ms ?? 0;
    const middling = solve(at(1), components).nodes.db?.latencyP99Ms ?? 0;
    const hard = solve(at(1.5), components).nodes.db?.latencyP99Ms ?? 0;

    expect(middling - gentle).toBeLessThan(hard - middling);
  });

  it("reports a node scaled to zero as down rather than merely busy", () => {
    const result = solve(at(1, chain({ api: 0, db: 1 })), components);

    expect(result.nodes.api?.status).toBe("down");
  });

  it("does not read a fleet as down while its scaler runs a replica", () => {
    const declaredAtZero = chain({ api: 0, db: 1 });
    const design: Design = {
      ...declaredAtZero,
      nodes: declaredAtZero.nodes.map((node) =>
        node.id === "api" ? { ...node, autoscale: { maxReplicas: 8 } } : node,
      ),
    };
    const api = solve(at(1, design), components).nodes.api;

    expect(api?.throughputRps).toBeGreaterThan(0);
    expect(api?.status).toBe("healthy");
  });

  it("caps a saturated node's latency at its own queue's drain time", () => {
    // A bounded queue cannot hold more wait than it takes to drain: 18ms of
    // service plus 1,024 declared slots at 12,000 rps, plus the wait for one of
    // its 256 places, less the 4.0359ms mean of its own work. The same number
    // at 4× and 8× is the point — past full, latency saturates and loss grows,
    // which is what a bounded queue does. The old plateau (66.7 × p99) was
    // the end of the display clamp, a number nothing declared.
    const at4 = solve(at(4), components).nodes.db?.latencyP99Ms ?? 0;
    const at8 = solve(at(8), components).nodes.db?.latencyP99Ms ?? 0;

    expect(at4).toBeCloseTo(18 + (1024 / 12000) * 1000 + (256 / 12000) * 1000 - 4.0359, 3);
    expect(at8).toBeCloseTo(at4, 6);
  });

  it("bounds the survivors' latency at the shed threshold", () => {
    // Shedding exists to keep the accepted requests' queue finite, so the
    // congestion they see runs on the SERVED rate — which cannot exceed the
    // shed threshold. A shedder with no declared queue plateaus there rather
    // than at the display clamp, and the plateau is now its OWN: 1,000 rps at
    // a mean of 16.3ms (a 10ms median under a 100ms p99) holds sixteen
    // requests at once, so it is `stretchFactor(16, 0.8)` rather than the
    // single-server `1/(1 − 0.8) = 5×` this used to read.
    //
    // Its tail is what makes the number 1.127 and not 1.095. A p99/p50 of ten
    // is fatter than exponential — `Cs²` works out to 1.66, above the 1 that
    // `serviceTimeVariability` floors an unmeasured tail at — and the floor is
    // one-sided on purpose, so a fat tail raises congestion on any provenance.
    // This fixture is the only place in the corpus where that direction shows,
    // which is why it is also the only figure that moved when that function
    // stopped spelling `Z99` as `2.326` and read `toSigma` instead
    // (2026-09-03): 127.255196816606 → 127.2472105654592, six parts per
    // hundred thousand. scope-simulation-audit §5 item 18. Counting servers
    // from the mean rather than the median took it from ten to sixteen
    // (2026-12-08): 127.2472105654592 → 112.68884279555071.
    const shedder: ComponentDefinition = {
      schema: "kzkt/component@1",
      id: "service.shedder",
      title: "Shedder",
      archetype: "service",
      category: "compute",
      summary: "Sheds at 80% to keep its latency bounded, for testing that it does.",
      ports: { in: [{ key: "in", label: "In" }], out: [] },
      params: [],
      baseline: {
        replicaCapacityRps: 1000,
        serviceTimeMs: { p50: 10, p99: 100 },
        shedAbove: 0.8,
        confidence: { replicaCapacityRps: { tier: "estimate" } },
      },
    };
    const design: Design = {
      title: "Shedder",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "svc", componentId: "service.shedder", replicas: 1 },
      ],
      edges: [edge("client-svc", "client", "svc")],
    };

    const result = solve(
      { ...at(1), design },
      { components: new Map([...REGISTRY, [shedder.id, shedder]]) },
    );

    expect(result.nodes.svc?.throughputRps).toBeCloseTo(800, 6);
    expect(result.nodes.svc?.latencyP99Ms).toBeCloseTo(112.68884279555071, 6);
  });

  it("gives a bounded queue no throughput of its own", () => {
    // The claim `toQueueDepth` used to defer to a future "second admission
    // stage": that overflow rejection was unmodelled. It is not — `shedAbove`
    // defaults to 1, so `servedFraction` caps served at capacity for every node
    // with a ceiling, whether or not it declares a queue.
    //
    // A deep queue buys latency (the drain-time plateau) and nothing else,
    // which is correct for a steady-state model. A finite buffer absorbs a
    // BURST; against a persistent excess it fills and the reject rate settles
    // at λ − μ, which is exactly what this computes. There are no bursts here
    // by construction — `solve()` is a fixed point, not a trace.
    const buffered: ComponentDefinition = {
      schema: "kzkt/component@1",
      id: "service.buffered",
      title: "Buffered",
      archetype: "service",
      category: "compute",
      summary: "A deep queue and no shed threshold, for testing that the queue adds no capacity.",
      ports: { in: [{ key: "in", label: "In" }], out: [] },
      params: [],
      baseline: {
        replicaCapacityRps: 1000,
        serviceTimeMs: { p50: 10, p99: 100 },
        queueCapacity: 100_000,
        confidence: { replicaCapacityRps: { tier: "estimate" } },
      },
    };
    const design: Design = {
      title: "Buffered",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "svc", componentId: "service.buffered", replicas: 1 },
      ],
      edges: [edge("client-svc", "client", "svc")],
    };
    const result = solve(
      { ...at(4), design },
      { components: new Map([...REGISTRY, [buffered.id, buffered]]) },
    );
    const svc = result.nodes.svc;
    if (!svc) throw new Error("svc should be in the result");

    // Offered 8,000 against a 1,000 ceiling and a 100,000-deep queue. Served is
    // the ceiling exactly: the excess is already refused.
    expect(svc.offeredRps).toBeCloseTo(8000, 6);
    expect(svc.throughputRps).toBeCloseTo(1000, 6);
    expect(svc.errorRate).toBeGreaterThan(0.87);
  });
});

describe("latency", () => {
  it("adds a synchronous downstream service's latency to its caller", () => {
    const result = solve(at(1), components);
    const api = result.nodes.api?.latencyP99Ms ?? 0;
    const db = result.nodes.db?.latencyP99Ms ?? 0;

    expect(api).toBeGreaterThan(db);
  });

  it("waits for the slowest call of a fan-out, which is slower than any one of them", () => {
    const direct = (fanout: number): Design => ({
      title: "Direct",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "db", componentId: "nosql-store", replicas: 1 },
      ],
      edges: [edge("client-db", "client", "db", fanout)],
    });

    // The store sees 6,000 rps either way, so its own latency pair is
    // identical — the only difference is three parallel calls versus one.
    // The client adds no latency of its own, so its number IS the wait: one
    // call waits the store's latency exactly; three wait for the slowest of
    // three draws, which is strictly slower.
    const spread = solve(at(1, direct(3)), components);
    const serial = solve(at(3, direct(1)), components);

    expect(spread.nodes.db?.latencyP99Ms).toBeCloseTo(serial.nodes.db?.latencyP99Ms ?? 0, 6);
    expect(serial.nodes.client?.latencyP99Ms).toBeCloseTo(serial.nodes.db?.latencyP99Ms ?? 0, 6);
    expect(spread.nodes.client?.latencyP99Ms ?? 0).toBeGreaterThan(
      serial.nodes.client?.latencyP99Ms ?? 0,
    );
  });

  it("leaves an async downstream service out of the caller's budget, and says so", () => {
    // Compared against the same graph wired synchronously, because the caller
    // has its own service time either way — the question is whether the
    // downstream service's is added to it. Fan-out 1 on both, so the synchronous wait IS
    // the downstream service's latency and the subtraction below is an identity — a
    // fanned-out wait is wider than the downstream service (max of N), which is its own
    // test, not this one.
    const syncDesign: Design = {
      ...chain(),
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
    };
    const asyncDesign: Design = {
      ...chain(),
      edges: [
        edge("client-api", "client", "api"),
        { ...edge("api-db", "api", "db"), mode: "async" },
      ],
    };

    const synchronous = solve(at(1, syncDesign), components).nodes.api?.latencyP99Ms ?? 0;
    const result = solve(at(1, asyncDesign), components);
    const asynchronous = result.nodes.api?.latencyP99Ms ?? 0;

    expect(asynchronous).toBeLessThan(synchronous);
    expect(synchronous - asynchronous).toBeCloseTo(result.nodes.db?.latencyP99Ms ?? 0, 6);
    // And says so on the edge itself. This was a ranked `info` finding until it
    // became a caveat in the inspector — a disclosure that fires forever and
    // that no edit can clear does not belong in a list of things to fix.
    expect(toModelLimits(asyncDesign.edges[1] as Edge).map((limit) => limit.id)).toContain(
      "async-latency",
    );
  });
});

describe("async, awaited", () => {
  const designWith = (patch: Partial<Edge>): Design => ({
    ...chain(),
    edges: [edge("client-api", "client", "api"), { ...edge("api-db", "api", "db"), ...patch }],
  });

  const syncDesign = designWith({ mode: "sync" });
  const unawaitedDesign = designWith({ mode: "async" });
  const awaitedDesign = designWith({ mode: "async", awaited: true });

  it("puts the downstream service's latency back on the caller's budget, identically to the sync case", () => {
    // Fan-out 1 on all three, same reasoning as the unawaited test above: the
    // synchronous wait IS the downstream service's latency, so `awaited` should reproduce
    // it exactly rather than approximate it.
    const sync = solve(at(1, syncDesign), components).nodes.api?.latencyP99Ms;
    const awaited = solve(at(1, awaitedDesign), components).nodes.api?.latencyP99Ms;
    const unawaited = solve(at(1, unawaitedDesign), components).nodes.api?.latencyP99Ms;

    expect(awaited).toBeCloseTo(sync ?? -1, 9);
    expect(unawaited ?? 0).toBeLessThan(sync ?? 0);
  });

  it("inherits the downstream service's failure once awaited, exactly as a sync downstream call would", () => {
    // 8x saturates db (see "saturation" above), which is what gives it a
    // nonzero failure rate for the caller to inherit or not.
    const sync = solve(at(8, syncDesign), components).nodes.api?.errorRate;
    const awaited = solve(at(8, awaitedDesign), components).nodes.api?.errorRate;
    const unawaited = solve(at(8, unawaitedDesign), components).nodes.api?.errorRate;

    expect(awaited).toBeCloseTo(sync ?? -1, 9);
    expect(unawaited ?? 0).toBeLessThan(sync ?? 0);
  });

  it("leaves load entirely unaffected — awaited changes the walk, never what db is offered", () => {
    const offeredRps = (design: Design) => solve(at(4, design), components).nodes.db?.offeredRps;

    expect(offeredRps(awaitedDesign)).toBeCloseTo(offeredRps(unawaitedDesign) ?? -1, 9);
    expect(offeredRps(awaitedDesign)).toBeCloseTo(offeredRps(syncDesign) ?? -1, 9);
  });

  it("reports callerWaitMs and setsCallerWait only once awaited", () => {
    const waitOn = (design: Design) => solve(at(1, design), components).edges["api-db"];

    expect(waitOn(unawaitedDesign)?.callerWaitMs).toBeUndefined();
    expect(waitOn(unawaitedDesign)?.setsCallerWait).toBeUndefined();
    expect(waitOn(awaitedDesign)?.callerWaitMs).toBeDefined();
    expect(waitOn(awaitedDesign)?.setsCallerWait).toEqual({ p50: true, p99: true });
  });

  it("is a no-op on a sync edge, rather than rejected", () => {
    const plain = solve(at(1, syncDesign), components);
    const withAwaitedTrue = solve(at(1, designWith({ mode: "sync", awaited: true })), components);

    expect(withAwaitedTrue.nodes.api?.latencyP99Ms).toBeCloseTo(
      plain.nodes.api?.latencyP99Ms ?? -1,
      9,
    );
  });

  it("narrows the async-latency model limit's caption once awaited", () => {
    const unawaitedCaption = toModelLimits(unawaitedDesign.edges[1] as Edge).find(
      (limit) => limit.id === "async-latency",
    )?.caption;
    const awaitedCaption = toModelLimits(awaitedDesign.edges[1] as Edge).find(
      (limit) => limit.id === "async-latency",
    )?.caption;

    expect(unawaitedCaption).toContain("the caller does not wait on this");
    // The load on the consumer is solved (MODEL.md §3.6), so the caption does not deny it.
    expect(unawaitedCaption).toContain("The consumer still gets its load.");
    expect(awaitedCaption).toContain("ARE in the caller's call wait");
  });
});

describe("backpressure", () => {
  /**
   * Twenty replicas is far more throughput than the traffic needs, so this app
   * server is comfortable by every measure except the one that matters: every
   * worker is blocked on a synchronous call to a store that answers slowly.
   *
   * The store answers each call and refuses none. A store at its rate does not
   * block its caller: a call it refuses returns at once and holds no thread.
   *
   * The concurrency is fixed low because occupancy runs on the MEAN wait —
   * a blocked node has to genuinely run out of workers, and the registry's
   * 128 slots per replica ride out this store's latency at any load.
   */
  const roomy = { api: 20, db: 6 };
  const slowStore = { serviceTimeP50Ms: 40, serviceTimeP99Ms: 80 };
  const tightWorkers = { concurrency: 32 };

  it("queues a node with throughput to spare when its downstream service is slow", () => {
    const result = solve(at(8, chain(roomy, slowStore, tightWorkers)), components);
    const api = result.nodes.api;
    if (!api) throw new Error("api should be in the result");

    expect(result.nodes.db?.status).toBe("healthy");
    // Comfortable on its own account — well under the shed threshold its own
    // component declares, which is the only utilisation line that means
    // anything now that the status has no throughput branch.
    expect(api.utilisation).toBeLessThan(REGISTRY.get("app-server")?.baseline?.shedAbove ?? 1);
    // And queueing anyway, because of what it is waiting for.
    expect(api.status).toBe("queueing");
    expect(api.backlog).toBeGreaterThan(0);
  });

  it("leaves the same node healthy once the downstream service has room", () => {
    // The control. Same app server, same traffic, same utilisation — only the
    // datastore changes, and that alone is what flips the caller. Without this
    // the test above would also pass if `queueing` came from somewhere else.
    // The room takes shards as well as replicas: ten replicas of a four-shard
    // store cap at the leader bound, which is exactly the load this chain
    // offers at 8×.
    const relieved = solve(at(8, chain(roomy, undefined, tightWorkers)), components);
    const strained = solve(at(8, chain(roomy, slowStore, tightWorkers)), components);

    expect(relieved.nodes.api?.utilisation).toBeCloseTo(strained.nodes.api?.utilisation ?? 0, 6);
    expect(relieved.nodes.db?.status).not.toBe("saturated");
    expect(relieved.nodes.api?.status).toBe("healthy");
  });

  it("drains a skewed store's queue at one replica's rate, not the fleet's", () => {
    /*
     * A queue is per replica — twice the machines is twice the queue and the
     * same drain time — and that cancellation is what the skew term broke: the
     * slots scaled with the fleet while `effectiveRps` was held down to what a
     * hot shard can reach, so adding replicas made the plateau LONGER. It is
     * `queueDepth / replicaCapacityRps` now, which is the same number at every
     * fleet size. scope-simulation-audit N5
     *
     * Driven past capacity so the queue is actually full and the drain is the
     * number being read, rather than the congestion factor.
     */
    const skewed = { shards: 8, keySkew: 0.9, queueCapacity: 200 };
    const drainOf = (dbReplicas: number) =>
      solve(at(8, chain({ api: 20, db: dbReplicas }, skewed)), components).nodes.db
        ?.latencyP99BreakdownMs?.queueingMs ?? 0;

    // Full, or this measures the congestion branch and proves nothing.
    expect(solve(at(8, chain({ api: 20, db: 1 }, skewed)), components).nodes.db?.status).toBe(
      "saturated",
    );
    expect(drainOf(1)).toBeGreaterThan(0);
    expect(drainOf(4)).toBeCloseTo(drainOf(1), 9);
  });

  it("measures occupancy against replicas, not against one of them", () => {
    // `concurrency` is per replica — `Baseline` says so — and using it raw
    // made a six-replica service look six times more crowded than it was.
    // Tightened to four slots so the single replica genuinely overflows and has
    // a queue to show: it was 64 while a caller's wait carried single-server
    // congestion, and a 36-way-parallel app server holds far fewer requests at
    // the same load. The subject is unchanged — what is being compared is one
    // replica against twelve, not the absolute depth.
    const few = solve(at(1, chain({ api: 1, db: 1 }, undefined, { concurrency: 4 })), components);
    const many = solve(at(1, chain({ api: 12, db: 1 }, undefined, { concurrency: 4 })), components);

    expect(few.nodes.api?.backlog ?? 0).toBeGreaterThan(many.nodes.api?.backlog ?? 0);
  });

  it("charges a slow minority request class only the traffic it carries", () => {
    // Little's Law summed over request classes, `L = Σ λ_c W_c`, rather than the
    // total served rate against the worst request class's wait.
    //
    // The api below serves 16,000 rps on 640 threads, and its worst request class
    // waits more than 40ms at the median. On the total rate that is more than
    // 640 requests held, and the node would read full. Summed over request classes
    // it holds fewer than 640, because nine in ten of its requests carry a 5ms
    // timeout on the store. With every request slow, the same node does fill
    // its pool, and then it serves less: a full pool caps what its node serves.
    const base = chain(roomy, slowStore, tightWorkers);
    const storeEdge = base.edges[1];
    if (!storeEdge) throw new Error("the chain should have an api → db edge");

    const design: Design = {
      ...base,
      edges: [base.edges[0] as Edge, { ...storeEdge, timeoutMs: { byRequestClass: { fast: 5 } } }],
    };
    const slowRequestClass = { id: "slow", label: "Slow", entryNodeId: "client" };

    const allSlow = solve(
      {
        ...at(8, design),
        workload: { rps: 2000, requestClasses: [{ ...slowRequestClass, traffic: { share: 1 } }] },
      },
      components,
    );
    const mostlyFast = solve(
      {
        ...at(8, design),
        workload: {
          rps: 2000,
          requestClasses: [
            { id: "fast", label: "Fast", entryNodeId: "client", traffic: { share: 0.9 } },
            { ...slowRequestClass, traffic: { share: 0.1 } },
          ],
        },
      },
      components,
    );

    const mostlyFastApi = mostlyFast.nodes.api;
    const allSlowApi = allSlow.nodes.api;
    const heldOnTheTotalRate = ((mostlyFastApi?.latencyP50Ms ?? 0) * 16000) / 1000;

    expect(mostlyFastApi?.throughputRps).toBeCloseTo(16000, 6);
    expect(heldOnTheTotalRate).toBeGreaterThan(640);
    expect(mostlyFastApi?.loadStatus).toBe("healthy");
    expect(allSlowApi?.throughputRps).toBeLessThan(allSlowApi?.offeredRps ?? 0);
  });
});

describe("a cache on the read path", () => {
  const cachedChain = (hitRate: number, dbReplicas = 1): Design => ({
    title: "Cached",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "cache", componentId: "cache", replicas: 1, params: { hitRate } },
      { id: "db", componentId: "nosql-store", replicas: dbReplicas },
    ],
    edges: [edge("client-cache", "client", "cache"), edge("cache-db", "cache", "db")],
  });

  it("keeps the store in the tail and out of the median", () => {
    // The latency a cache buys, on the track where it buys it. 15% of
    // requests miss — far more than the 1% the p99 asks about, so the tail
    // still pays the store; far less than the 50% the median asks about, so
    // the typical request never leaves the cache. Before the reach gate the
    // p50 charged every request the store's latency, and a cache visibly
    // helped throughput while appearing to buy no latency at all.
    const result = solve(at(1, cachedChain(0.85)), components);
    const dbP99 = result.nodes.db?.latencyP99Ms ?? 0;

    expect(result.system.p99).toBeGreaterThan(dbP99);
    expect(result.system.p50).toBeLessThan(2);
  });

  it("returns the store to the median once most requests miss", () => {
    // The gate's own control: at a 40% hit rate the majority of requests DO
    // reach the store, and the median honestly includes it.
    const mostlyMisses = solve(at(1, cachedChain(0.4)), components);

    expect(mostlyMisses.system.p50).toBeGreaterThan(3);
  });

  it("exposes only the misses to a dead store", () => {
    // Law of total probability, visible: the 85% of reads served from cache
    // do not care that the store is down. Before reach-weighting the cache
    // inherited the store's failure whole, and a dead store failed reads it
    // never saw.
    const result = solve(at(1, cachedChain(0.85, 0)), components);

    expect(result.nodes.db?.status).toBe("down");
    expect(result.nodes.cache?.errorRate ?? 0).toBeGreaterThan(0.14);
    expect(result.nodes.cache?.errorRate ?? 1).toBeLessThan(0.16);
  });

  it("does not absorb a write request class", () => {
    // `cache.yaml`'s own words: "Does not help writes — every write still
    // reaches the datastore behind it." The model said otherwise for as long
    // as a request class was an opaque id and `hitRate` was one number — a write
    // request class would have been absorbed at the read hit rate, and the rule
    // that quotes that line would have fired on a board whose numbers
    // contradicted it.
    const halfWrites: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        { id: "read", label: "Reads", entryNodeId: "client", traffic: { share: 0.5 } },
        {
          id: "write",
          label: "Writes",
          entryNodeId: "client",
          traffic: { share: 0.5 },
          kind: "write",
        },
      ],
    };
    const result = solve({ ...at(1, cachedChain(0.85)), workload: halfWrites }, components);

    // Every write reaches the store; 15% of reads do. So of 2000 rps offered
    // at the cache, the store sees 1000 + 150 rather than 15% of everything.
    expect(result.nodes.db?.offeredRps ?? 0).toBeCloseTo(1150, 0);
    expect(result.nodes.db?.byRequestClass?.write?.offeredRps ?? 0).toBeCloseTo(1000, 0);
    expect(result.nodes.db?.byRequestClass?.read?.offeredRps ?? 0).toBeCloseTo(150, 0);
  });

  it("still absorbs a request class that declares no kind", () => {
    // The default that keeps every workload written before `kind` existed
    // meaning exactly what it meant. Absent is read, not unknown.
    const untyped: WorkloadInput = {
      rps: 2000,
      requestClasses: [
        { id: "legacy", label: "Traffic", entryNodeId: "client", traffic: { share: 1 } },
      ],
    };
    const result = solve({ ...at(1, cachedChain(0.85)), workload: untyped }, components);

    expect(result.nodes.db?.offeredRps ?? 0).toBeCloseTo(300, 0);
  });
});

describe("reads and partitions", () => {
  /*
   * **A shard serialises WRITES, and this block used to say it serialised
   * everything.** Until 2026-08-31 replicas helped a sharded store only up to
   * one machine per shard, on reads as well — while an unsharded store was
   * exempted from the same bound. Two readings of who serves a read in one
   * function, and the consequence was that splitting a store into two
   * partitions quartered its read capacity and splitting it into sixteen gave
   * the capacity back.
   *
   * A partition is readable from every machine holding a copy of it, so reads
   * scale with `replicas` and partitioning does not subtract. What one leader
   * serialises is charged as `writeCostMultiplier` instead — see the block
   * below on writes. scope-sharding §8.
   */
  const utilisationAt = (dbReplicas: number, dbParams?: Record<string, number>) =>
    solve(at(8, chain({ api: 20, db: dbReplicas }, dbParams)), components).nodes.db?.utilisation ??
    0;

  it("lets replicas help linearly, with no ceiling from the shard count", () => {
    expect(utilisationAt(2)).toBeCloseTo(utilisationAt(4) * 2, 6);
    expect(utilisationAt(8)).toBeCloseTo(utilisationAt(4) / 2, 6);
    expect(utilisationAt(64)).toBeCloseTo(utilisationAt(4) / 16, 6);
  });

  it("does not change what reads can reach when the shard count moves", () => {
    // Partitioning is a write-side decision. The same eight machines answer the
    // same reads whether the keyspace is cut into four pieces or eight.
    expect(utilisationAt(8, { shards: 8 })).toBeCloseTo(utilisationAt(8), 6);
    expect(utilisationAt(8, { shards: 64 })).toBeCloseTo(utilisationAt(8), 6);
  });

  it("scales a stateless service with replicas too, which it always did", () => {
    const few = solve(at(8, chain({ api: 6, db: 1 })), components);
    const many = solve(at(8, chain({ api: 12, db: 1 })), components);

    expect(many.nodes.api?.utilisation).toBeCloseTo((few.nodes.api?.utilisation ?? 0) / 2, 6);
  });

  it("names no shard term in the derivation for an evenly-keyed store", () => {
    // `min(replicas, shards)` is gone from the equation entirely: there is no
    // bound left for it to describe, and a term that never moves the number is
    // a term that misdescribes it.
    const bound = solve(at(8, chain({ api: 20, db: 10 })), components);

    expect(bound.nodes.db?.derivation?.equation).toBe(
      "utilisation = offered / (replicas × replicaCapacityRps)",
    );
  });
});

describe("the pair of each request type", () => {
  /*
   * A28. The headline takes each quantile's maximum over the types on its own,
   * so its p50 and its p99 can belong to two different types. `byRequestClass` is
   * each type's own pair, which a header that names the type has to show.
   */
  const readsAndWrites: WorkloadInput = {
    rps: 1000,
    requestClasses: [
      { id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 0.8 } },
      {
        id: "writes",
        label: "Writes",
        entryNodeId: "client",
        traffic: { share: 0.2 },
        kind: "write",
      },
    ],
  };
  const cached: Design = {
    title: "Cached",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "cache", componentId: "cache", replicas: 2 },
      { id: "db", componentId: "nosql-store", replicas: 3 },
    ],
    edges: [edge("client-cache", "client", "cache"), edge("cache-db", "cache", "db")],
  };
  const result = solve(
    { design: cached, workload: readsAndWrites, registryVersion: "test", trafficFactor: 1 },
    components,
  );

  it("gives each type its own pair", () => {
    const { reads, writes } = result.system.byRequestClass;

    // A write passes the cache, so even its median pays the store. Most reads
    // never leave the cache.
    expect(writes?.p50 ?? 0).toBeGreaterThan(reads?.p50 ?? Infinity);
  });

  it("keeps the headline as the maximum over the types, when each type enters at one node", () => {
    const pairs = Object.values(result.system.byRequestClass);

    expect(Math.max(...pairs.map((pair) => pair.p99))).toBe(result.system.p99);
    expect(Math.max(...pairs.map((pair) => pair.p50))).toBe(result.system.p50);
  });
});

describe("the median of a node", () => {
  /*
   * The walk computes a median for each node and each request type, and the
   * node state published the tail only. A user who types the p50 of a
   * dashboard beside a node needs the p50 of the board to compare it with
   * (A59). The field publishes a number that the walk already had. No other
   * number moves.
   */
  it("is the median of the system at the node where the one request type enters", () => {
    const result = solve(at(1), components);

    expect(result.nodes["api"]?.latencyP50Ms).toBe(result.system.p50);
    expect(result.nodes["api"]?.latencyP99Ms).toBe(result.system.p99);
  });

  it("is below the tail of the same node", () => {
    const result = solve(at(1), components);

    Object.values(result.nodes).forEach((node) => {
      expect(node.latencyP50Ms).toBeLessThanOrEqual(node.latencyP99Ms);
    });
    expect(result.nodes["db"]?.latencyP50Ms).toBeGreaterThan(0);
  });

  it("is the median of the request type that sets the tail, so the pair is of one type", () => {
    const readsAndWrites: WorkloadInput = {
      rps: 1000,
      requestClasses: [
        { id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 0.8 } },
        {
          id: "writes",
          label: "Writes",
          entryNodeId: "client",
          traffic: { share: 0.2 },
          kind: "write",
        },
      ],
    };
    const cached: Design = {
      title: "Cached",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "cache", componentId: "cache", replicas: 2 },
        { id: "db", componentId: "nosql-store", replicas: 3 },
      ],
      edges: [edge("client-cache", "client", "cache"), edge("cache-db", "cache", "db")],
    };
    const result = solve(
      { design: cached, workload: readsAndWrites, registryVersion: "test", trafficFactor: 1 },
      components,
    );
    const pairs = Object.values(result.system.byRequestClass);
    const slowest = pairs.reduce((worst, pair) => (pair.p99 > worst.p99 ? pair : worst));

    expect(result.nodes["cache"]?.latencyP99Ms).toBe(slowest.p99);
    expect(result.nodes["cache"]?.latencyP50Ms).toBe(slowest.p50);
  });

  it("is the declared median for a node that no traffic reaches, as the tail is the declared tail", () => {
    const idle: Design = {
      ...chain(),
      nodes: [...chain().nodes, { id: "spare", componentId: "app-server", replicas: 1 }],
    };
    const declared = REGISTRY.get("app-server")?.baseline.serviceTimeMs;
    const spare = solve(at(1, idle), components).nodes["spare"];

    expect(spare?.latencyP50Ms).toBe(declared?.p50);
    expect(spare?.latencyP99Ms).toBe(declared?.p99);
  });
});

describe("the headline availability", () => {
  it("is the walked failure at the entry, not hop-counted shedding", () => {
    // One entry, one request class: the system's error rate IS the client's — the
    // chance a request that entered ultimately failed. The old headline
    // summed offered−served over every node, which counted a request once
    // per hop and never saw baseErrorRate or timeouts at all.
    const result = solve(at(1), components);

    expect(result.system.errorRate).toBeCloseTo(result.nodes.client?.errorRate ?? -1, 9);
    expect(result.system.availability).toBeCloseTo(1 - result.system.errorRate, 9);
  });

  it("sees the base error rates a healthy chain still carries", () => {
    // At 1× nothing sheds and nothing times out, and the registry still
    // declares that nothing is perfect — 5 in 10,000 at the app server, 1 in
    // 10,000 at the store, the store's tripled by the fan-out. The old
    // headline read exactly 100.0% here, which is an availability claim no
    // engineer would let a tool make about their system.
    const result = solve(at(1), components);

    expect(result.system.errorRate).toBeGreaterThan(0.0005);
    expect(result.system.errorRate).toBeLessThan(0.002);
  });

  it("collapses when a fanned-out dependency sheds", () => {
    // Three queries per request into a store that sheds 42% of what it is
    // offered: the request needs all three, so a request the api starts
    // succeeds with the third power of one query's chance, 0.2 — the exposure
    // fan-out actually buys. The api's full pool refuses a fifth on top.
    const result = solve(at(4), components);

    expect(result.system.errorRate).toBeGreaterThan(0.8);
  });
});

describe("cost", () => {
  it("is the registry's weight times replicas, per node", () => {
    const result = solve(at(1), components);

    // client states no costUnits — nothing is provisioned for a
    // traffic source, the same reason it states no replicaCapacityRps.
    expect(result.nodes.client?.costUnits).toBe(0);
    // app-server: 1.0 × 6 replicas.
    expect(result.nodes.api?.costUnits).toBe(6);
    // nosql-store: 2.5 × 1 replica.
    expect(result.nodes.db?.costUnits).toBe(2.5);
  });

  it("totals the fleet regardless of how much load it carries", () => {
    // Provisioned, not served — a reading over the design, not the fixed
    // point. Every other headline in this file moves with trafficFactor;
    // this one must not.
    const quiet = solve(at(1), components);
    const saturated = solve(at(8), components);

    expect(quiet.system.costUnits).toBe(8.5);
    expect(saturated.system.costUnits).toBe(8.5);
  });
});

describe("a fleet that answers the traffic", () => {
  /**
   * The mode the model did not have: every node was a FIXED fleet, so a spike
   * was answered by shedding and the bill never moved. Both behaviours are real
   * and the design says which — absent `autoscale` is the fixed one, which is
   * why the suite above still reads exactly as it did.
   *
   * What autoscaling is worth here is not that the numbers improve. It is that
   * the tier which CANNOT grow stops hiding behind the one that can.
   */
  const withPolicy = (): Design => {
    const base = chain({ api: 6, db: 1 });
    return {
      ...base,
      nodes: base.nodes.map((node) =>
        node.id === "api" ? { ...node, autoscale: { maxReplicas: 60 } } : node,
      ),
    };
  };

  it("is identical to a fixed fleet while the load fits inside the floor", () => {
    // Nothing to add yet, so nothing added — which is what keeps a policy from
    // moving a design that was comfortable.
    const fixed = solve(at(1), components);
    const scaling = solve(at(1, withPolicy()), components);

    expect(scaling.nodes.api?.replicas).toBe(6);
    expect(scaling.system.costUnits).toBe(fixed.system.costUnits);
    expect(scaling.system.p99).toBeCloseTo(fixed.system.p99, 9);
  });

  it("grows the fleet, and the bill with it", () => {
    const fixed = solve(at(8), components);
    const scaling = solve(at(8, withPolicy()), components);

    expect(scaling.nodes.api?.replicas).toBeGreaterThan(6);
    // The whole point of the third item on `ROADMAP.md`'s sizing list: the
    // traffic slider used to move latency and errors and never the bill.
    expect(scaling.system.costUnits).toBeGreaterThan(fixed.system.costUnits);
  });

  it("charges the checkout starter more at 8× than at 1×, because its load balancer, API tier and mailer autoscale", () => {
    const scenario = buildScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus no longer carries checkout.fan-out");
    const design = buildScenarioStarterDesign(scenario);
    const solveAt = (trafficFactor: number) =>
      solve(
        { design, workload: scenario.workload, registryVersion: "test", trafficFactor },
        components,
      );

    expect(solveAt(8).system.costUnits).toBeGreaterThan(solveAt(1).system.costUnits);
  });

  it("reports the fleet it ran, not the one that was declared", () => {
    // The board reads this. A card showing six while the solver charged for
    // thirty would be the UI implying something the model does not say.
    const scaling = solve(at(8, withPolicy()), components);

    expect(scaling.nodes.api?.replicas).toBe(
      Math.ceil((scaling.nodes.api?.offeredRps ?? 0) / (3000 * 0.7)),
    );
  });

  it("buys nothing when the wall is behind it", () => {
    /*
     * `api` grows 6 → 8 in front of `db`, one replica behind a fan-out of
     * three. The store sheds the same share either way, so the error rate does
     * not move, and the p99 falls by 2%: the extra replicas buy back the api's
     * own congestion and nothing behind it.
     *
     * So the reading is "you can pay 24% more for 2%", which says which tier
     * to touch.
     */
    const fixed = solve(at(8), components);
    const scaling = solve(at(8, withPolicy()), components);

    expect(scaling.nodes.api?.replicas).toBe(8);
    expect(scaling.system.p99).toBeLessThan(fixed.system.p99);
    expect(scaling.system.p99).toBeGreaterThan(fixed.system.p99 * 0.97);
    expect(scaling.system.errorRate).toBeCloseTo(fixed.system.errorRate, 9);
    expect(scaling.system.costUnits).toBeGreaterThan(fixed.system.costUnits);

    expect(scaling.nodes.db?.replicas).toBe(1);
    expect(scaling.nodes.db?.status).toBe("saturated");
  });

  it("stops at the ceiling it was given", () => {
    // Seven, not the eight the load asks for — so the ceiling binds, and the
    // latency it does not buy back is what a stated limit costs. The store has
    // eight replicas, so the api is the tier that is short.
    const base = chain({ api: 6, db: 8 });
    const withCeiling = (maxReplicas: number): Design => ({
      ...base,
      nodes: base.nodes.map((node) =>
        node.id === "api" ? { ...node, autoscale: { maxReplicas } } : node,
      ),
    });
    const capped = solve(at(8, withCeiling(7)), components);
    const uncapped = solve(at(8, withCeiling(60)), components);

    expect(capped.nodes.api?.replicas).toBe(7);
    expect(uncapped.nodes.api?.replicas).toBe(8);
    expect(capped.system.p99).toBeGreaterThan(uncapped.system.p99);
  });

  it("keeps the larger fleet where a replica takes away the load that asked for it", () => {
    /*
     * Below its step the store times out and is retried, so the next round
     * offers it more than its load. Above it, a second replica stops most of
     * the retries, so the next round offers it less. No fleet is a fixed point
     * at 0.54×, and the solve ran out of rounds as `oscillating`. A scaler
     * with a lower threshold to scale in holds the second replica, and so does
     * the solve. MODEL.md §8 item 30.
     */
    const design: Design = {
      title: "An autoscaled chain with retries",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        {
          id: "api",
          componentId: "app-server",
          replicas: 2,
          autoscale: { maxReplicas: 16 },
        },
        { id: "db", componentId: "sql-store", replicas: 1, autoscale: { maxReplicas: 8 } },
      ],
      edges: [
        edge("e1", "client", "api"),
        { ...edge("e2", "api", "db"), timeoutMs: 40, retry: { attempts: 3 } },
      ],
    };
    const result = solve(
      { design, workload: benchWorkload, registryVersion: "test", trafficFactor: 0.54 },
      components,
    );

    expect(result.status).toBe("converged");
    expect(result.nodes.db?.replicas).toBe(2);
    expect(result.nodes.db?.status).toBe("healthy");
  });

  /** `checkout.fan-out` with one node at another count of replicas. */
  const solveCheckout = (edit: { nodeId: string; replicas: number; trafficFactor: number }) => {
    const scenario = buildScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus no longer carries checkout.fan-out");
    const seed = buildScenarioStarterDesign(scenario);

    return solve(
      {
        design: {
          ...seed,
          nodes: seed.nodes.map((node) =>
            node.id === edit.nodeId ? { ...node, replicas: edit.replicas } : node,
          ),
        },
        workload: scenario.workload,
        registryVersion: "test",
        trafficFactor: edit.trafficFactor,
      },
      components,
    );
  };

  it("gives no floor to a fleet that rose and fell only on the way to the step", () => {
    /*
     * `checkout.fan-out` with the ledger at 4 replicas has no steady state at
     * 15×. The fleet of `orders` goes between 8 and 9 for the full first pass,
     * and it keeps 9. The fleet of the mailer goes 18, 3, 5, 7, 8, 7, 7 and
     * then stays on 6, which is what its load asks for. A floor that read
     * those first rounds gave it 8. `MODEL.md` §8 item 30.
     */
    const result = solveCheckout({ nodeId: "ledger", replicas: 4, trafficFactor: 15 });

    expect(result.status).toBe("converged");
    expect(result.nodes.orders?.replicas).toBe(9);
    expect(result.nodes.mailer?.replicas).toBe(6);
  });

  it("takes a last pass on the declared fleet where a floor does not settle the solve", () => {
    /*
     * `checkout.fan-out` with `edge` at 4 replicas has no steady state at 22×.
     * `orders` and `history` fill the ledger, and the pass that shares it gives
     * `orders` a rate that its ceiling search does not. A fleet rises and falls
     * on the way, and a floor does not settle that solve. `MODEL.md` §8 item 32.
     */
    const result = solveCheckout({ nodeId: "edge", replicas: 4, trafficFactor: 22 });

    expect(result.status).toBe("converged");
    expect(result.iterations).toBeGreaterThan(2 * 64);
    expect(result.iterations).toBeLessThanOrEqual(3 * 64);
    expect(result.nodes.orders?.throughputRps).toBeCloseTo(7050, -1);
  });

  it("takes a last pass where no fleet moved and a full shared node leaves no steady state", () => {
    const result = solveCheckout({ nodeId: "orders", replicas: 8, trafficFactor: 4.75 });

    expect(result.status).toBe("converged");
    expect(result.iterations).toBeGreaterThan(64);
    expect(result.iterations).toBeLessThanOrEqual(2 * 64);
  });

  it("gives a scaler that adds no replica the answer of a fixed fleet", () => {
    /*
     * `checkout.fan-out` with `orders` at 16 replicas, at 6.75×. The pool of
     * `orders` waits on two stores that shed, and it lets through less than it
     * is offered. MODEL.md §8 item 31.
     */
    const scenario = buildScenarioRegistry().get("checkout.fan-out");
    if (!scenario) throw new Error("the corpus no longer carries checkout.fan-out");
    const seed = buildScenarioStarterDesign(scenario);
    const withOrders = (orders: (node: Design["nodes"][number]) => Design["nodes"][number]) =>
      solve(
        {
          design: {
            ...seed,
            nodes: seed.nodes.map((node) => (node.id === "orders" ? orders(node) : node)),
          },
          workload: scenario.workload,
          registryVersion: "test",
          trafficFactor: 6.75,
        },
        components,
      );
    const scaled = withOrders((node) => ({ ...node, replicas: 16 }));
    const fixed = withOrders(({ autoscale: _autoscale, ...node }) => ({ ...node, replicas: 16 }));

    expect(scaled.status).toBe("converged");
    expect(fixed.status).toBe("converged");
    expect(scaled.nodes.orders?.replicas).toBe(16);
    expect(scaled.nodes.orders?.throughputRps).toBe(fixed.nodes.orders?.throughputRps);
    expect(scaled.nodes.orders?.throughputRps).toBeLessThan(scaled.nodes.orders?.offeredRps ?? 0);
  });
});

describe("derivations", () => {
  it("shows its working for every node", () => {
    const result = solve(at(8), components);
    const trace = result.nodes.db?.derivation;
    if (!trace) throw new Error("every node should carry a derivation");

    expect(trace.equation).toContain("utilisation");
    expect(trace.terms.map((term) => term.label)).toContain("replicaCapacityRps");
    expect(trace.result).toBeCloseTo(result.nodes.db?.utilisation ?? 0, 6);
  });

  it("names the edges that brought the load, largest first", () => {
    const result = solve(at(8), components);
    const contributors = result.nodes.db?.derivation?.contributors ?? [];

    expect(contributors[0]?.edgeId).toBe("api-db");
    expect(contributors[0]?.sharePct).toBeCloseTo(100, 6);
  });
});

describe("a cache in front of the store", () => {
  const cache: ComponentDefinition = {
    schema: "kzkt/component@1",
    id: "cache.test",
    title: "Cache",
    archetype: "cache",
    category: "storage",
    summary: "A cache, for testing that only misses reach the origin.",
    ports: { in: [{ key: "reads", label: "Reads" }], out: [{ key: "misses", label: "Misses" }] },
    params: [],
    baseline: {
      replicaCapacityRps: 100000,
      hitRate: 0.9,
      confidence: {
        replicaCapacityRps: { tier: "estimate" },
        hitRate: { tier: "estimate" },
      },
    },
  };

  it("passes only the misses through", () => {
    const withCache: Design = {
      ...chain(),
      nodes: [...chain().nodes, { id: "cache", componentId: "cache.test", replicas: 1 }],
      edges: [
        edge("client-api", "client", "api"),
        edge("api-cache", "api", "cache", 3),
        edge("cache-db", "cache", "db"),
      ],
    };

    const result = solve(
      { ...at(1), design: withCache },
      { components: new Map([...REGISTRY, [cache.id, cache]]) },
    );

    expect(result.nodes.cache?.offeredRps).toBeCloseTo(6000, 6);
    // 90% hit rate, so the store sees a tenth of what the cache did.
    expect(result.nodes.db?.offeredRps).toBeCloseTo(600, 6);
  });
});

describe("a cycle", () => {
  const mutualLoop = (apiToDb: Partial<Edge> = {}): Design => ({
    ...chain(),
    edges: [
      edge("client-api", "client", "api"),
      { ...edge("api-db", "api", "db", 2), ...apiToDb },
      edge("db-api", "db", "api", 2),
    ],
  });

  it("saturates both ends on LOAD, which converges", () => {
    // Each node can only serve what it can serve, so the loop is bounded by
    // capacity and load reaches a fixed point. A bad one — both ends fixed —
    // but a real answer rather than a runaway.
    const result = solve(at(1, mutualLoop()), components);

    expect(result.nodes.api?.status).toBe("saturated");
    expect(result.nodes.db?.status).toBe("saturated");
    expect(result.nodes.api?.utilisation).toBeCloseTo(1.3111111111111111, 12);
    expect(result.nodes.db?.utilisation).toBeCloseTo(2.85, 12);
  });

  it("reports the WAIT as unbounded, because nothing on the loop caps it", () => {
    // Load settles and latency does not, which is why they are two questions.
    // `api` waits for `db`, which waits for `api`; with no timeout anywhere,
    // each pass round the loop adds another trip and there is no fixed point
    // for the wait to reach.
    //
    // The number is still the one-trip floor — see the note in
    // `solver-parity.test.ts` — and it moved by 1.5% when congestion stopped
    // assuming one server. Both ends are saturated here, so each node's own
    // latency is its queue's drain time and the congestion factor barely
    // enters; that it moved at all is the sub-saturation legs of the trip.
    const result = solve(at(1, mutualLoop()), components);
    expect(result.nodes.client?.latencyP99Ms).toBeCloseTo(543.7007623650696, 9);

    expect(isConverged(result)).toBe(false);
    expect(result.findings.map((finding) => finding.ruleId)).toContain(
      "solve.sync-cycle-latency-unbounded",
    );
    // Named, so the panel can select them.
    const unbounded = result.findings.find(
      (each) => each.ruleId === "solve.sync-cycle-latency-unbounded",
    );
    expect(unbounded?.subjects.map((each) => each.id).sort()).toEqual(["api", "db"]);
  });

  it("reports the wait as unbounded where each lap multiplies it past the largest number", () => {
    // The fan-outs multiply the load and the wait in each round, so the load does not settle
    // either. The figures are the one-trip floor, as in the test above, and not Infinity.
    const multiplyingLoop: Design = {
      title: "A loop that multiplies its wait",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "cache", componentId: "cache", replicas: 1 },
        { id: "vectors", componentId: "vector-store", replicas: 4 },
        { id: "balancer", componentId: "load-balancer", replicas: 1 },
        { id: "topic", componentId: "pubsub-topic", replicas: 1 },
      ],
      edges: [
        { ...edge("client-cache", "client", "cache"), carries: ["reads"] },
        edge("cache-vectors", "cache", "vectors"),
        edge("balancer-topic", "balancer", "topic"),
        edge("vectors-topic", "vectors", "topic"),
        edge("cache-client", "cache", "client", 33.75),
        edge("topic-cache", "topic", "cache", 12.7),
      ],
    };
    const workload: WorkloadInput = {
      rps: 147,
      requestClasses: [
        {
          id: "writes",
          label: "Writes",
          entryNodeId: "balancer",
          traffic: { share: 0.739 },
          kind: "write",
        },
        { id: "reads", label: "Reads", entryNodeId: "client", traffic: { share: 0.541 } },
      ],
    };
    const result = solve(
      { design: multiplyingLoop, workload, registryVersion: "test" },
      components,
    );
    const waits = Object.values(result.nodes).flatMap((node) => [
      node.latencyP99Ms,
      node.latencyP99BreakdownMs?.queueingMs,
    ]);

    expect(waits.filter((wait) => !Number.isFinite(wait))).toEqual([]);
    expect(Number.isFinite(result.system.p99)).toBe(true);
    expect(isConverged(result)).toBe(false);
    expect(result.findings.map((finding) => finding.ruleId)).toContain(
      "solve.sync-cycle-latency-unbounded",
    );
  });

  it("converges the same loop the moment one leg declares a timeout", () => {
    // The repair the finding names, and the evidence it is a real one rather
    // than advice: 120ms on ONE edge of the loop bounds the whole wait, the
    // iteration converges in single-digit rounds, and nothing is reported.
    // The floor warning used to fire here too, on a cycle that was always
    // perfectly well-defined.
    const result = solve(at(1, mutualLoop({ timeoutMs: 120 })), components);

    expect(isConverged(result)).toBe(true);
    expect(result.iterations).toBeLessThan(10);
    expect(result.findings).toEqual([]);
    expect(result.nodes.client?.latencyP99Ms ?? 0).toBeCloseTo(335.66666666666663, 9);

    // The load figures are the untimed loop's, to the last bit — a timeout
    // changes what the caller waits, not what the callee is asked for.
    expect(result.nodes.db?.utilisation).toBe(
      solve(at(1, mutualLoop()), components).nodes.db?.utilisation,
    );
  });

  it("walks the whole loop once the wait is bounded, instead of stopping at one hop", () => {
    /*
     * The case the iteration is FOR, and the one a two-node loop cannot show.
     * `a -> b -> c -> a`, with the only timeout on the return leg, so the cycle
     * is bounded but not in a single step — `c` waits on `a`, which waits on
     * `b`, which waits on `c`.
     *
     * The old walk answered `c`'s re-entry into `a` with `a`'s own service time
     * and no downstream at all, so the entry node reported 280.6ms. Iterating
     * the wait gives 509.5ms: the floor was low by 81%, on a three-hop ring
     * with one timeout. This is the under-report the audit predicted, measured.
     */
    const ring: Design = {
      title: "Ring",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "a", componentId: "app-server", replicas: 40 },
        { id: "b", componentId: "app-server", replicas: 40 },
        { id: "c", componentId: "app-server", replicas: 40 },
      ],
      edges: [
        edge("client-a", "client", "a"),
        edge("a-b", "a", "b"),
        edge("b-c", "b", "c"),
        { ...edge("c-a", "c", "a"), timeoutMs: 300 },
      ],
    };

    const result = solve(at(1, ring), components);

    /*
     * Each hop is now its own service p99 plus whatever it waits on, and the
     * three fall out by hand: the ring runs at 35% utilisation, where 36-way
     * parallelism gives a congestion factor of 1.000, so nothing is inflated.
     *
     *   c = 45 + 300 = 345   its wait on `a` truncated by the return timeout
     *   b = 45 + 345 = 390
     *   a = 45 + 390 = 435
     *
     * The old numbers — 509.5 / 438.5 / 369.2 — were the same walk with every
     * hop scaled by `1/(1 − 0.35)`, which is what a single server would do and
     * these are not. That the arithmetic is now legible at all is the change:
     * a reader can check this ring on paper.
     *
     * Fifth decimal rather than ninth: the fixed point converges to a
     * tolerance, so the exact value carries a 5.6e-7 tail.
     */
    expect(result.nodes.a?.latencyP99Ms ?? 0).toBeCloseTo(435, 5);
    expect(result.nodes.b?.latencyP99Ms ?? 0).toBeCloseTo(390, 5);
    expect(result.nodes.c?.latencyP99Ms ?? 0).toBeCloseTo(345, 5);

    // Each hop is strictly more than the one it waits on — by exactly one
    // service time — which the truncated walk could not produce: it charged
    // `c` nothing for the trip back into the ring, so the three came out
    // nearly equal (280.6 / 278.7 / 278.7).
    expect(result.nodes.a?.latencyP99Ms ?? 0).toBeGreaterThan(result.nodes.b?.latencyP99Ms ?? 0);
    expect(result.nodes.b?.latencyP99Ms ?? 0).toBeGreaterThan(result.nodes.c?.latencyP99Ms ?? 0);
  });

  it("gives up rather than hanging when nothing in the loop has a ceiling", () => {
    // The guard earning its place. A client declares no `replicaCapacityRps`, so it
    // forwards whatever it is given and the loop grows without bound.
    const uncapped: Design = {
      ...chain(),
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "echo", componentId: "client", replicas: 1 },
      ],
      edges: [edge("client-echo", "client", "echo", 2), edge("echo-client", "echo", "client", 2)],
    };

    const result = solve(at(1, uncapped), components);

    expect(isConverged(result)).toBe(false);
    expect(result.status).toBe("diverging");
    expect(result.findings.map((finding) => finding.ruleId)).toContain("solve.did-not-converge");
    // The divergence-reducer fix: neither node in this loop declares a
    // capacity, so the old reducer named nothing (`subjects: []`). It now
    // falls back to the node carrying the most load.
    const divergingFinding = result.findings.find((f) => f.ruleId === "solve.did-not-converge");
    expect(divergingFinding?.subjects.length).toBeGreaterThan(0);
    expect(result.divergence?.nodeId).toBeTruthy();

    // Nothing here declares a ceiling, so the finding names the loop and every node on it. A growth
    // per pass is about the method rather than the design, so it is not quoted.
    expect(result.divergence?.kind).toBe("growth-per-iteration");
    expect(divergingFinding?.subjects.map((subject) => subject.id).sort()).toEqual([
      "client",
      "echo",
    ]);
    expect(divergingFinding?.message).toMatch(
      /send load to each other, and neither has a capacity limit, so the load grows with no end\.$/,
    );
  });

  it("quotes the capacity ratio instead when something does have a ceiling", () => {
    // The other arm of `Divergence`, reached through `solve` rather than
    // through `divergenceAt` directly. It needs a design that both fails to
    // settle AND contains a ceiling to measure against — so an uncapped loop
    // that runs away, feeding a capped node that drowns in it. A loop whose
    // own members all have ceilings settles into mutual saturation instead,
    // which is what `solve.did-not-converge` says in as many words.
    const runawayIntoCapped: Design = {
      ...chain(),
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "echo", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 1 },
      ],
      edges: [
        edge("client-echo", "client", "echo", 2),
        edge("echo-client", "echo", "client", 2),
        edge("client-api", "client", "api"),
      ],
    };

    const result = solve(at(1, runawayIntoCapped), components);
    const finding = result.findings.find((each) => each.ruleId === "solve.did-not-converge");

    expect(isConverged(result)).toBe(false);
    expect(result.divergence?.kind).toBe("over-capacity");
    expect(result.divergence?.nodeId).toBe("api");

    // Bounded, not quoted. Load doubles every round for 64 rounds, so the raw
    // ratio here is about 4e18 — digits that would claim a precision the last
    // pass does not have. `divergenceAt` still reports the real number; this is
    // the message declining to print all of it.
    expect(
      result.divergence?.kind === "over-capacity" && result.divergence.trafficIntensity,
    ).toBeGreaterThan(1000);
    expect(finding?.message).toMatch(/ is past 1000× its capacity\.$/);
  });
});

describe("a solve from a storm", () => {
  it("converges on the calm answer where nothing retries", () => {
    // With no retry, a node's load does not depend on what fails below it, so
    // a storm has nothing to hold it and the iteration comes down to the calm
    // answer.
    const calm = solve(at(8), components);
    const storm = solve(at(8), { ...components, from: "storm" });

    expect(isConverged(storm)).toBe(true);
    expect(storm.nodes.db?.offeredRps).toBeCloseTo(calm.nodes.db?.offeredRps ?? 0, 3);
  });

  it("holds a retry storm that the calm start never reaches", () => {
    // T7: three attempts of 40 ms into one SQL Store, at 2,000 rps. Calm, the
    // store holds. From a storm, each call uses its three attempts.
    const stalled: Design = {
      title: "Stall",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 4 },
        { id: "db", componentId: "sql-store", replicas: 1 },
      ],
      edges: [
        edge("client-api", "client", "api"),
        { ...edge("api-db", "api", "db"), timeoutMs: 40, retry: { attempts: 3 } },
      ],
    };
    const input = { ...at(1, stalled), workload: { ...at(1).workload, rps: 2000 } };
    const calm = solve(input, components);
    const storm = solve(input, { ...components, from: "storm" });

    expect(calm.nodes.db?.status).toBe("healthy");
    expect(storm.nodes.db?.status).toBe("saturated");
    expect(storm.nodes.db?.offeredRps).toBeCloseTo(6000, 0);
  });

  /**
   * In the event simulation, a stall of `d` for 2 s starts a storm that does not end at 3 attempts,
   * and one that ends at 2. MODEL.md §8 item 42.
   */
  describe("down a chain where the attempts multiply", () => {
    /** Threads that no load here fills, so that only the rate of `d` limits the chain. */
    const appServer = REGISTRY.get("app-server");
    if (!appServer) throw new Error("the registry should hold the app server");
    const baseline = { ...appServer.baseline, concurrency: 400_000 };
    const lastBaseline = { ...baseline, replicaCapacityRps: 23_000, queueCapacity: 23_000 };
    const chainComponents = new Map(REGISTRY)
      .set("wide", { ...appServer, id: "wide", baseline })
      .set("last", { ...appServer, id: "last", baseline: lastBaseline });

    const solveChain = (attempts: number, from: "calm" | "storm") => {
      const retriedEdge = (id: string, source: string, target: string): Edge => ({
        ...edge(id, source, target),
        timeoutMs: 100,
        retry: { attempts },
      });
      const design: Design = {
        title: "Retried chain",
        nodes: [
          { id: "client", componentId: "client", replicas: 1 },
          { id: "a", componentId: "wide", replicas: 4 },
          { id: "b", componentId: "wide", replicas: 4 },
          { id: "c", componentId: "wide", replicas: 8 },
          { id: "d", componentId: "last", replicas: 1 },
        ],
        edges: [
          edge("client-a", "client", "a"),
          retriedEdge("a-b", "a", "b"),
          retriedEdge("b-c", "b", "c"),
          retriedEdge("c-d", "c", "d"),
        ],
      };
      return solve(
        { ...at(1, design), workload: { ...at(1).workload, rps: 1000 } },
        { components: chainComponents, from },
      );
    };

    it("holds a storm of 27 attempts, which 20 times the calm load does not reach", () => {
      expect(solveChain(3, "calm").nodes.d?.status).toBe("healthy");

      const storm = solveChain(3, "storm");
      expect(storm.nodes.d?.status).toBe("saturated");
      expect(storm.nodes.d?.offeredRps).toBeCloseTo(27_000, 0);
    });

    it("recovers where the attempts multiply to less than the last node holds", () => {
      const storm = solveChain(2, "storm");
      expect(isConverged(storm)).toBe(true);
      expect(storm.nodes.d?.status).toBe("healthy");
    });
  });
});

describe("the derivation of a ceiling", () => {
  const pair = (callee: Design["nodes"][number], rps: number): SolveInput => ({
    ...at(1, {
      title: "Pair",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 4 },
        callee,
      ],
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
    }),
    workload: { ...buildDefaultWorkload("client"), rps },
  });
  const rebuilt = (node: NodeState | undefined): number => {
    const [threads = 0, ownWork = 0, callWait = 0, poolWait = 0] = (
      node?.ceilingDerivation?.terms ?? []
    ).map((term) => term.value);
    return (threads / (ownWork + callWait + poolWait)) * 1000;
  };

  it("names the call whose step holds the pool, with the wait for a thread", () => {
    // At 9,000 rps the store is held just below its rate. Each request then
    // waits for one of the api's 512 threads beyond its own hold.
    const result = solve(
      pair({ id: "db", componentId: "sql-store", replicas: 2 }, 9000),
      components,
    );
    const trace = result.nodes.api?.ceilingDerivation;

    expect(trace?.equation).toBe("ceiling = threads / (ownWork + callWait + poolWait)");
    expect(trace?.terms.map((term) => term.label)).toEqual([
      "threads",
      "ownWork",
      "callWait",
      "poolWait",
    ]);
    expect(trace?.terms[3]?.fromEdge).toBe("api-db");
    expect(result.edges["api-db"]?.holdsCallerPool).toBe(true);
    expect(rebuilt(result.nodes.api) / (trace?.result ?? 1)).toBeCloseTo(1, 6);
  });

  it("is threads over the holding time where a slow call holds the pool", () => {
    // 200 ms a request at a callee with room: the api's threads are all held,
    // and no node it calls is full.
    const result = solve(
      pair(
        {
          id: "db",
          componentId: "app-server",
          replicas: 20,
          params: { serviceTimeP50Ms: 200 },
        },
        4000,
      ),
      components,
    );
    const trace = result.nodes.api?.ceilingDerivation;

    expect(trace?.equation).toBe("ceiling = threads / (ownWork + callWait)");
    expect(trace?.terms.map((term) => term.label)).toEqual(["threads", "ownWork", "callWait"]);
    expect(rebuilt(result.nodes.api) / (trace?.result ?? 1)).toBeCloseTo(1, 2);
  });

  it("is absent where the pool has room", () => {
    const result = solve(at(1), components);

    expect(result.nodes.api?.ceilingDerivation).toBeUndefined();
    expect(result.edges["api-db"]?.holdsCallerPool).toBe(false);
  });
});

describe("retries and timeouts", () => {
  // Three tests below give the api 2,048 threads a replica, so its pool never
  // fills. A full pool caps what the api sends, and those three measure the
  // retry and the timeout alone.
  const wide = chain({ api: 6, db: 1 }, undefined, { concurrency: 2048 });
  const withApiDbEdge = (
    patch: Partial<Edge>,
    mode: Edge["mode"] = "sync",
    base: Design = chain(),
  ): Design => ({
    ...base,
    edges: [
      edge("client-api", "client", "api"),
      { ...edge("api-db", "api", "db", 3), mode, ...patch },
    ],
  });

  it("multiplies attempted load back into offered load, not just the display", () => {
    // At 8×, db is already saturated (see "saturation" above) — its own
    // shed rate is exactly the failure rate a retry policy on the edge into
    // it inherits, so retrying should visibly inflate what db is offered.
    const withoutRetry = solve(at(8, wide), components);
    const withRetry = solve(
      { ...at(8), design: withApiDbEdge({ retry: { attempts: 3 } }, "sync", wide) },
      components,
    );

    expect(withRetry.nodes.db?.offeredRps ?? 0).toBeGreaterThan(
      withoutRetry.nodes.db?.offeredRps ?? 0,
    );
    const edgeState = withRetry.edges["api-db"];
    expect(edgeState?.attemptedRps ?? 0).toBeGreaterThan(edgeState?.baseRps ?? 0);
    expect(isConverged(withRetry)).toBe(true);
  });

  it("produces a nonzero EdgeState.timeoutRate when a timeout is tight enough to bite", () => {
    // db is saturated at 8×, so its latency is its queue's drain time — 103ms
    // — and a 95ms timeout cuts into the distribution rather than sitting off
    // either end of it. It was 5ms against a latency "well over 1000ms", which
    // is what the old congestion produced; against 103ms a 5ms timeout expires
    // on every attempt and the rate fixes at exactly 1, which tests less than
    // this does. The assertion is that the rate is strictly interior.
    const result = solve({ ...at(8), design: withApiDbEdge({ timeoutMs: 95 }) }, components);

    const rate = result.edges["api-db"]?.timeoutRate ?? -1;
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThan(1);
  });

  it("treats an explicit attempts: 1 as a true no-op, identically to no retry policy at all", () => {
    // Invariant 3/6: absent `retry` means one attempt, never a registry-level
    // default — this is the mechanical check that the two are the same
    // number, not just similar ones.
    const absent = solve(at(8), components);
    const explicitOne = solve(
      { ...at(8), design: withApiDbEdge({ retry: { attempts: 1 } }) },
      components,
    );

    expect(explicitOne.nodes.db?.offeredRps).toBeCloseTo(absent.nodes.db?.offeredRps ?? 0, 6);
    expect(explicitOne.nodes.api?.latencyP99Ms).toBeCloseTo(absent.nodes.api?.latencyP99Ms ?? 0, 6);
  });

  it("drives a caller's error rate up when its downstream service saturates, with no retry policy anywhere", () => {
    // The step 3 acceptance criterion, verbatim: cascading failure is
    // emergent, not scripted, and does not require a retry policy to exist
    // anywhere in the design — `attempts: 1` still lets `getResidualErrorRate`
    // flow upward even though it leaves the load multiplier at exactly 1.
    const result = solve(at(8), components);
    const api = result.nodes.api;
    const apiDefault = REGISTRY.get("app-server");
    const baseErrorRate = apiDefault?.baseline.baseErrorRate ?? 0;
    if (!api) throw new Error("api should be in the result");

    // db is saturated at 8× (see "saturation" above) — api's error rate
    // should sit well above its own base rate, inheriting db's failure.
    expect(api.errorRate).toBeGreaterThan(baseErrorRate * 10);
  });

  it("stays close to a node's own base rate when nothing downstream is under real pressure", () => {
    // `db` never fully stops contributing — `baseErrorRate` is "failure
    // under no load at all," not zero — so this checks order of magnitude
    // against the saturated case, not bitwise equality against `api`'s own
    // quoted rate alone.
    const comfortable = solve(at(0.5), components).nodes.api?.errorRate ?? 0;
    const saturated = solve(at(8), components).nodes.api?.errorRate ?? 0;
    const apiDefault = REGISTRY.get("app-server");
    const baseErrorRate = apiDefault?.baseline.baseErrorRate ?? 0;

    expect(comfortable).toBeLessThan(saturated);
    expect(comfortable).toBeLessThan(baseErrorRate * 2);
  });

  it("lets an async edge's retries add load without adding to the caller's latency", () => {
    const withAsyncRetry = solve(
      { ...at(1), design: withApiDbEdge({ retry: { attempts: 3 }, timeoutMs: 5 }, "async") },
      components,
    );
    const asyncNoRetry = solve({ ...at(1), design: withApiDbEdge({}, "async") }, components);

    expect(withAsyncRetry.nodes.db?.offeredRps ?? 0).toBeGreaterThan(
      asyncNoRetry.nodes.db?.offeredRps ?? 0,
    );
    expect(withAsyncRetry.nodes.api?.latencyP99Ms).toBeCloseTo(
      asyncNoRetry.nodes.api?.latencyP99Ms ?? 0,
      6,
    );
  });

  it("stays finite on a cyclic design with a retry policy on one leg", () => {
    const loop: Design = {
      ...chain(),
      edges: [
        edge("client-api", "client", "api"),
        { ...edge("api-db", "api", "db", 2), retry: { attempts: 2 } },
        edge("db-api", "db", "api", 2),
      ],
    };

    const result = solve(at(1, loop), components);

    // Bounded in LOAD — the retry multiplier is capped by the attempt budget,
    // so the cycle cannot amplify past it. The wait is a different question and
    // this loop declares no timeout, so it has the same unbounded answer as the
    // one above; what this asserts is the half the test was written for.
    expect(result.nodes.api?.utilisation).toBeCloseTo(1.3111111111111111, 12);
    // 1.9994, not 2: the multiplier is the geometric series at this edge's
    // actual failure rate, which is just under 1 rather than at it.
    expect(result.edges["api-db"]?.amplification).toBeCloseTo(1.9994075828997033, 9);
  });

  it("converges on a design with single-digit total traffic", () => {
    // The opposite end of the range from the parity fixtures (500-48,000
    // rps) — checks CONVERGENCE_FLOOR_RPS doesn't strand a low-rps design.
    const tinyWorkload: SolveInput["workload"] = {
      rps: 5,
      requestClasses: [
        { id: "default", label: "tiny", entryNodeId: "client", traffic: { share: 1 } },
      ],
    };

    const result = solve(
      { design: chain(), workload: tinyWorkload, registryVersion: "test", trafficFactor: 1 },
      components,
    );

    expect(isConverged(result)).toBe(true);
  });

  it("never engages damping on an ordinary converging design", () => {
    // An iteration-count assertion, not a value one — damped iteration still
    // reaches the same fixed point, just slower, so a value-based check
    // alone would not catch an always-damped regression.
    expect(solve(at(1), components).iterations).toBeLessThanOrEqual(5);
  });

  /**
   * The storm itself is asserted in `tests/simulation/rule-corpus.test.ts` now, because it
   * became a rule. What belongs here is the number the rule matches on: a
   * settled solve where retried load genuinely multiplied.
   */
  it("amplifies load onto a saturated node when retries are declared", () => {
    const result = solve(
      { ...at(8), design: withApiDbEdge({ retry: { attempts: 3 } }, "sync", wide) },
      components,
    );

    expect(result.status).toBe("converged");
    expect(result.nodes.db?.status).toBe("saturated");
    expect(result.edges["api-db"]?.amplification ?? 0).toBeGreaterThan(1.5);
  });

  it("leaves amplification at 1 when nothing is retrying", () => {
    expect(solve(at(1), components).edges["api-db"]?.amplification).toBe(1);
  });

  it("discloses unmodelled backoff and jitter on the edge that declares them", () => {
    const limitsFor = (retry: Edge["retry"]): string[] =>
      toModelLimits({ ...edge("api-db", "api", "db", 3), retry }).map((limit) => limit.id);

    expect(limitsFor({ attempts: 2, backoff: "exponential" })).toContain("retry-backoff");
    expect(limitsFor({ attempts: 2, jitter: true })).toContain("retry-backoff");
    // `none` is modelled, so declaring it is not a limitation to disclose.
    expect(limitsFor({ attempts: 2 })).not.toContain("retry-backoff");
    expect(limitsFor({ attempts: 2, backoff: "none" })).not.toContain("retry-backoff");
  });

  it("lets a tight timeout lower the caller's latency while raising its error rate", () => {
    // The trade the tool exists to make visible, stated in Phase 2
    // step 5. Isolated from retry-driven load amplification on purpose — no
    // `retry` here, so `attempts` defaults to 1 and db sees identical load
    // either way; only the timeout's effect on the wait itself is measured.
    const withTimeout = solve(
      { ...at(8), design: withApiDbEdge({ timeoutMs: 5 }, "sync", wide) },
      components,
    );
    const withoutTimeout = solve(at(8, wide), components);

    expect(withTimeout.nodes.db?.offeredRps).toBeCloseTo(
      withoutTimeout.nodes.db?.offeredRps ?? 0,
      6,
    );
    expect(withTimeout.nodes.api?.latencyP99Ms ?? 0).toBeLessThan(
      withoutTimeout.nodes.api?.latencyP99Ms ?? 0,
    );
    expect(withTimeout.nodes.api?.errorRate ?? 0).toBeGreaterThan(
      withoutTimeout.nodes.api?.errorRate ?? 0,
    );
  });

  it("collapses the retry-aware wait to today's plain downstream latency when nothing is configured", () => {
    // `waitMsFor`'s identity case: no timeout means the full target latency,
    // no retry means `attempts × wait === wait`. Already implied by the
    // parity suite staying green, asserted directly here as the property it
    // actually is.
    const chained = solve(at(1), components).nodes.api?.latencyP99Ms ?? 0;
    const explicitNoRetry = solve(
      { ...at(1), design: withApiDbEdge({ retry: { attempts: 1 } }) },
      components,
    ).nodes.api?.latencyP99Ms;

    expect(explicitNoRetry).toBeCloseTo(chained, 6);
  });

  it("raises the caller's error rate when the same edge fans out wider", () => {
    // Qualitative check on the real solve, not the isolated formula (below,
    // in tests/resolve.test.ts): everything else held constant, only the
    // fan-out changes.
    const narrow: Design = {
      ...chain(),
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", 1)],
    };
    const wide: Design = {
      ...chain(),
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db", 3)],
    };

    const fanoutOne = solve({ ...at(0.5), design: narrow }, components);
    const fanoutThree = solve({ ...at(0.5), design: wide }, components);

    expect(fanoutThree.nodes.api?.errorRate ?? 0).toBeGreaterThan(
      fanoutOne.nodes.api?.errorRate ?? 0,
    );
  });
});

/**
 * `retry.storm` tells the user to set a Retry budget, and until 2026-08-30 `RetryPolicy.budget` was declared,
 * written to disk by the format, and read by nothing — so a user who took
 * the advice saw no number move.
 *
 * Every figure below was measured on this design, not derived by hand.
 */
describe("a retry budget", () => {
  const stormy = (budget?: number): Design => ({
    ...chain(),
    edges: [
      edge("client-api", "client", "api"),
      {
        ...edge("api-db", "api", "db", 3),
        // 8ms into a store that is well past its ceiling, so most calls lose
        // the race and the retries are real rather than nominal.
        timeoutMs: 8,
        retry: { attempts: 3, ...(budget === undefined ? {} : { budgetShare: budget }) },
      },
    ],
  });

  const solved = (budget?: number) => solve({ ...at(8), design: stormy(budget) }, components);

  it("holds amplification at exactly 1 + budget", () => {
    // 2.9985 unbudgeted — near the full three attempts, which is what a storm
    // fixed at its ceiling looks like.
    expect(solved().edges["api-db"]?.amplification ?? 0).toBeCloseTo(3, 4);

    expect(solved(0.5).edges["api-db"]?.amplification ?? 0).toBeCloseTo(1.5, 9);
    expect(solved(0.2).edges["api-db"]?.amplification ?? 0).toBeCloseTo(1.2, 9);
    expect(solved(0).edges["api-db"]?.amplification ?? 0).toBeCloseTo(1, 9);
  });

  it("takes the load back off the node the retries were landing on", () => {
    // 144,000 rps arriving against 48,000 of base, and the store at 1200%.
    //
    // Both used to fall a whisker short — 143,930 and 1199% — because the old
    // congestion pushed the store's latency past the edge's timeout and a
    // sliver of attempts were truncated before they landed. The budget is
    // `1 + 2` and the arithmetic now says so exactly, which is what the test
    // above is named for.
    expect(solved().edges["api-db"]?.attemptedRps ?? 0).toBeCloseTo(144000, -1);
    expect(solved().nodes.db?.utilisation ?? 0).toBeCloseTo(12, 3);

    // Half the retries the policy would have made: base plus exactly 50%.
    expect(solved(0.5).edges["api-db"]?.attemptedRps ?? 0).toBeCloseTo(72000, -1);
    expect(solved(0.5).nodes.db?.utilisation ?? 0).toBeCloseTo(6.0, 3);
  });

  it("leaves a design that declares none bit-identical", () => {
    // The identity the whole change rests on: `budget` is absent everywhere in
    // the corpus, so nothing shipped moves. Not `toBeCloseTo` — the same
    // number, to the last bit.
    const withoutField = solve({ ...at(8), design: stormy() }, components);
    const explicitlyAbsent = solve({ ...at(8), design: stormy(undefined) }, components);

    expect(explicitlyAbsent.nodes.db?.utilisation).toBe(withoutField.nodes.db?.utilisation);
    expect(explicitlyAbsent.system.p99).toBe(withoutField.system.p99);
  });

  it("bounds the storm without pretending to fix the store", () => {
    // The honest half, and worth fixing so nobody reads a budget as a repair.
    // The store is four times over its ceiling on base traffic alone, so it is
    // saturated at every budget and availability is zero at every budget. What
    // a budget stops is making it WORSE — it is not capacity.
    expect(solved().nodes.db?.status).toBe("saturated");
    expect(solved(0).nodes.db?.status).toBe("saturated");
    expect(solved(0).nodes.db?.utilisation ?? 0).toBeCloseTo(4, 3);

    expect(solved(0.2).system.availability).toBeCloseTo(solved().system.availability, 6);
  });
});

describe("circuit breakers", () => {
  const withApiDbBreaker = (openFraction?: number, patch: Partial<Edge> = {}): Design => ({
    ...chain(),
    edges: [
      edge("client-api", "client", "api"),
      {
        ...edge("api-db", "api", "db", 3),
        circuitBreaker: {
          errorRateThreshold: 0.5,
          openMs: 5000,
          ...(openFraction !== undefined ? { openShare: openFraction } : {}),
        },
        ...patch,
      },
    ],
  });

  it("removes the asserted share of load from the downstream service", () => {
    // 1x, well under saturation, so the only thing moving db's offered load
    // is the breaker itself, not admission control kicking in on top of it.
    const withoutBreaker = solve(at(1), components);
    const withBreaker = solve({ ...at(1), design: withApiDbBreaker(0.4) }, components);

    expect(withBreaker.nodes.db?.offeredRps ?? 0).toBeCloseTo(
      (withoutBreaker.nodes.db?.offeredRps ?? 0) * 0.6,
      3,
    );
  });

  it("lowers the caller's latency and raises its error rate", () => {
    const withoutBreaker = solve(at(1), components);
    const withBreaker = solve({ ...at(1), design: withApiDbBreaker(0.4) }, components);

    expect(withBreaker.nodes.api?.latencyP99Ms ?? Infinity).toBeLessThan(
      withoutBreaker.nodes.api?.latencyP99Ms ?? 0,
    );
    expect(withBreaker.nodes.api?.errorRate ?? 0).toBeGreaterThan(
      withoutBreaker.nodes.api?.errorRate ?? 0,
    );
  });

  it("names the rejected share in errorBreakdown rather than folding it in anonymously", () => {
    const result = solve({ ...at(1), design: withApiDbBreaker(0.4) }, components);
    const breakdown = result.nodes.api?.errorBreakdown;

    expect(breakdown?.breakerRejectedRate ?? 0).toBeGreaterThan(0);
    // Still reconstructs errorRate exactly, the same identity the plain
    // own/inherited split holds — a third named field is not a third thing
    // to add on top of the first two.
    const reconstructed = combineErrorRates(
      breakdown?.nodeErrorRate ?? 0,
      breakdown?.inheritedErrorRate ?? 0,
    );
    expect(reconstructed).toBeCloseTo(result.nodes.api?.errorRate ?? -1, 9);
  });

  it("stays at zero when no breaker is declared anywhere", () => {
    const result = solve(at(4), components);

    Object.values(result.nodes).forEach((state) => {
      expect(state.errorBreakdown?.breakerRejectedRate ?? 0).toBe(0);
    });
  });

  it("solves identically to no breaker at all when the breaker declares no open fraction", () => {
    const withoutBreaker = solve(at(4), components);
    const declaredNoFraction = solve({ ...at(4), design: withApiDbBreaker(undefined) }, components);

    expect(declaredNoFraction).toEqual(withoutBreaker);
  });

  it("lets a fallback absorb what the breaker itself rejects, same as a genuine downstream failure", () => {
    const result = solve(
      { ...at(1), design: withApiDbBreaker(0.4, { fallback: "default-value" }) },
      components,
    );

    expect(result.nodes.api?.errorBreakdown?.breakerRejectedRate ?? -1).toBe(0);
  });

  it("narrows the circuit-breaker model limit's caption once a fraction is asserted", () => {
    const declared = toModelLimits({
      ...edge("api-db", "api", "db", 3),
      circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000 },
    }).find((limit) => limit.id === "circuit-breaker");
    const asserted = toModelLimits({
      ...edge("api-db", "api", "db", 3),
      circuitBreaker: { errorRateThreshold: 0.5, openMs: 5000, openShare: 0.4 },
    }).find((limit) => limit.id === "circuit-breaker");

    expect(declared?.caption).toContain("none of it is modelled");
    expect(asserted?.caption).not.toContain("none of it is modelled");
    expect(asserted?.caption).toContain("tripping");
  });
});

describe("param overrides", () => {
  const withDbParams = (params: Record<string, number>): Design => ({
    ...chain(),
    nodes: chain().nodes.map((node) => (node.id === "db" ? { ...node, params } : node)),
  });

  const withApiParams = (params: Record<string, number>): Design => ({
    ...chain(),
    nodes: chain().nodes.map((node) => (node.id === "api" ? { ...node, params } : node)),
  });

  it("resolves shards and keySkew identically to editing the registry", () => {
    // keySkew must be nonzero: toCapacity's formula makes shards alone a
    // no-op at keySkew 0 (nominalRps is not shard-scaled), so a
    // shards-only override would correctly assert nothing changed and
    // prove nothing about the wiring.
    const overridden = solve(
      { ...at(1), design: withDbParams({ shards: 8, keySkew: 0.4 }) },
      components,
    );

    const dbDefault = REGISTRY.get("nosql-store");
    if (!dbDefault) throw new Error("nosql-store should be in the registry");

    const registryEdited: ComponentDefinition = {
      ...dbDefault,
      baseline: {
        ...dbDefault.baseline,
        sharding: { shards: 8, keySkew: 0.4 },
      },
    };

    const viaRegistry = solve(at(1), {
      components: new Map([...REGISTRY, [dbDefault.id, registryEdited]]),
    });

    expect(overridden.nodes.db?.utilisation).toBeCloseTo(
      viaRegistry.nodes.db?.utilisation ?? -1,
      6,
    );
    expect(overridden.nodes.db?.status).toBe(viaRegistry.nodes.db?.status);
    expect(overridden.nodes.db?.evenlyDistributedUtilisation).toBeCloseTo(
      viaRegistry.nodes.db?.evenlyDistributedUtilisation ?? -1,
      6,
    );
  });

  it("scales p99 by the ratio the service-time param moves p50, leaving api's own capacity alone", () => {
    const apiDefault = REGISTRY.get("app-server");
    if (!apiDefault) throw new Error("app-server should be in the registry");
    const defaultP50 = apiDefault.baseline.serviceTimeMs?.p50 ?? 0;

    // Fan-out 1, so api's wait is exactly db's latency and subtracting it
    // isolates api's own share — a fanned-out wait is the max of N calls,
    // wider than the downstream call itself.
    const fanoutOne = (design: Design): Design => ({
      ...design,
      edges: [edge("client-api", "client", "api"), edge("api-db", "api", "db")],
    });

    const baseline = solve(at(1, fanoutOne(chain())), components);
    const doubled = solve(
      { ...at(1), design: fanoutOne(withApiParams({ serviceTimeP50Ms: defaultP50 * 2 })) },
      components,
    );

    const baselineDb = baseline.nodes.db?.latencyP99Ms ?? 0;
    const doubledDb = doubled.nodes.db?.latencyP99Ms ?? 0;
    // The override doesn't touch toCapacity, so db's own numbers — and
    // therefore its contribution to api's latency — are untouched.
    expect(doubledDb).toBeCloseTo(baselineDb, 6);

    const baselineOwn = (baseline.nodes.api?.latencyP99Ms ?? 0) - baselineDb;
    const doubledOwn = (doubled.nodes.api?.latencyP99Ms ?? 0) - doubledDb;
    // p99 scales by the same 2× the param moved p50, and utilisation — and so
    // the stretch factor — is unchanged, so api's own latency exactly doubles.
    expect(doubledOwn).toBeCloseTo(baselineOwn * 2, 6);

    expect(doubled.nodes.api?.utilisation).toBeCloseTo(baseline.nodes.api?.utilisation ?? -1, 6);
    expect(doubled.nodes.api?.status).toBe(baseline.nodes.api?.status);
  });

  it("lowers concurrencyLimit enough to flip a healthy node to queueing", () => {
    const baseline = solve(at(1), components);
    expect(baseline.nodes.api?.status).toBe("healthy");

    const constrained = solve({ ...at(1), design: withApiParams({ concurrency: 1 }) }, components);

    expect(constrained.nodes.api?.status).toBe("queueing");
    expect(constrained.nodes.api?.backlog).toBeGreaterThan(0);
  });

  it("changes the solve key when a node's params differ", () => {
    const withParams: SolveInput = { ...at(1), design: withDbParams({ shards: 8 }) };
    expect(solveKey(at(1), {}, REGISTRY)).not.toBe(solveKey(withParams, {}, REGISTRY));
  });
});

describe("solveKey", () => {
  const snapshot = {};

  it("ignores what only the language layer reads", () => {
    /*
     * `label`, `color` and `payloadBytes` are never read below
     * `toRequestClassEntryRates`, so renaming a request class or recolouring it was a
     * cache miss for an identical answer — the same argument
     * `toSolverDesign` already makes about text params, one field over.
     * scope-simulation-audit P5.
     */
    const named = (label: string, color?: string): SolveInput => ({
      ...at(1),
      workload: {
        rps: 2000,
        requestClasses: [
          {
            id: "s",
            label,
            entryNodeId: "client",
            traffic: { share: 1 },
            ...(color ? { color } : {}),
          },
        ],
      },
    });

    expect(solveKey(named("Reads"), snapshot, REGISTRY)).toBe(
      solveKey(named("User traffic", "#ff0000"), snapshot, REGISTRY),
    );
    // What the solver DOES read still separates them.
    expect(solveKey(named("Reads"), snapshot, REGISTRY)).not.toBe(
      solveKey(
        {
          ...at(1),
          workload: {
            rps: 2000,
            requestClasses: [
              { id: "s", label: "Reads", entryNodeId: "client", traffic: { share: 0.5 } },
            ],
          },
        },
        snapshot,
        REGISTRY,
      ),
    );
  });

  it("changes when the traffic does, unlike the content hash", () => {
    expect(solveKey(at(1), snapshot, REGISTRY)).not.toBe(solveKey(at(8), snapshot, REGISTRY));
  });

  it("is stable for the same inputs", () => {
    expect(solveKey(at(2), snapshot, REGISTRY)).toBe(solveKey(at(2), snapshot, REGISTRY));
  });

  /**
   * Invariant 10 says text never reaches the solver, so a design differing only
   * in a `notes` field has the same answer and has to share a cache entry.
   * Before this it did not: every keystroke in that textarea was a new key, a
   * guaranteed miss, and a full re-solve — twenty-five of them with the history
   * timeline open.
   */
  const withNodeParams = (nodeId: string, params: Record<string, string | number>): Design => ({
    ...chain(),
    nodes: chain().nodes.map((node) => (node.id === nodeId ? { ...node, params } : node)),
  });

  it("ignores a text param, which the solver never reads", () => {
    const noted = { ...at(1), design: withNodeParams("db", { notes: "sharded by tenant" }) };
    const differently = { ...at(1), design: withNodeParams("db", { notes: "rewritten" }) };

    // The property that matters: EDITING a note never moves the key, so typing
    // in that textarea is not a re-solve per keystroke.
    expect(solveKey(noted, snapshot, REGISTRY)).toBe(solveKey(differently, snapshot, REGISTRY));
  });

  it("leaves one extra entry for the first note on an otherwise untouched node", () => {
    // Stripping the only param leaves `params: {}`, which does not hash as
    // absent. Fixed rather than fixed: the cost is one entry per annotated
    // design, where the bug this replaced cost one per keystroke.
    const noted = { ...at(1), design: withNodeParams("db", { notes: "anything" }) };

    expect(solveKey(noted, snapshot, REGISTRY)).not.toBe(solveKey(at(1), snapshot, REGISTRY));
  });

  it("still separates a numeric param the solver does read", () => {
    const sharded = { ...at(1), design: withNodeParams("db", { shards: 8 }) };
    const alsoNoted = {
      ...at(1),
      design: withNodeParams("db", { shards: 8, notes: "irrelevant" }),
    };

    expect(solveKey(sharded, snapshot, REGISTRY)).not.toBe(solveKey(at(1), snapshot, REGISTRY));
    // The note rides along on a node that also has a real override — the
    // numeric half must survive the strip.
    expect(solveKey(alsoNoted, snapshot, REGISTRY)).toBe(solveKey(sharded, snapshot, REGISTRY));
  });
});

describe("the latency breakdown", () => {
  const partsOf = (state: NodeState | undefined) => {
    const split = state?.latencyP99BreakdownMs;
    return {
      service: split?.serviceMs ?? 0,
      queueing: split?.queueingMs ?? 0,
      downstream: split?.callWaitMs ?? 0,
    };
  };

  it("sums to the latency it explains, at every node and every load", () => {
    // The one property the card depends on: three request classes drawn as fractions of
    // `latencyMs` have to fill it exactly. Checked across a range because the
    // terms trade off — congestion grows the queueing term, timeouts truncate the
    // downstream one — and a reconciliation that held at 1x could fail at 8x.
    [1, 4, 8, 16].forEach((factor) => {
      const result = solve(at(factor), components);

      Object.entries(result.nodes).forEach(([nodeId, state]) => {
        const parts = partsOf(state);
        const total = parts.service + parts.queueing + parts.downstream;

        expect(total, `${nodeId} at ${factor.toString()}x`).toBeCloseTo(state.latencyP99Ms, 9);
      });
    });
  });

  it("charges a source's whole wait to downstream, because it does no work itself", () => {
    // `client.yaml` says it in words: a client does NOT appear in the latency
    // budget as a hop. So its own terms are zero and its number is entirely the
    // chain below it — which is what makes "100% downstream" a true reading
    // rather than a rounding artefact.
    const parts = partsOf(solve(at(1), components).nodes.client);

    expect(parts.service).toBe(0);
    expect(parts.queueing).toBe(0);
    expect(parts.downstream).toBeGreaterThan(0);
  });

  it("charges a leaf's whole wait to its own work, because it calls nothing", () => {
    const parts = partsOf(solve(at(1), components).nodes.db);

    expect(parts.service).toBeGreaterThan(0);
    expect(parts.downstream).toBe(0);
  });

  it("grows the queueing term under load while the declared service time holds", () => {
    // The distinction the split exists for: a component that is SLOW and one that
    // is BUSY look identical in the total. `serviceMs` is what the contributor
    // declared and does not move with traffic; `queueingMs` is what congestion
    // added to it.
    const light = partsOf(solve(at(1), components).nodes.db);
    const heavy = partsOf(solve(at(8), components).nodes.db);

    expect(heavy.service).toBeCloseTo(light.service, 9);
    expect(heavy.queueing).toBeGreaterThan(light.queueing);
  });

  it("splits a caller's wait between its own queueing and the downstream service's total", () => {
    const api = partsOf(solve(at(8), components).nodes.api);
    const db = solve(at(8), components).nodes.db?.latencyP99Ms ?? 0;

    expect(api.downstream).toBeGreaterThan(0);
    expect(api.queueing).toBeGreaterThan(0);
    // The caller waits for the downstream service's WHOLE number, so its downstream term can
    // never be less than what the downstream service reported — the fan-out widening can push
    // it above, never below.
    expect(api.downstream).toBeGreaterThanOrEqual(db - 1e-9);
  });
});

describe("the error breakdown", () => {
  // `buildDefaultWorkload` puts every request in one request class, so the
  // offered weighting `errorBreakdown` combines across request classes with is a
  // no-op here — there is only one request class to weight.
  // `combineErrorRates(own, inherited)` can therefore reconstruct `errorRate`
  // exactly, which is not true in general once a second request class is
  // declared; see `offeredWeightedBreakdown`.
  it("reconstructs the error rate it explains, at every node and every load", () => {
    [1, 4, 8, 16].forEach((factor) => {
      const result = solve(at(factor), components);

      Object.entries(result.nodes).forEach(([nodeId, state]) => {
        const breakdown = state.errorBreakdown;
        if (!breakdown) return;

        const reconstructed = combineErrorRates(
          breakdown.nodeErrorRate,
          breakdown.inheritedErrorRate,
        );
        expect(reconstructed, `${nodeId} at ${factor.toString()}x`).toBeCloseTo(state.errorRate, 9);
      });
    });
  });

  it("charges a leaf's whole failure to its own term, because it calls nothing", () => {
    const db = solve(at(1), components).nodes.db?.errorBreakdown;

    expect(db?.inheritedErrorRate).toBe(0);
  });

  it("gives a caller a nonzero inherited term when its downstream service is struggling", () => {
    const api = solve(at(8), components).nodes.api?.errorBreakdown;

    expect(api?.inheritedErrorRate).toBeGreaterThan(0);
  });

  it("holds a node's own rate steady while its dependency's failure grows", () => {
    // The property the whole breakdown exists for: a struggling dependency should
    // not make THIS node look less reliable than it is. Traffic factor and api's
    // own replicas are held fixed across both — only `db`'s capacity moves, from
    // comfortable to genuinely shedding at 8x — so api's own offered load and
    // utilisation are identical in both designs, and only what it inherits from
    // `db` should change. The api has 2,048 threads a replica, so its pool never
    // fills: a full pool's refusals are its own, and the next test is about them.
    const wideWorkers = { concurrency: 2048 };
    const comfortable = solve(at(8, chain({ api: 6, db: 6 }, undefined, wideWorkers)), components)
      .nodes.api?.errorBreakdown;
    const strained = solve(at(8, chain({ api: 6, db: 1 }, undefined, wideWorkers)), components)
      .nodes.api?.errorBreakdown;

    expect(strained?.nodeErrorRate).toBeCloseTo(comfortable?.nodeErrorRate ?? -1, 6);
    expect(strained?.inheritedErrorRate ?? 0).toBeGreaterThan(comfortable?.inheritedErrorRate ?? 0);
  });

  it("counts a full pool's refusals as the node's own errors", () => {
    // 768 threads, each held by a slow store that refuses nothing: the api
    // refuses what it cannot start, and the refusal is its own. Its own rate
    // goes from 5 in 10,000 to more than a quarter.
    const slowStore = { serviceTimeP50Ms: 40, serviceTimeP99Ms: 80 };
    const comfortable = solve(at(8, chain({ api: 6, db: 6 })), components).nodes.api;
    const strained = solve(at(8, chain({ api: 6, db: 6 }, slowStore)), components).nodes.api;

    expect(comfortable?.errorBreakdown?.nodeErrorRate).toBeCloseTo(0.0005, 6);
    expect(strained?.throughputRps).toBeLessThan(strained?.offeredRps ?? 0);
    expect(strained?.errorBreakdown?.nodeErrorRate ?? 0).toBeGreaterThan(0.25);
  });
});

describe("writes do not scale with read replicas", () => {
  /**
   * The gap this closes: `nominalRps = replicaCapacityRps × replicas` was applied to
   * all traffic, so adding read replicas appeared to multiply write throughput.
   * `sql-store` shipped stating both halves of that contradiction in one
   * sentence of its own summary — "a single-writer relational store … capacity
   * here scales with replicas".
   *
   * `sql-store` is the corpus's only unsharded datastore, which is why it is
   * the only shipped component these numbers move.
   */
  const store = (component: string, replicas: number): Design => ({
    title: "Replicated store",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "db", componentId: component, replicas },
    ],
    edges: [
      {
        id: "client-db",
        from: { nodeId: "client" },
        to: { nodeId: "db" },
        mode: "sync",
        fanout: { byRequestClass: { reads: 1, writes: 1 } },
      },
    ],
  });

  const readsAndWrites = (totalRps: number, writeShare: number): WorkloadInput => ({
    rps: totalRps,
    requestClasses: [
      {
        id: "reads",
        label: "Reads",
        entryNodeId: "client",
        kind: "read",
        traffic: { rps: totalRps * (1 - writeShare) },
      },
      {
        id: "writes",
        label: "Writes",
        entryNodeId: "client",
        kind: "write",
        traffic: { rps: totalRps * writeShare },
      },
    ],
  });

  const utilisationOf = (
    component: string,
    replicas: number,
    totalRps: number,
    writeShare: number,
  ): number =>
    solve(
      {
        design: store(component, replicas),
        workload: readsAndWrites(totalRps, writeShare),
        registryVersion: "test",
        trafficFactor: 1,
      },
      components,
    ).nodes["db"]?.utilisation ?? -1;

  it("keeps an unsharded store saturated however many replicas absorb the reads", () => {
    // 4 replicas x 4000 rps looks like 16k of headroom against 10k offered.
    // The 2k of writes all land on one machine, and that machine is the store —
    // at twice a read each, since `sql-store` declares a write time, so the
    // primary is half again over.
    expect(utilisationOf("sql-store", 4, 10_000, 0.2)).toBeCloseTo(1.5, 10);
    expect(utilisationOf("sql-store", 4, 10_000, 0)).toBeCloseTo(0.625, 10);
  });

  it("still lets replicas help, because reads are most of the load", () => {
    expect(utilisationOf("sql-store", 8, 10_000, 0.2)).toBeCloseTo(1.25, 10);
  });

  it("charges a write-only workload the same at any replica count", () => {
    // Nothing to distribute: every write is on every replica, so the fleet
    // sustains exactly one machine's worth — of writes, which is half a
    // machine's worth of requests on this store.
    expect(utilisationOf("sql-store", 1, 4_000, 1)).toBeCloseTo(2, 10);
    expect(utilisationOf("sql-store", 9, 4_000, 1)).toBeCloseTo(2, 10);
  });

  it("caps a sharded store's writes at one machine per partition", () => {
    // The leader bound, which is a WRITE bound since 2026-08-31. Write-only
    // load against four partitions sustains four machines' worth however large
    // the fleet — 4 x 12,000 — because a write goes to one leader and then to
    // every copy of it.
    expect(utilisationOf("nosql-store", 4, 48_000, 1)).toBeCloseTo(1, 10);
    expect(utilisationOf("nosql-store", 8, 48_000, 1)).toBeCloseTo(1, 10);
    expect(utilisationOf("nosql-store", 32, 48_000, 1)).toBeCloseTo(1, 10);
  });

  it("still lets replicas take the reads on a sharded store", () => {
    // And the other half, which the old leader bound taxed along with the
    // writes: eight machines answer twice the reads four do.
    expect(utilisationOf("nosql-store", 4, 40_000, 0.2)).toBeCloseTo(5 / 6, 10);
    expect(utilisationOf("nosql-store", 8, 40_000, 0.2)).toBeCloseTo(0.5, 10);
  });

  /**
   * The property that caught the first version of this, which charged writes
   * on sharded stores too and so double-counted the leader bound: a four-shard
   * store went from 83% to 100% utilisation when its replicas went 4 -> 8,
   * under load that had not changed. Adding a machine cannot increase the work,
   * and no single example was going to say so.
   */
  it("never reports more utilisation for more replicas, anywhere in the corpus", () => {
    const rising: string[] = [];

    [...REGISTRY.values()]
      .filter((component) => component.baseline.replicaCapacityRps)
      .forEach((component) => {
        [0, 0.2, 0.5, 1].forEach((writeShare) => {
          [1, 2, 3, 4, 5, 8, 16, 32].reduce((previous, replicas) => {
            const utilisation = utilisationOf(component.id, replicas, 40_000, writeShare);
            if (utilisation > previous + 1e-9) {
              rising.push(`${component.id} writeShare=${writeShare} replicas=${replicas}`);
            }
            return utilisation;
          }, Number.POSITIVE_INFINITY);
        });
      });

    expect(rising).toEqual([]);
  });

  it("shows the split in the derivation rather than a number that will not reconcile", () => {
    const trace = solve(
      {
        design: store("sql-store", 4),
        workload: readsAndWrites(10_000, 0.2),
        registryVersion: "test",
        trafficFactor: 1,
      },
      components,
    ).nodes["db"]?.derivation;

    expect(trace?.equation).toBe(
      "utilisation = (reads + writeCost × writes) / (replicas × replicaCapacityRps)",
    );
    // The trace has to arrive at the figure printed beside it. A derivation
    // that explains a different number than the one shown is worse than none.
    expect(trace?.result).toBeCloseTo(utilisationOf("sql-store", 4, 10_000, 0.2), 10);
    expect(trace?.terms).toEqual(
      expect.arrayContaining([
        { label: "reads", value: 8_000, unit: "rps" },
        { label: "writes", value: 2_000, unit: "rps" },
        // Four copies, each taking twice as long — and the slower half shown
        // on its own, or a user could not rebuild the 8 from the 4 beside it.
        { label: "writeCost", value: 8, unit: "count" },
        { label: "writeSlowdown", value: 2, unit: "count" },
      ]),
    );
  });

  it("says nothing about writes when there are none, so an untouched store reads as one product", () => {
    const trace = solve(
      {
        design: store("sql-store", 4),
        workload: readsAndWrites(10_000, 0),
        registryVersion: "test",
        trafficFactor: 1,
      },
      components,
    ).nodes["db"]?.derivation;

    expect(trace?.equation).toBe("utilisation = offered / (replicas × replicaCapacityRps)");
  });
});

describe("occupancy, where the ceiling is slots", () => {
  /**
   * `inFlight` and `concurrencyLimit` were both computed to decide `queueDepth`
   * and `status`, then dropped. A component that measures capacity in
   * connections had no way to say how many it was holding — the card showed
   * `usage 72%`, which by Little's Law IS that fraction, while hiding both of
   * its terms.
   */
  const held = (replicas: number, joinsPerSecond: number) =>
    solve(
      {
        design: {
          title: "Sockets",
          nodes: [
            { id: "client", componentId: "client", replicas: 1 },
            { id: "rooms", componentId: "realtime-server", replicas },
          ],
          edges: [
            {
              id: "client-rooms",
              from: { nodeId: "client" },
              to: { nodeId: "rooms" },
              mode: "async",
              fanout: { byRequestClass: { joins: 1 } },
            },
          ],
        },
        workload: {
          rps: joinsPerSecond,
          requestClasses: [
            {
              id: "joins",
              label: "Joins",
              entryNodeId: "client",
              kind: "read",
              traffic: { rps: joinsPerSecond },
            },
          ],
        },
        registryVersion: "test",
        trafficFactor: 1,
      },
      components,
    ).nodes["rooms"];

  it("reports the slots filled against the slots there are", () => {
    const node = held(1, 40);
    const occupancy = node?.inFlight;

    // 40 joins/s x 900s of hold is exactly 36k connections, against 50k per
    // replica — Little's Law on the declared hold and nothing else.
    //
    // It used to be "about 36k", bounded loosely, because the node's reported
    // latency carried congestion on top of the hold at 72% utilisation. A held
    // connection is not a queue: this component's ceiling IS its concurrency,
    // so its parallelism is 50,000 and 72% of that inflates by 1.000. The
    // looser bound was measuring the old model's error.
    expect(occupancy?.count).toBeCloseTo(36_000, 6);
    expect(occupancy?.limit).toBe(50_000);

    // The relation itself, so a change to either side has to move both.
    expect(occupancy?.count).toBeCloseTo(
      ((node?.throughputRps ?? 0) * (node?.latencyP99Ms ?? 0)) / 1000,
      6,
    );
  });

  it("fills twice as many slots for twice the arrivals", () => {
    const light = held(1, 20)?.inFlight?.count ?? 0;
    const heavy = held(1, 40)?.inFlight?.count ?? 0;

    expect(heavy / light).toBeGreaterThan(1.9);
    expect(heavy / light).toBeLessThan(2.1);
  });

  it("multiplies the limit out across replicas, like every other per-replica figure", () => {
    expect(held(3, 40)?.inFlight?.limit).toBe(150_000);
  });

  /**
   * The discriminator. `app-server` declares `concurrency` too, and its
   * ceiling is a rate — so it must not grow an occupancy figure, or every card
   * in the app changes.
   */
  it("says nothing for a component that states its own rate", () => {
    const solved = solve(
      {
        design: {
          title: "Requests",
          nodes: [
            { id: "client", componentId: "client", replicas: 1 },
            { id: "api", componentId: "app-server", replicas: 1 },
          ],
          edges: [
            {
              id: "client-api",
              from: { nodeId: "client" },
              to: { nodeId: "api" },
              mode: "sync",
              fanout: 1,
            },
          ],
        },
        workload: buildDefaultWorkload("client"),
        registryVersion: "test",
        trafficFactor: 1,
      },
      components,
    );

    expect(solved.nodes["api"]?.inFlight).toBeUndefined();
    expect(solved.nodes["client"]?.inFlight).toBeUndefined();
  });

  /**
   * Occupancy is what is IN the slots; `queueDepth` is what did not fit. A node
   * with room has the first and none of the second, which is the whole reason
   * this is not the figure the card already had.
   */
  it("is not backlog wearing another name", () => {
    const comfortable = held(1, 40);

    expect(comfortable?.backlog).toBe(0);
    expect(comfortable?.inFlight?.count).toBeGreaterThan(0);
  });
});

describe("traffic the design cannot carry", () => {
  it("does not count a request class whose source is not in the design", () => {
    /*
     * `advanceIteration` has always dropped such a request class — the node it names is
     * not in the map it builds — but `entryRates` still injected it, and
     * `systemMetrics` divides by the entry rates. So a phantom half of the
     * traffic diluted availability to 0.95 on a design where every real
     * request succeeded, and inflated the headline throughput to match.
     *
     * Reachable by ordinary use: removing a node repoints no workload, and
     * `assertDesignIntegrity` never sees one (invariant 4).
     * scope-simulation-audit P1.
     */
    const halfPhantom: SolveInput = {
      ...at(1),
      workload: {
        rps: 4000,
        requestClasses: [
          { id: "real", label: "Real", entryNodeId: "client", traffic: { share: 0.5 } },
          { id: "ghost", label: "Ghost", entryNodeId: "deleted-node", traffic: { share: 0.5 } },
        ],
      },
    };
    const result = solve(halfPhantom, components);

    expect(result.system.totalRps).toBeCloseTo(2000, 6);
    expect(result.system.errorRate).toBeLessThan(0.01);
  });

  it("says so rather than dropping it quietly", () => {
    // The half that keeps the filter honest: traffic a user declared and the
    // board never showed is exactly the "serene, entirely wrong zero" the
    // scenario suite was written against.
    const withGhost: SolveInput = {
      ...at(1),
      workload: {
        rps: 2000,
        requestClasses: [
          { id: "ghost", label: "Ghost", entryNodeId: "deleted-node", traffic: { share: 1 } },
        ],
      },
    };
    const finding = solve(withGhost, components).findings.find(
      (each) => each.ruleId === "solve.request-class-source-missing",
    );

    expect(finding?.message).toContain("ghost");
    expect(solve(at(1), components).findings).toEqual([]);
  });

  const withEdgeValues = (values: Record<string, Partial<Design["edges"][number]>>): Design => {
    const base = chain();
    return { ...base, edges: base.edges.map((each) => ({ ...each, ...values[each.id] })) };
  };
  const findUnknownClassFinding = (design: Design) =>
    solve(at(1, design), components).findings.find(
      (each) => each.ruleId === "solve.unknown-request-class",
    );

  it("names each edge value keyed to a request class the workload does not declare", () => {
    const finding = findUnknownClassFinding(
      withEdgeValues({
        "client-api": { carries: ["read"] },
        "api-db": {
          fanout: { byRequestClass: { read: 3 } },
          timeoutMs: { byRequestClass: { default: 500, write: 200 } },
        },
      }),
    );

    expect(finding?.subjects).toEqual([
      { kind: "edge", id: "client-api" },
      { kind: "edge", id: "api-db" },
    ]);
    expect(finding?.message).toBe(
      "Edge Client → App server names request class “read”, which no longer exists, so it carries no traffic. Edge App server → NoSQL store names request class “read”, which no longer exists, so its fan-out of 3 falls back to the edge's default. Edge App server → NoSQL store names request class “write”, which no longer exists, so its timeout of 200ms falls back to the edge's default.",
    );
  });

  it("says an edge still carries traffic when its list names one declared class", () => {
    const finding = findUnknownClassFinding(
      withEdgeValues({ "client-api": { carries: ["default", "read"] } }),
    );

    expect(finding?.message).toBe(
      "Edge Client → App server names request class “read”, which no longer exists.",
    );
  });

  it("names a node rate limit keyed to a request class the workload does not declare", () => {
    const base = chain();
    const finding = findUnknownClassFinding({
      ...base,
      nodes: base.nodes.map((each) =>
        each.id === "api"
          ? { ...each, label: "Checkout API", rateLimitRps: { byRequestClass: { batch: 50 } } }
          : each,
      ),
    });

    expect(finding?.subjects).toEqual([{ kind: "node", id: "api" }]);
    expect(finding?.message).toBe(
      "Node Checkout API names request class “batch”, which no longer exists, so its rate limit of 50 rps falls back to the node's default.",
    );
  });

  it("names an edge by its ends even when it has a label", () => {
    const finding = findUnknownClassFinding(
      withEdgeValues({
        "client-api": {
          label: "Storefront calls",
          carries: ["read", "write"],
          retry: { byRequestClass: { read: { attempts: 3 } } },
        },
      }),
    );

    expect(finding?.message).toBe(
      "Edge Client → App server names request classes “read” and “write”, which no longer exist, so it carries no traffic. Edge Client → App server names request class “read”, which no longer exists, so its retry of 3 attempts falls back to the edge's default.",
    );
  });
});

describe("a graph deeper than the iteration budget", () => {
  /**
   * Sixty-four passes is the cap. A design with no loop gets its load to every
   * node in one pass. A design with a loop moves load one hop per pass, so a
   * chain longer than the cap runs out before the load reaches its end. That
   * chain is not a loop and nothing in it is over capacity — the finding used
   * to claim both. scope-simulation-audit P2.
   */
  const longChain = (hops: number, beside: Pick<Design, "nodes" | "edges">): Design => ({
    title: "A long chain",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      ...Array.from({ length: hops }, (_, index) => ({
        id: `s${String(index)}`,
        componentId: "app-server",
        replicas: 4,
      })),
      ...beside.nodes,
    ],
    edges: [
      edge("client-s0", "client", "s0"),
      ...Array.from({ length: hops - 1 }, (_, index) =>
        edge(
          `s${String(index)}-s${String(index + 1)}`,
          `s${String(index)}`,
          `s${String(index + 1)}`,
        ),
      ),
      ...beside.edges,
    ],
  });
  const nothing = { nodes: [], edges: [] };
  /** Two services that pass half of each message back, so the loop settles by itself. */
  const quietLoop: Pick<Design, "nodes" | "edges"> = {
    nodes: [
      { id: "a", componentId: "app-server", replicas: 4 },
      { id: "b", componentId: "app-server", replicas: 4 },
    ],
    edges: [
      edge("client-a", "client", "a"),
      { ...edge("a-b", "a", "b"), mode: "async" },
      { ...edge("b-a", "b", "a", 0.5), mode: "async" },
    ],
  };

  it("converges a chain with no loop, and the load reaches its last hop", () => {
    const result = solve(at(1, longChain(70, nothing)), components);

    expect(isConverged(result)).toBe(true);
    expect(result.nodes.s69?.offeredRps).toBeGreaterThan(0);
    expect(result.nodes.s69?.offeredRps).toBeCloseTo(result.nodes.s0?.throughputRps ?? 0, 6);
  });

  it("does not report a node under half load as over capacity", () => {
    const result = solve(at(1, longChain(70, quietLoop)), components);
    const finding = result.findings.find((each) => each.ruleId === "solve.did-not-converge");

    expect(isConverged(result)).toBe(false);
    expect(finding).toBeDefined();
    // Every node here is well inside its ceiling; the old arm named the
    // busiest one and called the number a utilisation.
    expect(finding?.message).not.toContain("its own capacity");
  });

  it("does not call a chain a loop", () => {
    const finding = solve(at(1, longChain(70, quietLoop)), components).findings.find(
      (each) => each.ruleId === "solve.did-not-converge",
    );

    expect(finding?.message).toContain("The chain of calls is too long to follow to its end");
    expect(finding?.message).not.toContain("send load to each other");
  });

  const neverSettles = (design: Design): string | undefined =>
    solve(at(1, design), components).findings.find(
      (each) => each.ruleId === "solve.did-not-converge",
    )?.message;
  /** Two nodes with no capacity limit that call each other, through calls that nobody waits for. */
  const endlessLoop = (fanout: number): Pick<Design, "nodes" | "edges"> => ({
    nodes: [
      { id: "a", componentId: "external-api", replicas: 1 },
      { id: "b", componentId: "external-api", replicas: 1 },
    ],
    edges: [
      edge("client-a", "client", "a"),
      { ...edge("a-b", "a", "b", fanout), mode: "async" },
      { ...edge("b-a", "b", "a"), mode: "async" },
    ],
  });

  it.each([1, 2, 1e6])("names an endless cycle of async calls, at a fan-out of %d", (fanout) => {
    expect(neverSettles(longChain(1, endlessLoop(fanout)))).toContain(
      "neither has a capacity limit",
    );
  });

  it("names every node on the loop, and none of the nodes that call into it", () => {
    const finding = solve(at(1, longChain(1, endlessLoop(2))), components).findings.find(
      (each) => each.ruleId === "solve.did-not-converge",
    );

    expect(finding?.subjects.map((subject) => subject.id).sort()).toEqual(["a", "b"]);
  });

  it("says that a cycle with limits has not reached one, where its load still climbs", () => {
    const climbing: Pick<Design, "nodes" | "edges"> = {
      nodes: quietLoop.nodes.map((node) => ({ ...node, replicas: 50 })),
      edges: [
        edge("client-a", "client", "a"),
        { ...edge("a-b", "a", "b", 1.03), mode: "async" },
        { ...edge("b-a", "b", "a"), mode: "async" },
      ],
    };

    expect(neverSettles(longChain(1, climbing))).toContain(
      "the load grows faster than their capacity limits stop it",
    );
  });

  it("does not blame a cycle that settles, where its callers wait", () => {
    const [clientCall, ...calls] = quietLoop.edges;
    if (!clientCall) throw new Error("fixture: expected the call into the loop");
    const waitingLoop = {
      ...quietLoop,
      edges: [clientCall, ...calls.map((each): Edge => ({ ...each, mode: "sync" }))],
    };

    expect(neverSettles(longChain(70, waitingLoop))).toContain(
      "The chain of calls is too long to follow to its end",
    );
  });

  it("quotes no growth per pass, which is about the method rather than the design", () => {
    expect(neverSettles(longChain(70, quietLoop))).toMatch(/does not come to one figure\.$/);
  });
});

describe("what the solver never reads", () => {
  it("gives the same answer when a node holds observed figures and an assumed source", () => {
    const plain = chain();
    const annotated: Design = {
      ...plain,
      nodes: plain.nodes.map((node) =>
        node.id === "api"
          ? {
              ...node,
              observed: {
                rps: 1900,
                p50Ms: 4,
                p50LowMs: 3,
                p50HighMs: 6,
                p99Ms: 9000,
                requests: 18,
              },
              provenance: { component: { source: "assumed" } },
            }
          : node,
      ),
    };
    const workload: WorkloadInput = {
      ...buildDefaultWorkload("client"),
      provenance: { rps: { source: "assumed" } },
    };

    expect(solve({ ...at(4, annotated), workload }, components)).toEqual(
      solve(at(4, plain), components),
    );
  });
});

describe("the lists of a result, where the ids sort another way than the file", () => {
  const LOOP = ["s1", "s2", "s10"];
  const design: Design = {
    title: "A loop",
    nodes: [
      { id: "zed", componentId: "client", replicas: 1 },
      ...LOOP.map((id) => ({ id, componentId: "app-server", replicas: 40 })),
    ],
    edges: [
      edge("z-in", "zed", "s1"),
      edge("b", "s1", "s2"),
      edge("c", "s2", "s10"),
      edge("a-back", "s10", "s1"),
    ],
  };
  const solveLoop = (back: Partial<Edge>) =>
    solve(
      {
        design: {
          ...design,
          edges: design.edges.map((each) => (each.id === "a-back" ? { ...each, ...back } : each)),
        },
        workload: { ...buildDefaultWorkload("zed"), rps: 2000 },
        registryVersion: "test",
      },
      components,
    );

  it("have the nodes and the edges in the order of the file", () => {
    const { nodes, edges } = solveLoop({ timeoutMs: 500, trafficShare: 0.1 });
    expect(Object.keys(nodes)).toEqual(["zed", ...LOOP]);
    expect(Object.keys(edges)).toEqual(["z-in", "b", "c", "a-back"]);
  });

  it("name the nodes of a loop with no timeout in the order of the file", () => {
    const { findings } = solveLoop({ trafficShare: 0.1 });
    const loop = findings.find(({ ruleId }) => ruleId === "solve.sync-cycle-latency-unbounded");
    const ids = loop?.subjects.flatMap((subject) => (subject.kind === "node" ? [subject.id] : []));
    expect(ids?.filter((id) => id !== "zed")).toEqual(LOOP);
  });

  it("name the nodes of a loop that grows in the order of the file, in its sentence too", () => {
    // A client has no capacity limit, so what these send each other only grows.
    const ids = ["s2", "s10"];
    const { findings } = solve(
      {
        design: {
          title: "A loop that grows",
          nodes: ["zed", ...ids].map((id) => ({ id, componentId: "client", replicas: 1 })),
          edges: [edge("in", "zed", "s2", 2), edge("b", "s2", "s10", 2), edge("a", "s10", "s2", 2)],
        },
        workload: { ...buildDefaultWorkload("zed"), rps: 1 },
        registryVersion: "test",
      },
      components,
    );
    const growing = findings.find(({ message }) => message.includes("send load to each other"));
    expect(growing?.subjects.map((subject) => ("id" in subject ? subject.id : ""))).toEqual(ids);
  });

  it("list callers that send the same load in the order of the file", () => {
    const callers = ["y", "x"];
    const { nodes } = solve(
      {
        design: {
          title: "Two callers",
          nodes: [
            { id: "zed", componentId: "client", replicas: 1 },
            ...[...callers, "shared"].map((id) => ({ id, componentId: "app-server", replicas: 4 })),
          ],
          edges: [
            ...callers.map((id) => edge(`in-${id}`, "zed", id)),
            ...callers.map((id) => edge(`out-${id}`, id, "shared")),
          ],
        },
        workload: { ...buildDefaultWorkload("zed"), rps: 100 },
        registryVersion: "test",
      },
      components,
    );
    const lists = [nodes.shared?.derivation?.contributors?.map(({ edgeId }) => edgeId)];
    expect(lists).toEqual([["out-y", "out-x"]]);
  });
});
