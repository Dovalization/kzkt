import {
  chargedForUtilisation,
  getScaledReplicas,
  resolveCapacity,
  toCapacity,
  writeCostMultiplier,
} from "kzkt/simulation/solver/node";
import { describe, expect, it } from "vitest";

import type { NodeInstance } from "kzkt/design/design";
import type { Archetype, ComponentDefinition, Param, SolverField } from "kzkt/registry/component";

const numberParam = (key: string, affects: SolverField[]): Param => ({
  key,
  label: key,
  kind: "number",
  min: 0,
  max: 1_000_000,
  default: 0,
  affects,
});

/** One number param per `SolverField`, so every mapping in the table is exercised. */
const allFields: ComponentDefinition = {
  schema: "sdc/component@1",
  id: "test.all-fields",
  name: "All Fields",
  archetype: "service",
  category: "Compute",
  summary: "A fixture exercising every SolverField mapping.",
  ports: { in: [{ key: "in", label: "In" }] },
  params: [
    numberParam("rpsPerReplica", ["rpsPerReplica"]),
    numberParam("concurrency", ["concurrency"]),
    numberParam("queueDepth", ["queueDepth"]),
    numberParam("hitRate", ["hitRate"]),
    numberParam("errorRate", ["errorRate"]),
    numberParam("serviceTimeP50Ms", ["serviceTimeP50Ms"]),
    numberParam("serviceTimeP99Ms", ["serviceTimeP99Ms"]),
    numberParam("shardCount", ["shardCount"]),
    numberParam("keySkew", ["keySkew"]),
  ],
  capacity: {
    rpsPerReplica: 1000,
    serviceTimeMs: { p50: 12, p99: 45 },
    concurrency: 128,
    // Not declared, so it resolves to the count held at saturation —
    // `rpsPerReplica × p50`, which makes the contended share exactly 1.
    parallelServers: 12,
    queueDepth: 512,
    hitRate: 0.5,
    baseErrorRate: 0.001,
    costUnits: 2,
    sharding: { shardCount: 4, strategy: "hash", keySkew: 0 },
  },
};

/** Same shape, no `sharding` block — the case a shard param should no-op against. */
const unsharded: ComponentDefinition = {
  ...allFields,
  id: "test.unsharded",
  capacity: {
    rpsPerReplica: 1000,
    concurrency: 128,
  },
};

const nodeWith = (component: string, params?: NodeInstance["params"]): NodeInstance => ({
  id: "n1",
  component,
  replicas: 1,
  ...(params ? { params } : {}),
});

/**
 * A component whose ceiling is stated in slots rather than in requests: a socket
 * server, a long poll. No `rpsPerReplica` to author, because the rate it can
 * sustain is not a fact anyone measures directly — it falls out of how many it
 * holds and for how long.
 */
const connectionBound: ComponentDefinition = {
  ...allFields,
  id: "test.connection-bound",
  params: [numberParam("concurrency", ["concurrency"])],
  capacity: {
    concurrency: 1000,
    // Half an hour, which is what makes this different from a request handler.
    serviceTimeMs: { p50: 1_800_000, p99: 1_800_000 },
  },
};

describe("a ceiling stated in slots", () => {
  const rateOf = (component: ComponentDefinition, params?: NodeInstance["params"]) =>
    resolveCapacity(nodeWith(component.id, params), component).rpsPerReplica;

  /** Little's Law: 1000 slots each held 1800s sustain 1000/1800 arrivals. */
  it("derives the arrival rate the slots and the hold imply", () => {
    expect(rateOf(connectionBound)).toBeCloseTo(1000 / 1800, 10);
  });

  /**
   * The point of the derivation. Before it, `utilisation` read `rpsPerReplica`
   * and nothing else, so doubling the connection ceiling — the single most
   * important capacity fact about a socket server — moved no number the tool
   * reported.
   */
  it("responds to the dial, which is why it exists", () => {
    expect(rateOf(connectionBound, { concurrency: 2000 })).toBeCloseTo(2000 / 1800, 10);
  });

  it("halves when the hold doubles", () => {
    const longer: ComponentDefinition = {
      ...connectionBound,
      capacity: { ...connectionBound.capacity, serviceTimeMs: { p50: 3_600_000, p99: 3_600_000 } },
    };

    expect(rateOf(longer)).toBeCloseTo(rateOf(connectionBound) / 2, 10);
  });

  /**
   * A stated rate is never second-guessed. Every shipped component states one,
   * which is why this change moved no figure in `solver-parity.test.ts`.
   */
  it("leaves a component that states its own rate alone", () => {
    expect(rateOf(allFields)).toBe(1000);
  });

  /**
   * `rpsPerReplica: 0` means "traffic source, not a server" — `servedFraction`
   * and `toStatus` both discriminate on it, and it is why a client with no
   * replicas is not `down`. A client states no concurrency either, so the
   * derivation cannot reach it.
   */
  it("leaves a source with no ceiling of any kind a source", () => {
    const client: ComponentDefinition = {
      ...allFields,
      id: "test.source",
      params: [],
      capacity: { serviceTimeMs: { p50: 0, p99: 0 } },
    };

    expect(rateOf(client)).toBe(0);
  });

  /** Slots with no hold state no rate: dividing by zero is not a ceiling. */
  it("declines to derive from slots alone", () => {
    const noHold: ComponentDefinition = {
      ...connectionBound,
      capacity: { concurrency: 1000 },
    };

    expect(rateOf(noHold)).toBe(0);
  });
});

describe("what a write costs once replication is counted", () => {
  /**
   * A read is served by one replica; a write is applied by all of them. The
   * model multiplied BOTH by `replicas`, so three read replicas appeared to
   * triple write throughput — and `storage.sql` shipped saying "a single-writer
   * relational store … capacity here scales with replicas" in one sentence.
   *
   * The multiplier is asserted directly rather than only through a solve,
   * because the interesting cases are the ones that must return exactly 1: each
   * is a different reason, and a solve would let them all pass as "unchanged".
   */
  const costFor = (
    archetype: Archetype | undefined,
    replicas: number,
    shardCount: number,
  ): number => {
    const node: NodeInstance = { id: "n", component: "c", replicas };
    const capacity = toCapacity(replicas, {
      ...resolveCapacity(node, undefined),
      rpsPerReplica: 1000,
      sharding: { shardCount, keySkew: 0 },
    });

    return writeCostMultiplier(archetype, replicas, capacity);
  };

  it("charges an unsharded store's write to every replica", () => {
    expect(costFor("datastore", 4, 1)).toBe(4);
  });

  it("charges nothing extra at one replica, where there is nowhere else to be", () => {
    expect(costFor("datastore", 1, 1)).toBe(1);
  });

  /**
   * **A write goes to every COPY of its partition**, and `replicas / shardCount`
   * is how many copies there are. Eight machines over four partitions is two
   * copies each, so a write costs two — where an unsharded store's every
   * replica is a copy and the multiplier is the whole fleet.
   *
   * This used to return 1 for anything sharded, because `toCapacity` carried a
   * leader bound that already stopped replicas adding capacity for ANYTHING,
   * writes included, and charging on top would have double-counted it. That
   * bound applied to reads too and was wrong for them, so it is gone; the write
   * half it was doing is here, where it can be charged without also taxing the
   * reads. scope-sharding §8.
   */
  it("charges a sharded store per copy of the partition", () => {
    expect(costFor("datastore", 8, 4)).toBe(2);
    expect(costFor("datastore", 4, 4)).toBe(1);
    expect(costFor("datastore", 32, 4)).toBe(8);
  });

  it("leaves anything that is not a datastore alone", () => {
    expect(costFor("service", 8, 1)).toBe(1);
    expect(costFor("cache", 8, 1)).toBe(1);
    expect(costFor("proxy", 8, 1)).toBe(1);
  });

  /** A component the registry does not know is not silently made expensive. */
  it("leaves an unknown component alone", () => {
    expect(costFor(undefined, 8, 1)).toBe(1);
  });

  it("never returns less than one, so a zero-replica node cannot make writes free", () => {
    expect(costFor("datastore", 0, 1)).toBe(1);
  });
});

describe("resolveCapacity", () => {
  /** The registry's own numbers, with the solver's defaults filled in around them. */
  const allFieldsResolved = {
    rpsPerReplica: 1000,
    serviceTimeMs: { p50: 12, p99: 45 },
    concurrency: 128,
    // Not declared, so it resolves to the count held at saturation —
    // `rpsPerReplica × p50`, which makes the contended share exactly 1.
    parallelServers: 12,
    queueDepth: 512,
    hitRate: 0.5,
    baseErrorRate: 0.001,
    costUnits: 2,
    shedAbove: 1,
    sharding: { shardCount: 4, keySkew: 0 },
    // States its own rate, so nothing was derived from its concurrency.
    ceilingFromConcurrency: false,
  };

  it("passes every stated number through when params is absent", () => {
    expect(resolveCapacity(nodeWith("test.all-fields"), allFields)).toEqual(allFieldsResolved);
  });

  it("passes every stated number through when params is empty", () => {
    expect(resolveCapacity(nodeWith("test.all-fields", {}), allFields)).toEqual(allFieldsResolved);
  });

  it("is entirely defaults when the component is unresolved", () => {
    // Not `{}`. A node naming a component the registry does not have is still
    // simulable (invariant 6), and the solver needs a number for every field —
    // so the answer is the neutral one: no ceiling, no work, no queue bound.
    expect(resolveCapacity(nodeWith("nothing.here"), undefined)).toEqual({
      rpsPerReplica: 0,
      serviceTimeMs: { p50: 0, p99: 0 },
      concurrency: 0,
      // No throughput and no service time, so nothing is held in flight.
      parallelServers: 0,
      queueDepth: Infinity,
      shedAbove: 1,
      baseErrorRate: 0,
      hitRate: 0,
      costUnits: 0,
      sharding: { shardCount: 1, keySkew: 0 },
      ceilingFromConcurrency: false,
    });
  });

  it("overrides shardCount, leaving keySkew at its registry default", () => {
    // `strategy` is gone from the resolved view: it is an enum for the language
    // layer and the solver has never read it.
    const resolved = resolveCapacity(nodeWith("test.all-fields", { shardCount: 16 }), allFields);
    expect(resolved.sharding).toEqual({ shardCount: 16, keySkew: 0 });
  });

  it("overrides keySkew, leaving shardCount at its registry default", () => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", { keySkew: 0.7 }), allFields);
    expect(resolved.sharding).toEqual({ shardCount: 4, keySkew: 0.7 });
  });

  it("clamps a nonsensical shard count and skew rather than passing them on", () => {
    // The clamps used to live in `toCapacity`, which meant every other reader
    // was trusting a number nobody had checked.
    const wild = resolveCapacity(nodeWith("test.all-fields", { shardCount: 0 }), allFields);
    expect(wild.sharding.shardCount).toBe(1);

    const overskewed = resolveCapacity(nodeWith("test.all-fields", { keySkew: 4 }), allFields);
    expect(overskewed.sharding.keySkew).toBe(1);
  });

  it("scales p99 by the same ratio the param moves p50, rather than writing p50 alone", () => {
    const resolved = resolveCapacity(
      nodeWith("test.all-fields", { serviceTimeP50Ms: 24 }),
      allFields,
    );
    // 24 / 12 = 2×, so p99 goes from 45 to 90 — the ratio the registry
    // shipped is preserved, not just the raw override value stored.
    expect(resolved.serviceTimeMs).toEqual({ p50: 24, p99: 90 });
  });

  describe("the service-time pair, and which half the design was willing to state", () => {
    const resolvedWith = (params: Record<string, number>) =>
      resolveCapacity(nodeWith("test.all-fields", params), allFields).serviceTimeMs;

    it("is the registry's own pair when neither half is stated", () => {
      // The identity that keeps every design written before the tail was
      // settable bit-for-bit: with no override the ratio is 1.
      expect(resolvedWith({})).toEqual({ p50: 12, p99: 45 });
    });

    it("takes a stated tail literally rather than scaling it", () => {
      // The whole point. A measured p99 is a measurement, not a correction to
      // the registry's assumed shape — 12/20 is a ratio of 1.67 where the
      // component ships 3.75, which is what a real tail looks like against a
      // generic one.
      expect(resolvedWith({ serviceTimeP99Ms: 20 })).toEqual({ p50: 12, p99: 20 });
    });

    it("holds both when both are stated, inventing neither", () => {
      expect(resolvedWith({ serviceTimeP50Ms: 5, serviceTimeP99Ms: 41 })).toEqual({
        p50: 5,
        p99: 41,
      });
    });

    it("does not let a stated median move a stated tail", () => {
      /*
       * The order-independence, asserted from the outside. Params fold in
       * registry-declared order, so a p50 applied after a p99 would otherwise
       * scale the tail it was just told — 5/12 of 45 is 18.75, and the number
       * that must come back is the 41 somebody measured.
       */
      expect(resolvedWith({ serviceTimeP50Ms: 5, serviceTimeP99Ms: 41 }).p99).toBe(41);
      expect(resolvedWith({ serviceTimeP99Ms: 41, serviceTimeP50Ms: 5 }).p99).toBe(41);
    });

    it("clamps a tail stated below its own median rather than refusing it", () => {
      // Not a distribution — `toSigma` would hand the walk a negative sigma.
      // Clamped because a design is always simulable (invariant 6); a COMPONENT
      // shipping such a pair fails at load instead.
      expect(resolvedWith({ serviceTimeP50Ms: 40, serviceTimeP99Ms: 10 })).toEqual({
        p50: 40,
        p99: 40,
      });
    });
  });

  it("maps errorRate onto baseErrorRate, never a bare errorRate key", () => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", { errorRate: 0.05 }), allFields);
    expect(resolved.baseErrorRate).toBe(0.05);
    expect(resolved).not.toHaveProperty("errorRate");
  });

  type DirectField = "rpsPerReplica" | "concurrency" | "queueDepth" | "hitRate";

  it.each<[DirectField, number]>([
    ["rpsPerReplica", 5000],
    ["concurrency", 256],
    ["queueDepth", 1024],
    ["hitRate", 0.9],
  ])("maps %s directly onto the same-named capacity field", (field, value) => {
    const resolved = resolveCapacity(nodeWith("test.all-fields", { [field]: value }), allFields);
    expect(resolved[field]).toBe(value);
  });

  it("treats a type-mismatched param value as absent rather than throwing", () => {
    const malformed = nodeWith("test.all-fields", {
      // A stale design predating a param's kind change, or a hand-edited share
      // link — `resolveCapacity` must not throw on it (invariant 6).
      rpsPerReplica: "not-a-number" as unknown as number,
    });

    expect(() => resolveCapacity(malformed, allFields)).not.toThrow();
    expect(resolveCapacity(malformed, allFields).rpsPerReplica).toBe(1000);
  });

  it("ignores a shardCount override when the component declares no sharding block", () => {
    // Still inert, just spelled as "one shard" rather than as absence — a
    // component with the param and no `sharding` is a registry bug, and the
    // override staying visibly ineffective is what surfaces it.
    const resolved = resolveCapacity(nodeWith("test.unsharded", { shardCount: 8 }), unsharded);
    expect(resolved.sharding).toEqual({ shardCount: 1, keySkew: 0 });
  });

  it("ignores a keySkew override when the component declares no sharding block", () => {
    const resolved = resolveCapacity(nodeWith("test.unsharded", { keySkew: 0.5 }), unsharded);
    expect(resolved.sharding).toEqual({ shardCount: 1, keySkew: 0 });
  });
});

describe("what the charged rate turns out to be", () => {
  /*
   * Charging every write against an inflated fleet pool READS as a device: the
   * capacity answer comes out right through a ratio that seems to describe no
   * actual machine. It is not a device. Fixed because an algebraic identity
   * nobody checked is one somebody later "simplifies" — and because the shape
   * of the argument for it was, first time round, a reservation about the
   * model rather than a proof about it.
   */
  const RPS_PER_REPLICA = 50_000;

  const modelled = (reads: number, writes: number, replicas: number): number =>
    chargedForUtilisation(reads + writes, writes, replicas) / (replicas * RPS_PER_REPLICA);

  /** Every write, plus this box's 1/N share of the reads, over one box. */
  const busiestReplica = (reads: number, writes: number, replicas: number): number =>
    (writes + reads / replicas) / RPS_PER_REPLICA;

  it("is the busiest replica's occupancy, at every fleet size and every mix", () => {
    [1, 2, 3, 6, 12, 40].forEach((replicas) => {
      [0, 0.1, 0.5, 0.8, 1].forEach((writeShare) => {
        const writes = 10_000 * writeShare;
        const reads = 10_000 - writes;

        expect(modelled(reads, writes, replicas)).toBeCloseTo(
          busiestReplica(reads, writes, replicas),
          12,
        );
      });
    });
  });

  it("leaves write capacity flat as the fleet grows, which is the point of it", () => {
    // The claim a single-writer store makes about itself: replicas buy reads
    // and buy nothing at all for writes.
    const allWrites = [1, 3, 6, 12].map((replicas) => modelled(0, 10_000, replicas));

    allWrites.forEach((utilisation) => expect(utilisation).toBeCloseTo(allWrites[0] ?? 0, 12));
  });
});

describe("scaledReplicas", () => {
  /**
   * The fleet a node is actually running, which was `node.replicas` for every
   * node in every design until `autoscale` existed.
   *
   * The distinction this fixes is what the scaler can SEE. It sizes for the load
   * it is offered against a per-replica rate — a capacity planner's arithmetic —
   * and it is deliberately blind to the shard skew and the replication cost that
   * `toCapacity` knows about. That blindness is why a hot partition survives
   * autoscaling, which is the finding the model exists to keep.
   */
  const resolved = resolveCapacity({ id: "n", component: "c", replicas: 1 }, undefined);
  const bounded = { ...resolved, rpsPerReplica: 1000 };

  const node = (replicas: number, autoscale?: NodeInstance["autoscale"]): NodeInstance => ({
    id: "n",
    component: "c",
    replicas,
    ...(autoscale === undefined ? {} : { autoscale }),
  });

  it("is the declared count when no policy is declared, at any load", () => {
    // The identity every design written before this relies on.
    expect(getScaledReplicas(node(4), bounded, 0)).toBe(4);
    expect(getScaledReplicas(node(4), bounded, 1_000_000)).toBe(4);
  });

  it("sizes for the load against the target utilisation", () => {
    // 10,000 rps at 1,000 per replica and a 0.7 target needs ceil(10000/700)
    // = 15 machines, which is the arithmetic somebody does on a whiteboard.
    expect(getScaledReplicas(node(1, { maxReplicas: 100 }), bounded, 10_000)).toBe(15);
  });

  it("honours a stated target over the model's own comfortable point", () => {
    // At 0.5 the same load needs 20; a team that runs hotter needs fewer.
    expect(
      getScaledReplicas(node(1, { maxReplicas: 100, targetUtilisation: 0.5 }), bounded, 10_000),
    ).toBe(20);
    expect(
      getScaledReplicas(node(1, { maxReplicas: 100, targetUtilisation: 1 }), bounded, 10_000),
    ).toBe(10);
  });

  it("never drops below the declared count", () => {
    // `replicas` is the floor, not a starting guess: a policy adds machines to
    // what the design says it has and never takes them away.
    expect(getScaledReplicas(node(8, { maxReplicas: 100 }), bounded, 0)).toBe(8);
    expect(getScaledReplicas(node(8, { maxReplicas: 100 }), bounded, 700)).toBe(8);
  });

  it("stops at the ceiling, which is the finding rather than the failure", () => {
    expect(getScaledReplicas(node(1, { maxReplicas: 12 }), bounded, 10_000)).toBe(12);
  });

  it("keeps the floor when a ceiling is declared below it", () => {
    // A design somebody should fix, not a fleet that shrinks to obey it.
    expect(getScaledReplicas(node(10, { maxReplicas: 2 }), bounded, 10_000)).toBe(10);
  });

  it("is blind to the shard skew, which is why a hot partition survives it", () => {
    /*
     * The load-bearing choice. `toCapacity` knows a hot partition reaches only
     * the machines holding it, so `effectiveRps` can be a fraction of the
     * fleet's own total — and feeding THAT back here would scale to the ceiling
     * forever, chasing a utilisation more machines cannot lower.
     *
     * A planner does not have that number. It sizes for the traffic, assuming
     * it lands evenly, which is exactly the assumption a hot key breaks.
     */
    const skewed = { ...bounded, sharding: { shardCount: 4, keySkew: 0.85 } };

    expect(getScaledReplicas(node(1, { maxReplicas: 100 }), skewed, 10_000)).toBe(15);
    // The fleet it sized is nowhere near enough, and that is the point: the
    // shard penalty is still there, on 15 machines instead of 1.
    expect(toCapacity(15, skewed).effectiveRps).toBeLessThan(10_000);
  });
});
