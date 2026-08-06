import type { ResolvedCapacity } from "./resolve-capacity";
import type { NodeInstance } from "@/design/design";
import type { Derivation } from "@/simulation/output";

/**
 * What a node can absorb, and how a shard skew eats into it.
 *
 * Kept apart from the flow so the arithmetic is readable on its own — this is
 * the file someone opens to argue with the model, and it should be arguable.
 */

/** Above this a node is visibly working rather than coasting. */
export const QUEUEING_UTILISATION = 0.7;

export interface Capacity {
  /** Requests per second the node can serve, after any shard penalty. */
  effectiveRps: number;
  /** The whole fleet's throughput: every replica, key distribution ignored. */
  nominalRps: number;
  /**
   * What a perfectly even key could actually reach. Below `nominalRps` once
   * `replicas` exceeds `shardCount` — see the leader bound in `capacityFrom`.
   * Equal to it everywhere else, including every unsharded component.
   */
  evenKeyRps: number;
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
 * A shard is also a unit of serialisation, and that is the leader bound: one
 * partition's traffic lands on one replica's worth of machine, so a single
 * shard can never serve more than `rpsPerReplica` no matter how many replicas
 * the fleet has. Fleet-wide that caps an even key at
 * `shardCount × rpsPerReplica` — replicas help linearly up to one machine per
 * shard and then stop. Before this bound, `effectiveRps` scaled with
 * `replicas` at ANY skew, and the registry's own copy — "does NOT get faster
 * by adding replicas when one partition is hot" — was a promise the
 * arithmetic broke. Only a sharded component (`shardCount > 1`) carries the
 * bound: one "shard" that is really the whole keyspace is what every
 * unsharded, horizontally-scaled service is, and those scale with replicas by
 * definition.
 */
export function capacityFrom(node: NodeInstance, resolved: ResolvedCapacity): Capacity {
  const nominalRps = resolved.rpsPerReplica * node.replicas;

  // Already defaulted and clamped by `withSolverDefaults`, so the arithmetic
  // below can just be arithmetic.
  const { shardCount, keySkew } = resolved.sharding;
  const evenShare = 1 / shardCount;
  const hottestShardShare = evenShare + keySkew * (1 - evenShare);

  const evenKeyRps =
    shardCount > 1 ? Math.min(nominalRps, shardCount * resolved.rpsPerReplica) : nominalRps;

  return {
    nominalRps,
    evenKeyRps,
    shardCount,
    hottestShardShare,
    effectiveRps: evenKeyRps / (shardCount * hottestShardShare),
    costUnits: resolved.costUnits * node.replicas,
  };
}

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
export function utilisationDerivation(
  offeredRps: number,
  capacity: Capacity,
  node: NodeInstance,
  resolved: ResolvedCapacity,
  contributors: NonNullable<Derivation["contributors"]>,
): Derivation {
  const isSkewed = capacity.shardCount > 1 && capacity.hottestShardShare > 1 / capacity.shardCount;
  const isLeaderBound = capacity.evenKeyRps < capacity.nominalRps;

  // Composed rather than enumerated: which replicas actually serve, then
  // whether skew eats into what they can reach. Each clause appears only when
  // it moves the number, so an untouched store still reads as one product.
  const replicasTerm = isLeaderBound ? "min(replicas, shards)" : "replicas";
  const skewTerm = isSkewed ? " ÷ (shards × hottestShardShare)" : "";

  return {
    equation: `utilisation = offered / (${replicasTerm} × rpsPerReplica${skewTerm})`,
    terms: [
      { label: "offered", value: offeredRps, unit: "rps" },
      { label: "replicas", value: node.replicas, unit: "count" },
      { label: "rpsPerReplica", value: resolved.rpsPerReplica, unit: "rps" },
      ...(isLeaderBound || isSkewed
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
    result: capacity.effectiveRps > 0 ? offeredRps / capacity.effectiveRps : 0,
    ...(contributors.length > 0 ? { contributors } : {}),
  };
}
