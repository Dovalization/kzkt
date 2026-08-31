import { SOLVER_FIELD_DOMAIN } from "kzkt/registry/component";

import { ratesAt, type SegmentRates } from "./by-segment";
import { edgeContribution } from "./edge";
import { toMean } from "./lognormal";

import type { DesignIndex } from "./design-index";
import type { Flow } from "./graph";
import type { Design, NodeInstance } from "kzkt/design/design";
import type {
  Archetype,
  ComponentDefinition,
  DeclaredCapacity,
  SolverField,
} from "kzkt/registry/component";
import type { Derivation, ErrorBreakdown, LatencySplit, NodeState } from "kzkt/simulation/output";

/**
 * Everything about one node: what it can absorb, and what the settled
 * answer at it looks like once the fixed point has run.
 *
 * Two questions, in the order the solver actually needs them. First,
 * capacity — resolving the registry's declared numbers against a node's own
 * sparse `params` (`resolveCapacity`), then multiplying that out across
 * `replicas` into what the fleet can actually reach (`toCapacity`), shard
 * skew included. Second, the settled `NodeState` — `toNodeState` shapes
 * whatever `graph.ts`'s walk left at this node (offered, served, latency,
 * failure) into the public figure a board reads.
 */

// ── Resolving the registry's numbers against this node ──────────────

/**
 * The solver's view of a component: every field present, every default already
 * decided.
 *
 * `DeclaredCapacity` is what a contributor writes, so almost all of it is optional —
 * a client states no throughput, a service states no hit rate. The solver then
 * spelled `?? 0` and `?? 1` at every read, which put a MODELLING DECISION at
 * each call site: "no `rpsPerReplica`" meaning "no ceiling" was restated in four
 * places, and each one could have drifted. They are decided once, here, where
 * they can be argued with together.
 *
 * `strategy` is deliberately absent. It is an enum for the language layer and
 * the solver has never read it; carrying it would suggest otherwise.
 */
export interface ResolvedCapacity {
  /**
   * `0` means no throughput ceiling AT ALL — a traffic source rather than a
   * server. Both `servedFraction` and `toStatus` discriminate on exactly this,
   * and it is why a client with zero replicas is not "down": it was never
   * serving.
   */
  rpsPerReplica: number;
  /** `0` contributes nothing to a latency budget, which is what a client does. */
  serviceTimeMs: { p50: number; p99: number };
  /** `0` means unbounded — the in-flight ratio is only computed above zero. */
  concurrency: number;
  /** `Infinity` means an unbounded queue, so `min(waiting, …)` needs no branch. */
  queueDepth: number;
  /** `1` means it never sheds early: nothing is refused until capacity is gone. */
  shedAbove: number;
  /** `0` means nothing fails on its own account. Nothing is perfect, but the
   *  registry is where imperfection gets stated. */
  baseErrorRate: number;
  /** `0` absorbs nothing. Only a `cache` forwards less than it receives. */
  hitRate: number;
  /**
   * `0` costs nothing — a `client` has no capacity ceiling either. No
   * `SolverField` maps to it, the same way none maps to `shedAbove`: a
   * dimensionless weight is not a physics input a design-level param tunes,
   * it is a registry fact multiplied by `replicas` in `toCapacity`.
   */
  costUnits: number;
  /** One shard, evenly keyed — the shape every unsharded component has. */
  sharding: { shardCount: number; keySkew: number };
  /**
   * Whether `rpsPerReplica` above was DERIVED from `concurrency` rather than
   * stated — see `rateFromConcurrency`.
   *
   * Recorded because the decision is only visible here. Once the rate is
   * resolved the two cases are one number, and "this node's ceiling is slots"
   * is a different claim from "this node is busy" — the face spends it to show
   * occupancy where a rate-bound component shows a latency.
   */
  ceilingFromConcurrency: boolean;
}

/**
 * The registry states a default; a node's sparse `params` can override some of
 * it. `Param.affects` is the declared bridge between the two — this is
 * where it actually gets walked. Before this, nothing in the solver read
 * `node.params` at all, so the bridge was declared and dead.
 *
 * Walked in registry-declared order, not `Object.keys(node.params)` order:
 * resolution has to be deterministic for the same logical input (invariant 1),
 * and object key order is an accident of how the value was constructed, not
 * part of the contract.
 */
export function resolveCapacity(
  node: NodeInstance,
  component: ComponentDefinition | undefined,
): ResolvedCapacity {
  return withSolverDefaults(component ? overriddenCapacity(node, component) : {});
}

/**
 * Every solver field this node states a number for, in registry-declared order.
 *
 * Collected before any of it is applied, which is what lets `applyField` answer
 * a question about ANOTHER field — the service-time pair needs to know whether
 * its tail was stated before it decides whether to scale it, and folding one
 * field at a time cannot say. A `Map` keeps insertion order, so this is as
 * deterministic as the reduce it replaces (invariant 1).
 *
 * Invariant 10: text never reaches the solver. A stored value that doesn't
 * match the param's own kind — stale or malformed design data — is treated as
 * absent, not thrown; `solve()` doesn't get to refuse a design (invariant 6).
 */
const declaredOverrides = (
  node: NodeInstance,
  component: ComponentDefinition,
): Map<SolverField, number> => {
  const overrides = new Map<SolverField, number>();

  component.params.forEach((spec) => {
    const value = node.params?.[spec.key];
    if (spec.kind !== "number" || typeof value !== "number") return;

    (spec.affects ?? []).forEach((field) => {
      overrides.set(field, value);
    });
  });

  return overrides;
};

const overriddenCapacity = (
  node: NodeInstance,
  component: ComponentDefinition,
): DeclaredCapacity => {
  const overrides = declaredOverrides(node, component);

  return [...overrides].reduce(
    (capacity, [field, value]) =>
      applyField(capacity, field, { value, overrides, registryDefault: component.capacity }),
    component.capacity,
  );
};

const clampToSolverFieldDomain = (field: SolverField, value: number): number => {
  const { min, max } = SOLVER_FIELD_DOMAIN[field];
  return Math.min(Math.max(value, min), max);
};

/**
 * The arrival rate a bounded-concurrency component can sustain, when it states
 * a ceiling in slots rather than in requests.
 *
 * Little's Law, the same relation `inFlightRatio` already reads in the other
 * direction: N slots each held for W seconds sustain N/W arrivals. A component
 * that holds a connection for the length of a session — a socket server, a long
 * poll — has no natural rate to author, and the one it does have is this.
 *
 * Reached only when `rpsPerReplica` is absent — the `??` below is what says a
 * stated rate always wins — and only above zero concurrency, which keeps the `0`
 * sentinel meaning what it always has. No shipped component reaches it: they all
 * state both, and a param can only set a field rather than remove one.
 *
 * Slots with no hold derive nothing. Dividing by a zero wait is not a ceiling,
 * and a component that states neither is a traffic source.
 */
const rateFromConcurrency = (capacity: DeclaredCapacity): number | undefined => {
  const holdMs = capacity.serviceTimeMs?.p50 ?? 0;
  if (!capacity.concurrency || holdMs <= 0) return undefined;

  return capacity.concurrency / (holdMs / 1000);
};

/**
 * Every default the solver used to restate at its call sites, in one list.
 *
 * The clamps live here too, and they are the last line rather than the only
 * one: this is the single point both sources of a number pass through — the
 * registry's own `capacity`, and a user's `params` override merged over it by
 * `overriddenCapacity` — so one clamp here defends against both.
 *
 * The bounds come from `SOLVER_FIELD_DOMAIN` rather than being spelled here.
 * They used to be spelled here, for `shardCount` and `keySkew` only, and that
 * was exactly the problem: the clamp knew `keySkew` was a fraction and the
 * registry did not, so `event-stream.yaml` authored a 1–20 ratio that silently
 * pinned to 1 and cost the component 92% of its throughput. Now the clamp and
 * the registry check read the same table and cannot disagree.
 *
 * `shedAbove` and `costUnits` stay unclamped: no `SolverField` maps to either,
 * so no param can reach them and the registry is their only author.
 */
const withSolverDefaults = (capacity: DeclaredCapacity): ResolvedCapacity => {
  // Read once: the resolved rate and the flag saying where it came from are two
  // readings of one decision, and computing it twice invites them to disagree.
  const derivedRate = rateFromConcurrency(capacity);

  return {
    rpsPerReplica: clampToSolverFieldDomain(
      "rpsPerReplica",
      capacity.rpsPerReplica ?? derivedRate ?? 0,
    ),
    ceilingFromConcurrency: capacity.rpsPerReplica === undefined && derivedRate !== undefined,
    serviceTimeMs: {
      p50: clampToSolverFieldDomain("serviceTimeP50Ms", capacity.serviceTimeMs?.p50 ?? 0),
      p99: clampToSolverFieldDomain("serviceTimeP99Ms", capacity.serviceTimeMs?.p99 ?? 0),
    },
    concurrency: clampToSolverFieldDomain("concurrency", capacity.concurrency ?? 0),
    queueDepth: clampToSolverFieldDomain("queueDepth", capacity.queueDepth ?? Infinity),
    shedAbove: capacity.shedAbove ?? 1,
    baseErrorRate: clampToSolverFieldDomain("errorRate", capacity.baseErrorRate ?? 0),
    hitRate: clampToSolverFieldDomain("hitRate", capacity.hitRate ?? 0),
    costUnits: capacity.costUnits ?? 0,
    sharding: {
      shardCount: clampToSolverFieldDomain("shardCount", capacity.sharding?.shardCount ?? 1),
      keySkew: clampToSolverFieldDomain("keySkew", capacity.sharding?.keySkew ?? 0),
    },
  };
};

/**
 * One `SolverField` landing on the `DeclaredCapacity` it actually feeds.
 *
 * Two are not a plain rename:
 *  - `errorRate` maps to `baseErrorRate`, the input a contributor tunes.
 *    `errorRate` on `NodeState` is a solver *output* (offered/served/base
 *    combined) — writing a `resolved.errorRate` key would create a field
 *    nothing reads, the same failure shape as the bug this function exists
 *    to fix.
 *  - the two service-time fields are two quantiles of ONE value, so they share
 *    an arm that rebuilds the whole pair — see `resolveServiceTime`.
 *
 * **That shared arm is the order-independence, and it is structural rather than
 * a convention to remember.** Params fold in registry-declared order, so a
 * component listing its p99 param above its p50 would otherwise have the p50's
 * scaling overwrite a stated tail. Both labels compute the complete pair from
 * the same two inputs, so whichever runs last produces the same answer.
 *
 * `shardCount`/`keySkew` only apply when the component already declares a
 * `sharding` block. A component with the param but no `sharding` in its
 * capacity is a registry bug; fabricating a `strategy` to hold the override
 * would hide it instead of leaving it visibly inert.
 */
function applyField(
  capacity: DeclaredCapacity,
  field: SolverField,
  declared: {
    value: number;
    overrides: ReadonlyMap<SolverField, number>;
    registryDefault: DeclaredCapacity;
  },
): DeclaredCapacity {
  const { value, overrides, registryDefault } = declared;

  switch (field) {
    case "rpsPerReplica":
      return { ...capacity, rpsPerReplica: value };
    case "concurrency":
      return { ...capacity, concurrency: value };
    case "queueDepth":
      return { ...capacity, queueDepth: value };
    case "hitRate":
      return { ...capacity, hitRate: value };
    case "errorRate":
      return { ...capacity, baseErrorRate: value };
    case "serviceTimeP50Ms":
    case "serviceTimeP99Ms":
      return { ...capacity, serviceTimeMs: resolveServiceTime(overrides, registryDefault) };
    case "shardCount":
      return capacity.sharding
        ? { ...capacity, sharding: { ...capacity.sharding, shardCount: value } }
        : capacity;
    case "keySkew":
      return capacity.sharding
        ? { ...capacity, sharding: { ...capacity.sharding, keySkew: value } }
        : capacity;
    default: {
      const exhaustive: never = field;
      return exhaustive;
    }
  }
}

/**
 * The pair the solver actually walks: a median, a tail, and which of them the
 * design was willing to state.
 *
 * The solver reads BOTH quantiles — the walk carries two tracks and `edge.ts`
 * fits its distribution to the pair — so a design that could move only the
 * median had to invent a tail. It did that by SCALING: `p99` moved by the same
 * factor the param moved `p50` away from the registry default, keeping the
 * shipped p99/p50 ratio fixed across the override. That is the right guess when
 * somebody is tuning a component's own work — a leaner handler, a slower disk
 * shifts the whole curve rather than reshaping it — and it stays the behaviour
 * when only the median is stated.
 *
 * **It was the wrong guess for a measurement, which is why the tail is settable
 * now.** Real tails run flatter than the registry's generic shapes, so the
 * invention was not small: a service whose measured ratio is 1.5 was handed the
 * app server's 3.75, and a trace import — which knows both numbers from the
 * spans it just read — had nowhere to put the one it had actually observed. A
 * stated p99 REPLACES the ratio rather than being scaled by it, because a
 * measurement is not a correction to an assumption.
 *
 * Four cases, and the first is the identity that keeps every existing design
 * bit-for-bit:
 *
 * | stated  | p50              | p99                          |
 * | ------- | ---------------- | ---------------------------- |
 * | neither | registry default | registry default             |
 * | p50     | as stated        | scaled, keeping the ratio    |
 * | p99     | registry default | as stated                    |
 * | both    | as stated        | as stated                    |
 *
 * The `max` is not defensive: a p99 below the p50 is not a distribution, and
 * `toSigma` would hand the walk a negative sigma. Clamped rather than refused,
 * because a design is always simulable (invariant 6) — and a component that
 * ships such a pair fails at load instead, where a contributor sees it.
 */
function resolveServiceTime(
  overrides: ReadonlyMap<SolverField, number>,
  registryDefault: DeclaredCapacity,
): { p50: number; p99: number } {
  const defaultP50 = registryDefault.serviceTimeMs?.p50 ?? 0;
  const defaultP99 = registryDefault.serviceTimeMs?.p99 ?? 0;

  const p50 = overrides.get("serviceTimeP50Ms") ?? defaultP50;
  const ratio = defaultP50 > 0 ? p50 / defaultP50 : 1;
  const p99 = overrides.get("serviceTimeP99Ms") ?? defaultP99 * ratio;

  return { p50, p99: Math.max(p50, p99) };
}

// ── What the fleet can absorb, and how a shard skew eats into it ────

/** Above this a node is visibly working rather than coasting. */
export const QUEUEING_UTILISATION = 0.7;

export interface Capacity {
  /** Requests per second the node can serve, after any shard penalty. */
  effectiveRps: number;
  /** The whole fleet's throughput: every replica, key distribution ignored. */
  nominalRps: number;
  /** Share of traffic landing on the busiest shard. `1` when unsharded. */
  hottestShardShare: number;
  shardCount: number;
  /**
   * The registry's per-replica weight, multiplied out across the fleet — the
   * same shape as `nominalRps`. Unaffected by skew: cost is what is
   * provisioned, not what is reachable, and a hot shard does not change the
   * bill.
   */
  costUnits: number;
}

/**
 * A skewed key does not reduce total capacity — it reduces the capacity you can
 * actually reach, because the hottest shard saturates while the others idle.
 *
 * At `keySkew` 0 the hottest shard takes `1/shardCount`. At 1 it takes
 * everything, and the effective capacity is a single shard's.
 *
 * **What a single shard's is, is the machine it lives on.** This divided
 * `evenKeyRps` by `shardCount` instead — the fleet's throughput split evenly
 * among partitions — which is the same number exactly where the leader bound
 * binds, because there `evenKeyRps / shardCount` IS `rpsPerReplica`. Where it
 * does not bind, which is every deployment with more partitions than machines,
 * it handed the hot partition a slice of the fleet: a four-shard store on two
 * replicas gave its hot shard 6,000 rps when the box it sits on can serve
 * 12,000. A partition lives on one machine, and a partition taking most of the
 * traffic gets most of that machine — the others sharing the box are, by the
 * definition of a hot key, quiet.
 *
 * So the ceiling is `rpsPerReplica`, and `min` against `evenKeyRps` keeps the
 * fleet's own total as the other bound. The two forms agree at every point the
 * old one was right and part company only where it gave a shard less than a
 * box, which is the evidence for the change rather than the claim: a
 * replacement agreeing nowhere would be a different model, and one agreeing
 * everywhere would be a no-op. `docs/scoping/scope-sharding.md` §3.
 *
 * One consequence to know before reading `skewPenalty`: it used to reduce to
 * `1 + keySkew × (shardCount − 1)`, independent of `replicas` entirely, and it
 * no longer does. It grows with replicas now — add machines a hot partition
 * cannot reach and the unreachable share genuinely grows.
 *
 * **A shard is a unit of serialisation for WRITES, and only for writes.** That
 * used to be a bound on the fleet's whole throughput — an even key capped at
 * `shardCount × rpsPerReplica`, replicas helping only up to one machine per
 * shard — and it was applied to reads as well, while the unsharded case was
 * exempted from it entirely. Two readings of who serves a read, in one
 * function: splitting a store into two partitions quartered its read capacity
 * and splitting it into sixteen gave the capacity back.
 *
 * A partition is readable from every machine holding a copy of it, so reads
 * scale with `replicas` and nothing here subtracts for partitioning. What one
 * leader serialises is the write, and `writeCostMultiplier` charges that — as
 * `copiesPerShard`, because a write is applied to every copy. The two are the
 * same quantity read in opposite directions, which is why the old
 * `shardCount === 1` special case existed twice and now exists nowhere.
 * `docs/scoping/scope-sharding.md` §8.
 */
export function toCapacity(node: NodeInstance, resolved: ResolvedCapacity): Capacity {
  const nominalRps = resolved.rpsPerReplica * node.replicas;

  // Already defaulted and clamped by `withSolverDefaults`, so the arithmetic
  // below can just be arithmetic.
  const { shardCount, keySkew } = resolved.sharding;
  const evenShare = 1 / shardCount;
  const hottestShardShare = evenShare + keySkew * (1 - evenShare);

  /**
   * How many machines hold each partition, which is the one quantity the rest
   * of this reduces to.
   *
   * `replicas / shardCount`, floored at one: four partitions on two machines
   * puts two partitions on each, so each partition has exactly one copy and a
   * fractional answer would be a machine that does not exist.
   */
  const copiesPerShard = Math.max(1, node.replicas / shardCount);

  // The hot partition can use every machine that holds a copy of it, and
  // `nominalRps` is the other bound — a store cannot beat its own fleet.
  const oneShardCeiling = copiesPerShard * resolved.rpsPerReplica;

  return {
    nominalRps,
    shardCount,
    hottestShardShare,
    effectiveRps: Math.min(nominalRps, oneShardCeiling / hottestShardShare),
    costUnits: resolved.costUnits * node.replicas,
  };
}

/**
 * What one write costs, measured in reads, once replication is counted.
 *
 * A read is served by one replica. A write is applied by all of them, so the
 * thing that scales write capacity is how many machines hold DISTINCT keys —
 * `shardCount` — rather than how many hold a copy. Unsharded that is one
 * machine however large the fleet, which is exactly what `storage.sql` says
 * about itself ("a single-writer relational store") while the arithmetic here
 * scaled its writes with `replicas` anyway. Both halves of that contradiction
 * shipped in one sentence of its own summary.
 *
 * Datastores only. Stateless replicas have nothing to replicate, and a cache
 * already spends `kind` on which reads it can absorb rather than on where a
 * write lands.
 *
 * UNSHARDED datastores only, and that restriction is load-bearing rather than
 * cautious. A sharded store already pays for this through the leader bound in
 * `toCapacity` — past one machine per shard, extra replicas add no capacity
 * for anything, writes included. Charging writes again on top double-counts one
 * constraint, and the symptom is not subtle: a four-shard store taken from four
 * replicas to eight went from 83% to 100% utilisation under identical load,
 * which says adding a machine increased the work.
 *
 * Returns 1 — today's number to the last digit — for every sharded store, every
 * single-replica node, and every design with no write segment, which together
 * are why this moved nothing in the parity corpus.
 */
export const writeCostMultiplier = (
  archetype: Archetype | undefined,
  node: NodeInstance,
  capacity: Capacity,
): number => (archetype === "datastore" ? Math.max(1, node.replicas / capacity.shardCount) : 1);

/**
 * Offered load with each write charged what it actually costs the fleet.
 *
 * Expressed as a heavier write rather than a smaller capacity on purpose:
 * `effectiveRps` already carries the leader bound and the skew penalty, and
 * dividing a second thing into it would put two different notions of capacity
 * in one number. What a caller offered is unchanged — `offeredRps` stays the
 * real rate, because that is what the face reports.
 *
 * **The number that comes out is the PRIMARY's occupancy, exactly**, which is
 * worth stating because it does not look like it. Charging every write against
 * an inflated fleet pool reads as a device that produces the right capacity
 * through a ratio describing no actual machine, and it is not one:
 *
 *     (reads + writes × N) / (N × rpsPerReplica)
 *   = (writes + reads / N) / rpsPerReplica
 *
 * The right-hand side is the one box that takes every write plus its 1/N share
 * of the reads, over one box's capacity. So `utilisation` on an unsharded store
 * is the busiest replica's, which is the only reading a capacity figure should
 * be — the others are idler, and no ceiling is about them. `tests/node.test.ts`
 * pins the identity, because an algebraic coincidence nobody checked is one
 * somebody later "fixes".
 */
export const chargedForUtilisation = (
  offeredRps: number,
  writeRps: number,
  multiplier: number,
): number => offeredRps + writeRps * (multiplier - 1);

/**
 * Latency inflation as a queue fills.
 *
 * `service / (1 − utilisation)` is the M/M/1 waiting time, which is wrong in
 * every detail and right in the only respect that matters here: it is flat
 * while there is headroom and goes vertical as headroom runs out. A linear
 * model would show a database at 99% looking 1% worse than one at 98%, which
 * is the opposite of what saturation feels like.
 *
 * Clamped, because at exactly 1 the real answer is infinity and a chart cannot
 * draw that.
 */
const MAX_UTILISATION_FOR_LATENCY = 0.985;

export const queueingFactor = (utilisation: number): number =>
  1 / (1 - Math.min(Math.max(utilisation, 0), MAX_UTILISATION_FOR_LATENCY));

/**
 * The solver's working, shown to the user.
 *
 * Emitted from the first version rather than retrofitted. By the time a solver
 * has grown enough branches to need explaining, an instrumented re-run explains
 * a computation that has already drifted from the one that produced the number.
 */
function utilisationDerivation(
  settled: SettledNode,
  contributors: NonNullable<Derivation["contributors"]>,
): Derivation {
  const { offeredRps, writeRps, capacity, node, resolved } = settled;
  const isSkewed = capacity.shardCount > 1 && capacity.hottestShardShare > 1 / capacity.shardCount;

  const writeCost = writeCostMultiplier(settled.archetype, node, capacity);
  const isReplicationBound = writeCost > 1 && writeRps > 0;

  // Composed rather than enumerated: what a write costs, then which replicas
  // actually serve, then whether skew eats into what they can reach. Each
  // clause appears only when it moves the number, so an untouched store still
  // reads as one product.
  const offeredTerm = isReplicationBound ? "(reads + writes × writeCost)" : "offered";
  const skewTerm = isSkewed ? " ÷ (shards × hottestShardShare)" : "";

  return {
    equation: `utilisation = ${offeredTerm} / (replicas × rpsPerReplica${skewTerm})`,
    terms: [
      ...(isReplicationBound
        ? [
            { label: "reads", value: offeredRps - writeRps, unit: "rps" as const },
            { label: "writes", value: writeRps, unit: "rps" as const },
            { label: "writeCost", value: writeCost, unit: "count" as const },
          ]
        : [{ label: "offered", value: offeredRps, unit: "rps" as const }]),
      { label: "replicas", value: node.replicas, unit: "count" },
      { label: "rpsPerReplica", value: resolved.rpsPerReplica, unit: "rps" },
      ...(isSkewed
        ? [{ label: "shards", value: capacity.shardCount, unit: "count" as const }]
        : []),
      ...(isSkewed
        ? [
            {
              label: "hottestShardShare",
              value: capacity.hottestShardShare,
              unit: "percent" as const,
            },
          ]
        : []),
    ],
    result:
      capacity.effectiveRps > 0
        ? chargedForUtilisation(offeredRps, writeRps, writeCost) / capacity.effectiveRps
        : 0,
    ...(contributors.length > 0 ? { contributors } : {}),
  };
}

// ── Shaping the settled answer at this node ──────────────────────────

/**
 * Where the fixed point left one node: what it was offered, what it served, and
 * the capacity both are measured against.
 *
 * Derived for every node before any `NodeState` is shaped, because several of
 * these need each other — `utilisation` feeds `status`, `concurrencyLimit`
 * feeds `queueDepth`, and both need the resolved capacity rather than the
 * registry's.
 */
export interface SettledNode {
  node: NodeInstance;
  /** What KIND of thing this is, for the figures only an archetype has. */
  archetype: Archetype | undefined;
  resolved: ResolvedCapacity;
  capacity: Capacity;
  offeredBySegment: SegmentRates;
  servedBySegment: SegmentRates;
  offeredRps: number;
  /**
   * The write share of `offeredBySegment`. Carried rather than recomputed
   * because `utilisation` is charged with it and the derivation has to show
   * the same split the number was made from — see `writeCostMultiplier`.
   */
  writeRps: number;
  servedRps: number;
  utilisation: number;
  /**
   * Multiplied out across replicas here. `DeclaredCapacity` states it per replica
   * — "All values are per replica. The solver multiplies by `replicas`" — and
   * used unmultiplied, a six-replica service looked six times more crowded
   * than it was.
   */
  concurrencyLimit: number;
}

/**
 * Takes the settled node rather than five of its readings, because four of the
 * five were already fields of it — and unpacked, `offeredRps` and `utilisation`
 * and `replicas` are three bare numbers a caller can transpose (CS015). Only
 * `inFlightRatio` is derived at the call site, so only it travels alone.
 */
export const toStatus = (settled: SettledNode, inFlightRatio: number): NodeState["status"] => {
  const { offeredRps, utilisation, resolved } = settled;
  const { replicas } = settled.node;

  // A source has no ceiling, so it is never anything but idle or healthy.
  const hasCapacity = resolved.rpsPerReplica > 0;

  if (hasCapacity && replicas <= 0) return "down";
  if (offeredRps <= 0) return "idle";
  if (!hasCapacity) return "healthy";
  if (utilisation >= 1) return "saturated";
  if (utilisation >= resolved.shedAbove) return "shedding";
  // Little's Law: a node whose in-flight work exceeds its concurrency is
  // queueing even with throughput headroom — which is how a healthy-looking
  // service ends up stuck behind a saturated database it calls synchronously.
  if (utilisation >= QUEUEING_UTILISATION || inFlightRatio >= 1) return "queueing";

  return "healthy";
};

/**
 * Which edges fed a node its load, largest first — the working behind
 * `Derivation.contributors`. Goes through `edgeContribution` for the same
 * reason `advanceRound` and `edgeStates` do: before that extraction this omitted
 * the forwarded fraction, so an edge leaving a cache reported ten times the
 * load that actually arrived.
 */
export const contributorsTo = (
  nodeId: string,
  design: Design,
  designIndex: DesignIndex,
  flow: Flow,
): NonNullable<Derivation["contributors"]> => {
  const contributions = design.edges
    .filter((edge) => edge.to.node === nodeId)
    .flatMap((edge) => {
      const sourceEntry = designIndex.nodes.get(edge.from.node);

      return [...ratesAt(flow.served, edge.from.node)]
        .filter(([segmentId]) => !edge.carries || edge.carries.includes(segmentId))
        .map(([segmentId, rate]) => ({
          edgeId: edge.id,
          segmentId,
          rps: edgeContribution(
            edge,
            segmentId,
            rate,
            sourceEntry?.component,
            sourceEntry?.resolved,
            designIndex.writeSegmentIds.has(segmentId),
          ),
        }));
    })
    .sort((left, right) => right.rps - left.rps);

  const total = contributions.reduce((sum, each) => sum + each.rps, 0);
  return contributions.map((contribution) => ({
    ...contribution,
    sharePct: total > 0 ? (contribution.rps / total) * 100 : 0,
  }));
};

/**
 * What this store's utilisation would be if the key were distributed evenly —
 * offered against the EVEN-KEY capacity, before the skew penalty.
 *
 * `utilisation` divides by `effectiveRps`, which already has the penalty folded
 * in. The distance between the two is the penalty, and that distance is the
 * only thing about a hot partition that a rule can match on without also
 * matching every store that is merely busy.
 *
 * `nominalRps` is the counterfactual, and it used to be a separate
 * `evenKeyRps` that sat below it once replicas passed the shard count. That
 * field is gone: the leader bound applied to READS was what pushed it down, and
 * a partition is readable from every machine holding a copy of it, so an even
 * key reaches the fleet's own total and the two numbers were always going to
 * converge on one.
 */
const toEvenlyDistributedUtilisation = (capacity: Capacity, offeredRps: number): number =>
  capacity.nominalRps > 0 ? offeredRps / capacity.nominalRps : 0;

/**
 * One failure rate for a node that has one per segment, weighted by how much
 * load each segment carries.
 *
 * `NodeState.errorRate` has no segment dimension to key off, so a segment
 * carrying most of the traffic should dominate it — the same weighting
 * `edgeStates` uses for `EdgeState.timeoutRate`, for the same reason. An
 * unweighted mean would let a trickle of failing batch traffic read as though
 * the whole node were failing.
 */
const offeredWeightedFailure = (settled: SettledNode, failureBySegment: SegmentRates): number => {
  if (settled.offeredRps <= 0) return 0;

  const weighted = [...settled.offeredBySegment].reduce(
    (sum, [segmentId, rate]) => sum + (failureBySegment.get(segmentId) ?? 0) * rate,
    0,
  );

  return weighted / settled.offeredRps;
};

/**
 * `offeredWeightedFailure`, on both halves of `ErrorBreakdown` at once.
 *
 * Weighting `nodeRate` and `inheritedRate` separately and combining the two
 * results afterward is not the same number `combineFailures` on each
 * segment's total would give — that product does not distribute over an
 * average — so `errorBreakdown` on the card is an approximation of
 * `errorRate`'s own segment mix, not a reconstruction of it. Each half is
 * still an honest offered-weighted reading of what it names.
 */
const offeredWeightedBreakdown = (
  settled: SettledNode,
  breakdownBySegment: ReadonlyMap<string, ErrorBreakdown>,
): ErrorBreakdown => {
  if (settled.offeredRps <= 0) return { nodeRate: 0, inheritedRate: 0, breakerRejectedRate: 0 };

  const weighted = [...settled.offeredBySegment].reduce(
    (sum, [segmentId, rate]) => {
      const breakdown = breakdownBySegment.get(segmentId);
      return breakdown
        ? {
            nodeRate: sum.nodeRate + breakdown.nodeRate * rate,
            inheritedRate: sum.inheritedRate + breakdown.inheritedRate * rate,
            breakerRejectedRate: sum.breakerRejectedRate + breakdown.breakerRejectedRate * rate,
          }
        : sum;
    },
    { nodeRate: 0, inheritedRate: 0, breakerRejectedRate: 0 },
  );

  return {
    nodeRate: weighted.nodeRate / settled.offeredRps,
    inheritedRate: weighted.inheritedRate / settled.offeredRps,
    breakerRejectedRate: weighted.breakerRejectedRate / settled.offeredRps,
  };
};

const bySegmentStates = (
  settled: SettledNode,
  failureBySegment: SegmentRates,
): NonNullable<NodeState["bySegment"]> =>
  Object.fromEntries(
    [...settled.offeredBySegment].map(([segmentId, offeredRps]) => [
      segmentId,
      {
        offeredRps,
        servedRps: settled.servedBySegment.get(segmentId) ?? 0,
        errorRate: failureBySegment.get(segmentId) ?? 0,
      },
    ]),
  );

/**
 * Work waiting rather than being done — in-flight beyond what the node can hold
 * concurrently, capped by the queue the component declares.
 *
 * `DeclaredCapacity.queueDepth` says "Bounded queue in front of the component.
 * Overflow → rejection, not infinite wait", and until now nothing read it: the
 * solver reported 57,344 waiting on a store declaring a 1,024-deep queue. A
 * bound nothing enforces is a bound that reads as a promise.
 *
 * **Overflow already rejects, and this comment used to say otherwise.** It
 * deferred rejection to "a second admission-control stage feeding back into
 * `served`", which read as a gap in the model and was not one: `servedFraction`
 * caps served at `effectiveRps × shedAbove`, and `shedAbove` defaults to 1, so
 * every node with a ceiling already refuses what it cannot serve — queue or no
 * queue. That stage would be a no-op, and `tests/solve.test.ts` pins it: a
 * 100,000-deep queue in front of a 1,000-rps service offered 8,000 serves
 * exactly 1,000.
 *
 * So the division of labour is complete rather than half-built. `shedAbove`
 * bounds the SERVED RATE; `queueDepth` bounds the WAIT, via the drain-time
 * plateau. What a bounded queue would add beyond that is absorbing a burst,
 * and a closed-form steady-state model has no bursts to absorb — against a
 * persistent excess a finite buffer fills and the reject rate settles at
 * λ − μ, which is the number above.
 */
const toQueueDepth = (inFlight: number, settled: SettledNode): number => {
  const waiting = Math.max(0, inFlight - settled.concurrencyLimit);
  // An undeclared queue resolves to `Infinity`, so `min(waiting, …)` needs no
  // branch — see `ResolvedCapacity`.
  const bound = settled.resolved.queueDepth * settled.node.replicas;

  return Math.min(waiting, bound);
};

/** What the walk found for this node, which the fixed point alone cannot say. */
interface WalkedFacts {
  /** The worst segment's tail — the one number a node face has room for. */
  latencyMs: number;
  /** That same segment's attribution, so the parts sum to the whole. */
  latencySplit: LatencySplit | undefined;
  /**
   * Per segment, the chance a request through this node ultimately fails —
   * the node's own base-error-and-shed term combined with what every
   * synchronous downstream call still fails after its retries are spent. Real
   * whether or not any edge declares a retry: at `attempts: 1` the load
   * multiplier is exactly 1, but the residual still equals the failure rate
   * and still flows upward. That is the line that makes cascading failure
   * emergent.
   */
  failureBySegment: SegmentRates;
  /** Per segment, `failureBySegment` split into own and inherited — see `ErrorBreakdown`. */
  failureBreakdownBySegment: ReadonlyMap<string, ErrorBreakdown>;
  /**
   * Both tracks per segment, uncollapsed. Occupancy sums over segments and
   * needs each one's own pair; collapsing to the worst first is what made a
   * slow minority segment charge its wait to all the traffic.
   */
  latencyBySegment: SegmentRates;
  latencyP50BySegment: SegmentRates;
  contributors: NonNullable<Derivation["contributors"]>;
}

/**
 * Little's Law summed over segments: `L = Σ λ_c W_c`, not `(Σ λ_c) × max_c W_c`.
 *
 * The scalar form paired the TOTAL served rate with the WORST segment's wait,
 * so a slow segment carrying a tenth of the traffic charged its wait to all
 * of it. Identical while one segment exists — a one-term sum is the product —
 * and off by the ratio between the segments the moment a second one is
 * declared, on the same field the audit just finished correcting for the
 * tail's width.
 */
const inFlightAcrossSegments = (
  servedBySegment: SegmentRates,
  latencyP50BySegment: SegmentRates,
  latencyBySegment: SegmentRates,
): number =>
  [...servedBySegment].reduce(
    (sum, [segmentId, servedRps]) =>
      sum +
      (servedRps *
        toMean(latencyP50BySegment.get(segmentId) ?? 0, latencyBySegment.get(segmentId) ?? 0)) /
        1000,
    0,
  );

export const toNodeState = (
  settled: SettledNode,
  {
    latencyMs,
    latencySplit,
    failureBySegment,
    failureBreakdownBySegment,
    latencyBySegment,
    latencyP50BySegment,
    contributors,
  }: WalkedFacts,
): NodeState => {
  // Little's Law, L = λW, on the SERVED rate and the MEAN wait.
  //
  // Offered was wrong: a request shed at admission is refused, not held, so it
  // never occupies a worker for the downstream service's full wait. Counting it did — at 8×
  // on the milestone chain the store was offered 48,000 and served 12,000, so
  // occupancy read four times what the node was actually holding, and the
  // concurrency ratio that drives `queueing` inherited the same factor.
  //
  // And the p99 was wrong: L = λW is a statement about the mean, and feeding
  // it the walked p99 overstated occupancy by the width of the tail — ~4.6×
  // under the model's own assumptions — so `queueing` fired while most
  // workers were demonstrably idle. The mean comes from the same fit
  // everything else uses: the two walked tracks through `toMean`.
  //
  // The wait is the TOTAL one, not the node's own service time, because a
  // worker blocked on a synchronous call downstream is just as unavailable as
  // one doing work.
  const inFlight = inFlightAcrossSegments(
    settled.servedBySegment,
    latencyP50BySegment,
    latencyBySegment,
  );
  const inFlightRatio = settled.concurrencyLimit > 0 ? inFlight / settled.concurrencyLimit : 0;

  return {
    offeredRps: settled.offeredRps,
    servedRps: settled.servedRps,
    bySegment: bySegmentStates(settled, failureBySegment),
    utilisation: settled.utilisation,
    queueDepth: toQueueDepth(inFlight, settled),
    // On the resolved ceiling rather than on the archetype, unlike `hitRate`
    // below: `service` covers both an app server and a socket server, and only
    // one of them measures its capacity in slots.
    ...(settled.resolved.ceilingFromConcurrency && settled.concurrencyLimit > 0
      ? { occupancy: { inFlight, limit: settled.concurrencyLimit } }
      : {}),
    // The SERVED population's wait. A request shed at the door fails fast and
    // is not in this number, which is the right reading rather than a gap: the
    // alternative is an average over two populations, one of which waited
    // essentially nothing, and that describes neither.
    //
    // This once said the split "needs a second latency field, and nothing reads
    // one yet". It does not. The shed population is already published, and by
    // the field that means it — `shedRate` combines into `nodeFailureRate`, so
    // `errorBreakdown.nodeRate` IS the share refused here, separated from what
    // this node inherited. A store at 4x reports 55% and `nodeRate` carries all
    // of it. A second latency field would report roughly zero for requests that
    // never entered, which is a number with nothing in it.
    latencyMs,
    ...(latencySplit ? { latencyBreakdownMs: latencySplit } : {}),
    errorRate: offeredWeightedFailure(settled, failureBySegment),
    errorBreakdown: offeredWeightedBreakdown(settled, failureBreakdownBySegment),
    status: toStatus(settled, inFlightRatio),
    // On the archetype, not on the number being non-zero: a cache configured to miss
    // everything still HAS a hit rate, and `hitRate: 0` is the most interesting
    // reading it can produce.
    ...(settled.archetype === "cache" ? { hitRate: settled.resolved.hitRate } : {}),
    costUnits: settled.capacity.costUnits,
    ...(settled.capacity.shardCount > 1
      ? {
          evenlyDistributedUtilisation: toEvenlyDistributedUtilisation(
            settled.capacity,
            settled.offeredRps,
          ),
          // `nominalRps / effectiveRps` — algebraically the ratio of the two
          // utilisations, computed from capacities so it stays meaningful at
          // zero load, where a rule still wants "this key is skewed" to be
          // false only because nothing is being asked, not NaN.
          skewPenalty:
            settled.capacity.effectiveRps > 0
              ? settled.capacity.nominalRps / settled.capacity.effectiveRps
              : 1,
        }
      : {}),
    trace: utilisationDerivation(settled, contributors),
  };
};
