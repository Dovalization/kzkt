import { SOLVER_FIELD_DOMAIN } from "kzkt/registry/component";

import { exp, pow } from "./correctly-rounded";
import { computeShallowBuffer, computeShallowBufferWaitRatio } from "./finite-queue";
import { toMean, toSigma } from "./lognormal";

import type { NodeInstance } from "kzkt/design/design";
import type {
  Archetype,
  ComponentDefinition,
  DeclaredCapacity,
  SolverField,
} from "kzkt/registry/component";

/**
 * What one node can absorb: the registry's declared numbers, resolved against
 * this node's own sparse `params` (`resolveCapacity`), then multiplied out
 * across a fleet into what it can actually reach (`toCapacity`), shard skew
 * included.
 *
 * **Nothing here knows what load arrived.** That is what `scaledReplicas` is
 * the exception to and the reason it is the last thing in the file: a fleet
 * with an autoscaling policy is sized by the traffic, so it is the one quantity
 * on this side of the seam that a caller has to hand a rate to. Everything else
 * is a function of the design and the registry alone.
 *
 * The settled answer moved to `node-state.ts` when this file crossed its line
 * budget — what happened at a node is a question about the flow, and the two
 * halves never needed each other's internals.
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
  /**
   * `0` contributes nothing to a latency budget, which is what a client does.
   *
   * The node's DEFAULT, and the read figure — everything that sizes the node
   * rather than one request reads this one: `parallelServers`, the congestion
   * width, `Cs²`, the rate derived from concurrency. Those are properties of a
   * fleet and a fleet has one of each, whatever mix it is serving.
   */
  serviceTimeMs: { p50: number; p99: number };
  /**
   * What a write costs instead, when the component says so. `undefined` is
   * every component that has not, and means a write costs a read.
   */
  writeServiceTimeMs: { p50: number; p99: number } | undefined;
  /** `0` means unbounded — the in-flight ratio is only computed above zero. */
  concurrency: number;
  /** `Infinity` means an unbounded queue, so `min(waiting, …)` needs no branch. */
  queueDepth: number;
  /**
   * How many requests are served at once by the resource that queues.
   *
   * Resolved rather than defaulted: absent, it is `rpsPerReplica ×` the mean
   * service time, the count a replica needs to serve its rate — so the
   * contended share is 1 and the whole service time queues, which is what every
   * component but the two single-threaded ones does. `0` means no throughput
   * ceiling at all, and is a client.
   */
  parallelServers: number;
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
 * The servers that a replica needs to serve its rate: `rate × mean service time`. A rate that
 * comes from the threads keeps the threads as its count.
 */
const serversAtRate = (capacity: DeclaredCapacity, derivedRate: number | undefined): number => {
  const { p50 = 0, p99 = 0 } = capacity.serviceTimeMs ?? {};
  if (capacity.rpsPerReplica === undefined) return ((derivedRate ?? 0) * p50) / 1000;

  return (capacity.rpsPerReplica * toMean(p50, p99)) / 1000;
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
    writeServiceTimeMs: capacity.writeServiceTimeMs && {
      p50: clampToSolverFieldDomain("serviceTimeP50Ms", capacity.writeServiceTimeMs.p50),
      p99: clampToSolverFieldDomain("serviceTimeP99Ms", capacity.writeServiceTimeMs.p99),
    },
    concurrency: clampToSolverFieldDomain("concurrency", capacity.concurrency ?? 0),
    parallelServers: capacity.parallelServers ?? serversAtRate(capacity, derivedRate),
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

/**
 * What an autoscaling fleet holds when the design states no target of its own.
 *
 * It was `QUEUEING_UTILISATION` and it had two jobs: this one, and the
 * threshold at which `toStatus` called a node `queueing`. The second is gone —
 * see `toStatus` — and a constant named for the job it no longer does is worse
 * than one named for the job it has. The VALUE is unchanged and was never
 * really about queueing anyway: 70% is where a scaler is conventionally held,
 * with room for a spike above it.
 */
export const DEFAULT_AUTOSCALE_TARGET = 0.7;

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
 * everywhere would be a no-op. scope-sharding §3.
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
 * scope-sharding §8.
 */
export function toCapacity(replicas: number, resolved: ResolvedCapacity): Capacity {
  const nominalRps = resolved.rpsPerReplica * replicas;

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
  const copiesPerShard = Math.max(1, replicas / shardCount);

  // The hot partition can use every machine that holds a copy of it, and
  // `nominalRps` is the other bound — a store cannot beat its own fleet.
  const oneShardCeiling = copiesPerShard * resolved.rpsPerReplica;

  return {
    nominalRps,
    shardCount,
    hottestShardShare,
    effectiveRps: Math.min(nominalRps, oneShardCeiling / hottestShardShare),
    costUnits: resolved.costUnits * replicas,
  };
}

/**
 * How many machines this node is running at the load it is being offered.
 *
 * `replicas` when the design declares no policy, which is what keeps every
 * design written before autoscaling identical to the digit.
 *
 * **Sized for the load, not chased against the utilisation the solver
 * computes**, and the difference is the whole honesty of this function. A
 * planner asks "how many machines does this much traffic need" and gets
 * `offered / (perReplica × target)`. It does NOT get to see that one partition
 * is taking most of the traffic, or that a single writer serialises the writes
 * — so a hot-partition store under this policy scales to a sensible count and
 * still saturates, and a scaled fleet that cannot help is a bill rather than a
 * fix. Feeding the shard-penalised `effectiveRps` back in instead would scale
 * to the ceiling forever, which is neither what an autoscaler does nor
 * something anyone would recognise.
 *
 * That is what makes autoscaling REVEAL rather than hide: the tiers that can
 * grow stop being red, and the one that cannot is the only thing left.
 *
 * **Offered, not served.** A shedding fleet serves less than it is asked for,
 * so scaling on served would hold the shedding steady — capacity would never
 * rise, because the thing that would justify raising it is exactly what the
 * shedding suppresses. Offered is also what an operator sees on the graph that
 * makes them add machines.
 */
export function scaledReplicas(
  node: NodeInstance,
  resolved: ResolvedCapacity,
  offeredRps: number,
): number {
  const policy = node.autoscale;
  if (!policy) return node.replicas;

  const target = policy.targetUtilisation ?? DEFAULT_AUTOSCALE_TARGET;
  const perReplica = resolved.rpsPerReplica * target;
  const needed = perReplica > 0 ? Math.ceil(offeredRps / perReplica) : node.replicas;

  // The floor is the design's own `replicas`, so a policy can only ever add
  // machines to what was declared — `maxReplicas` below a floor is a design
  // somebody should fix, not a fleet that shrinks below what it says it has.
  return Math.min(Math.max(needed, node.replicas), Math.max(policy.maxReplicas, node.replicas));
}

/** The offered rate above which an autoscaled fleet adds its next replica: never, at its maximum. */
export function nextScaleAt(
  node: NodeInstance,
  resolved: ResolvedCapacity,
  offeredRps: number,
): number {
  const policy = node.autoscale;
  if (!policy) return Infinity;
  const replicas = scaledReplicas(node, resolved, offeredRps);
  if (replicas >= Math.max(policy.maxReplicas, node.replicas)) return Infinity;

  return replicas * resolved.rpsPerReplica * (policy.targetUtilisation ?? DEFAULT_AUTOSCALE_TARGET);
}

/**
 * What one write costs, measured in reads, once replication is counted.
 *
 * A read is served by one replica. A write is applied by every copy of the
 * partition it lands on, so it costs `copiesPerShard` reads — `replicas /
 * shardCount`, floored at one. Unsharded that is the whole fleet however large
 * it is, which is exactly what `storage.sql` says about itself ("a
 * single-writer relational store") while the arithmetic here scaled its writes
 * with `replicas` anyway. Both halves of that contradiction shipped in one
 * sentence of its own summary.
 *
 * Datastores only. Stateless replicas have nothing to replicate, and a cache
 * already spends `kind` on which reads it can absorb rather than on where a
 * write lands.
 *
 * Sharded stores are charged too, and this docstring used to say the opposite.
 * The reasoning was that the leader bound in `toCapacity` already paid for
 * replication past one machine per shard, so charging writes on top would
 * double-count; `toCapacity` then stopped bounding reads by the leader (a
 * partition is readable from every copy — scope-sharding §8)
 * and the write charge became the ONLY place replication costs anything, for
 * sharded and unsharded alike. A four-shard store measures 1 at four
 * replicas, 1.5 at six and 2 at eight, which is one copy, one and a half, and
 * two.
 *
 * Returns 1 for every single-replica node and every design with no write
 * segment, which together are why this moved nothing in the parity corpus.
 *
 * **It reaches `utilisation` and `status` and nothing else.** `servedFraction`
 * and the walk divide uncharged rates by capacity, so a primary the face
 * reports at 300% sheds nothing and queues nothing —
 * scope-simulation-audit N1, waiting on sign-off.
 */
export const writeCostMultiplier = (
  archetype: Archetype | undefined,
  replicas: number,
  capacity: Capacity,
): number => (archetype === "datastore" ? Math.max(1, replicas / capacity.shardCount) : 1);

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
/**
 * What a write costs in read-equivalents because it takes LONGER, as distinct
 * from what it costs because it lands on every replica.
 *
 * Two independent axes, and both are real. `writeCostMultiplier` above is about
 * replication — a write is applied N times — and this one is about work: a
 * relational write commits and fsyncs where a read does not. A store that
 * replicates AND writes slowly pays both, which is why they multiply at the
 * call site rather than one of them absorbing the other.
 *
 * The p50 rather than the p99, because capacity is a mean-service-time
 * question: what fills a fleet is the average work per request, and a tail is
 * about one request's luck.
 *
 * **1 for every component that declares no write time**, which is what makes
 * this additive — no figure in the corpus moves until a component opts in.
 */
export const writeServiceRatio = (capacity: ResolvedCapacity): number => {
  const write = capacity.writeServiceTimeMs?.p50;
  const read = capacity.serviceTimeMs.p50;
  if (write === undefined || read <= 0) return 1;

  return write / read;
};

/**
 * What a write costs in read-equivalents, all in: replication AND duration.
 *
 * **One function because there were three call sites and now they agree.**
 * `chargedLoad`'s own docstring already said three readers needed this number
 * and had once had three answers — and adding the duration axis found that two
 * of the three still reached past it to `writeCostMultiplier` directly, so the
 * shed rate moved and the utilisation the face reports did not. A node can be
 * refusing a third of its traffic while its own derivation says it is at 20%,
 * which is the failure `scope-simulation-audit.md` N1 describes from the other
 * direction.
 */
export const writeChargeMultiplier = (
  archetype: Archetype | undefined,
  replicas: number,
  capacity: Capacity,
  resolved: ResolvedCapacity,
): number => writeCostMultiplier(archetype, replicas, capacity) * writeServiceRatio(resolved);

export const chargedForUtilisation = (
  offeredRps: number,
  writeRps: number,
  multiplier: number,
): number => offeredRps + writeRps * (multiplier - 1);

/**
 * How much longer than a read the average request in ONE machine's queue
 * takes, which is what stretches a bounded queue's drain.
 *
 * The duration axis of the write charge and deliberately not the replication
 * axis. `chargedForUtilisation` counts a write once per copy because a fleet's
 * capacity is the sum of its machines and every copy does the work — a
 * statement about how full the fleet is. A drain is a wall clock on one
 * machine: its queue holds `queueDepth` requests whatever the fleet's size,
 * and replication changes WHICH requests are in it — every write, and this
 * machine's share of the reads — not how long each one takes. So the mix is
 * weighted by copies and the service by the ratio, and with no write time
 * declared this is exactly 1 at any replica count, which is what "the queue is
 * per replica" requires. Charging the copies here as well doubled
 * `checkout.fan-out`'s plateau on a two-replica store that declared no write
 * time at all. MODEL §2.4.
 */
export const queuedServiceRatio = ({
  offeredRps,
  writeRps,
  copiesPerShard,
  writeServiceRatio,
}: {
  offeredRps: number;
  writeRps: number;
  copiesPerShard: number;
  writeServiceRatio: number;
}): number => {
  const machineLoad = chargedForUtilisation(offeredRps, writeRps, copiesPerShard);
  if (machineLoad <= 0) return 1;

  return (
    chargedForUtilisation(offeredRps, writeRps, copiesPerShard * writeServiceRatio) / machineLoad
  );
};

/**
 * Where the congestion curve is cut off.
 *
 * At exactly ρ = 1 the real answer is infinity and a chart cannot draw that.
 * It is a rendering bound rather than a claim: past full, a bounded queue's
 * drain time takes over in `walkNode` and is the number a user should be
 * looking at.
 */
const MAX_UTILISATION_FOR_LATENCY = 0.985;

/**
 * Erlang-B, by the recursion rather than the definition.
 *
 * The textbook form divides `a^n / n!` by a sum of the same, and 200! is not a
 * double — `cache.cdn` implies 200 parallel servers, so the naive form returns
 * `NaN` for a component the registry already has. This recursion is
 * algebraically identical, uses no factorial, and is stable for any `servers`
 * a machine could plausibly hold.
 */
const erlangBlockingProbability = (servers: number, offeredLoad: number): number => {
  // A loop over one object, not a reduce over an array of `servers` entries: the array was most of
  // the cost of this function, and each walk calls it for each node.
  const recursion = { occupied: 0, blocking: 1 };
  while (recursion.occupied < servers) {
    recursion.occupied += 1;
    recursion.blocking =
      (offeredLoad * recursion.blocking) / (recursion.occupied + offeredLoad * recursion.blocking);
  }
  return recursion.blocking;
};

/**
 * A node's own latency at one quantile: its service time, plus whatever its
 * queue adds.
 *
 * **One expression, because two copies of it have already disagreed.** The
 * walk computes this per node and `design/fix.ts` replays it for a candidate
 * replica count — and a resolver that disagrees with the solver searches for a
 * number that does not clear the finding it was asked to clear.
 * scope-sharding §8 found exactly that between two copies of
 * the capacity formula, where every fixture happened to sit where the two
 * agreed. This one was caught by a fixture that did not: the breaker's fix
 * proposed one replica for a design that fires AT one replica.
 *
 * `isFull` has to be passed rather than inferred, because congestion
 * cannot say it. Congestion runs on the SERVED rate, which `shedAbove` holds
 * below one by construction, so a node at any overload reports the utilisation
 * of the traffic it admitted. Shedding is the observable that means the queue
 * is full: a request is only refused because there is no room for it.
 *
 * Past that point every admitted request waits the whole queue, which is why
 * the p50 and the p99 land together there — they used to straddle, one taking
 * the congestion branch and the other the drain branch, which was two models
 * in one expression.
 *
 * A full thread pool is the same state reached by the other limit, so it takes
 * the same branch, and `poolWait` is the rest of the time a thread is held.
 */
export const nodeLatencyMs = (
  serviceMs: number,
  congestion: number,
  drainMs: number,
  isFull: boolean,
  poolWait = 0,
): number =>
  isFull && Number.isFinite(drainMs)
    ? serviceMs + drainMs + poolWait
    : Math.min(serviceMs * congestion, serviceMs + drainMs);

/**
 * How much of a component's service time is spent on the resource that queues.
 *
 * Absent a declaration, the servers are the count that the rate needs, which
 * is at least `rpsPerReplica × p50`. The whole of `serviceTimeMs` is then
 * contended — the share is 1, which is what every component but two returns.
 *
 * A component that declares FEWER servers than it holds in flight is saying
 * the rest of its latency happens somewhere uncontended. Redis holds 50
 * requests and serves them on one thread, so a fiftieth of its millisecond
 * queues and the other 980µs is a network round trip.
 *
 * Clamped to 1 rather than trusted, because the schema check that keeps this
 * below 1 lives on the registry and a node's params can move `rpsPerReplica`
 * and `serviceTimeMs` afterwards.
 */
const contendedShare = (capacity: ResolvedCapacity): number => {
  const inFlightAtCapacity = (capacity.rpsPerReplica * capacity.serviceTimeMs.p50) / 1000;
  if (inFlightAtCapacity <= 0) return 1;

  return Math.min(1, capacity.parallelServers / inFlightAtCapacity);
};

/**
 * The share of the mean service time that a request spends on a server, where `contendedShare`
 * takes the share of the median. At this share the servers of a replica serve `rpsPerReplica`.
 */
export const computeContendedShareOfMean = (capacity: ResolvedCapacity): number => {
  const { p50, p99 } = capacity.serviceTimeMs;
  const inFlightAtCapacity = (capacity.rpsPerReplica * toMean(p50, p99)) / 1000;
  if (inFlightAtCapacity <= 0) return 1;

  return Math.min(1, capacity.parallelServers / inFlightAtCapacity);
};

/**
 * What a node's own service time is multiplied by, once its queue is filling.
 *
 * The one function the walk should call, and the composition of the three
 * things measured separately: how wide the queue is, how variable the service
 * is, and how much of the latency is on the queue at all.
 *
 *     congestion = 1 + contendedShare × (parallelQueueingFactor(…) − 1)
 *
 * The damping is what makes the Redis case expressible, and it is exact rather
 * than a fudge: congestion inflates the contended part and leaves the rest
 * alone, so a component whose latency is 2% queue and 98% network gets 2% of
 * the inflation. Both readings without it are wrong in opposite directions —
 * treating the whole millisecond as single-server overstates Redis tenfold,
 * treating it as 50-way parallel says it never queues.
 *
 * Absent `parallelServers` the share is 1 and this reduces to
 * `parallelQueueingFactor` alone, which at one server is `1 / (1 − ρ)`. So the
 * chain from here back to the model this replaces is three reductions, each
 * pinned by a test.
 */
export const nodeCongestion = (
  capacity: ResolvedCapacity,
  utilisation: number,
  isMeasured: boolean,
): number => {
  const variability = serviceTimeVariability(capacity.serviceTimeMs, isMeasured);
  const shallowBuffer = computeShallowBuffer(capacity);
  const inflation = shallowBuffer
    ? 1 +
      computeShallowBufferWaitRatio(shallowBuffer, utilisation) *
        ((POISSON_ARRIVAL_VARIABILITY + variability) / 2)
    : parallelQueueingFactor(capacity.parallelServers, utilisation, variability);

  return 1 + contendedShare(capacity) * (inflation - 1);
};

/**
 * `nodeCongestion`, worked out once for each utilisation a solve asks about.
 *
 * One solve asks for a node's congestion in each walk and in each trial of a
 * ceiling search, and the Erlang recursion behind it runs once for each server.
 * A node past its rate asks at the same clamped utilisation each time, and a
 * node under a ceiling serves the same rate in each trial. `known` is that
 * node's answers, kept by the index of one solve.
 */
export const knownCongestion = (
  known: Map<number, number>,
  capacity: ResolvedCapacity,
  utilisation: number,
  isMeasured: boolean,
): number => {
  const loaded = Math.min(Math.max(utilisation, 0), MAX_UTILISATION_FOR_LATENCY);
  const cached = known.get(loaded);
  if (cached !== undefined) return cached;

  const congestion = nodeCongestion(capacity, loaded, isMeasured);
  known.set(loaded, congestion);
  return congestion;
};

/** `Cs² = 1`: what a queueing formula assumes when nobody has measured. */
const EXPONENTIAL_VARIABILITY = 1;

/**
 * How variable a component's own service time is, as the squared coefficient
 * of variation — the `Cs²` a queueing formula wants.
 *
 * Derived rather than declared, from the pair the registry already states.
 * Reading it as log-normal is the same shape `solver/walk.ts` already fits a
 * latency distribution to, so this adds no assumption the model was not
 * already making: `p99 / p50 = exp(Z99 σ)` inverts to σ — which is `toSigma`,
 * the one spelling of that z-score — and `Cs² = e^{σ²} − 1`.
 *
 * **Below exponential only on a measured tail, and that gate is the point.**
 * `hasMeasuredServiceTime` above answers the question; this takes the answer.
 * `Cs² = 1` is exponential and sits at `p99 / p50 ≈ 6.93`; every ratio in the
 * registry is tighter than that, so taking each at face value would make the
 * variability term optimistic on all thirteen components at once. It would do
 * that on numbers that are `rule_of_thumb` and `estimate` — not one
 * `serviceTimeMs` in the corpus is `benchmarked` — and a guessed tail is the
 * last thing that should buy a model more headroom.
 *
 * So a tail that has not been measured is floored at exponential, which is
 * what a queueing formula assumes when it is not told. A MEASURED tail is
 * taken as it comes, in both directions, and the pessimistic direction is
 * never gated: a fat tail raises `Cs²` above 1 and makes the answer worse
 * whatever its tier, because a model may always be told it is in more trouble
 * than it thought.
 *
 * This is CLAUDE.md's sizing claim as arithmetic — on registry defaults it
 * reasons, and measured figures make it size. An OpenTelemetry import already
 * observes a real p50 and p99 per service
 * (`design/otel-import/timing.ts`), which is exactly the input that earns the
 * term.
 */
/**
 * Whether this node's service-time pair was measured, rather than assumed.
 *
 * Two ways to be, and the first is the one that matters. A node carries
 * `provenance` per param, and an OpenTelemetry import writes
 * `{ source: "measured" }` on both halves of the pair it observed
 * (`design/otel-import/import-traces.ts`) — so a design built from a real
 * export says so, per node, without anybody tagging anything by hand. The
 * second is a component whose registry figure is `benchmarked`, which nothing
 * in the corpus is today.
 *
 * **Both halves or neither.** A measured median under an assumed tail gives a
 * ratio that is half real, and the ratio is the entire input here — that
 * combination is exactly what the importer's `TAIL_SAMPLE_FLOOR` produces when
 * an export has too few spans to place a p99, so it is the ordinary case
 * rather than a hypothetical.
 */
export const hasMeasuredServiceTime = (
  node: Pick<NodeInstance, "provenance">,
  component: ComponentDefinition | undefined,
): boolean => {
  if (component?.capacity?.confidence?.serviceTimeMs?.tier === "benchmarked") return true;

  const paramKeyAffecting = (field: SolverField): string | undefined =>
    component?.params?.find((param) => param.affects?.includes(field))?.key;
  const isMeasured = (key: string | undefined): boolean =>
    key !== undefined && node.provenance?.[key]?.source === "measured";

  return (
    isMeasured(paramKeyAffecting("serviceTimeP50Ms")) &&
    isMeasured(paramKeyAffecting("serviceTimeP99Ms"))
  );
};

export const serviceTimeVariability = (
  serviceTimeMs: { p50: number; p99: number },
  isMeasured: boolean,
): number => {
  // `p99 === p50` is not bad data — it is a service that always takes the same
  // time, which is M/D/c and the case with the LEAST variability. It falls out
  // of the algebra as `Cs² = 0`, so only genuinely incoherent pairs are
  // refused here.
  if (serviceTimeMs.p50 <= 0 || serviceTimeMs.p99 < serviceTimeMs.p50) {
    return EXPONENTIAL_VARIABILITY;
  }
  const declared = exp(pow(toSigma(serviceTimeMs.p50, serviceTimeMs.p99), 2)) - 1;

  return isMeasured ? declared : Math.max(declared, EXPONENTIAL_VARIABILITY);
};

/**
 * Latency inflation as a queue fills, for a server that serves
 * `parallelServers` requests at once and whose own service time varies.
 *
 * Kingman in the Allen–Cunneen form: the exact multi-server wait, scaled by
 * how variable arrivals and service are.
 *
 *     inflation = 1 + waitRatio(servers, ρ) × (Ca² + Cs²) / 2
 *
 * Three models fall out of one, which is what earns it over plain Erlang-C.
 * At `Ca² = Cs² = 1` the variability term is 1 and this IS Erlang-C; at one
 * server it is `1 / (1 − ρ)`, the model this replaced; at
 * `Cs² = 0` it is M/D/1. Exact for M/M/1, M/D/1, M/G/1 and M/M/c, approximate
 * only for the general multi-server case.
 *
 * **It is the variability term that matters most, and in the direction that
 * matters most.** Measured against a simulated queue, Erlang-C alone is 84%
 * high on a deterministic single server and 56% LOW on a heavy-tailed one —
 * and understating congestion is the direction this project does not accept.
 * With the term, both land within about one percent.
 *
 * `Ca²` is fixed at 1 rather than taken as an argument, and that is a real
 * assumption rather than a placeholder: nothing in the schema can say how
 * bursty a node's arrivals are, so a parameter for it would be a knob no
 * caller could turn. Poisson is also the mild case — measured burstiness moved
 * p99 by 7% at the parallelism these components have, which is why this is a
 * defensible default rather than a hidden one.
 * The evidence is in the scope-queueing-discipline note.
 *
 * Clamped at the same ceiling and for the same reason: at ρ = 1 the real
 * answer is infinity and a chart cannot draw that.
 */
const POISSON_ARRIVAL_VARIABILITY = 1;

// The Erlang recursion takes one step per server, so an unbounded count hangs the solve. Past
// this count the factor at MAX_UTILISATION_FOR_LATENCY is within 0.06% of 1, and the cap can only
// overstate the wait.
const MAX_QUEUEING_SERVERS = 10_000;

export const parallelQueueingFactor = (
  parallelServers: number,
  utilisation: number,
  serviceVariability: number,
): number => {
  const loaded = Math.min(Math.max(utilisation, 0), MAX_UTILISATION_FOR_LATENCY);
  const servers = Math.min(Math.max(1, Math.round(parallelServers)), MAX_QUEUEING_SERVERS);
  const blocking = erlangBlockingProbability(servers, servers * loaded);
  const waitProbability = blocking / (1 - loaded * (1 - blocking));
  const waitRatio = waitProbability / (servers * (1 - loaded));

  return 1 + waitRatio * ((POISSON_ARRIVAL_VARIABILITY + serviceVariability) / 2);
};
