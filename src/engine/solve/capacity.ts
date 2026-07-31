import type { ComponentDef, Derivation, NodeInstance } from "../schema";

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
  /** What it would be with a perfectly even key distribution. */
  nominalRps: number;
  /** Share of traffic landing on the busiest shard. `1` when unsharded. */
  hottestShardShare: number;
  shardCount: number;
}

/**
 * A skewed key does not reduce total capacity — it reduces the capacity you can
 * actually reach, because the hottest shard saturates while the others idle.
 *
 * At `keySkew` 0 the hottest shard takes `1/shardCount` and the effective
 * capacity is the nominal one. At 1 it takes everything, and the effective
 * capacity is a single shard's. This is the parameter that makes "just add
 * replicas" visibly fail to fix a hot key, which is arguably the most valuable
 * thing the simulator can show anyone.
 */
export function capacityOf(node: NodeInstance, component: ComponentDef | undefined): Capacity {
  const perReplica = component?.capacity.rpsPerReplica ?? 0;
  const nominalRps = perReplica * node.replicas;

  const sharding = component?.capacity.sharding;
  const shardCount = Math.max(1, sharding?.shardCount ?? 1);
  const keySkew = Math.min(Math.max(sharding?.keySkew ?? 0, 0), 1);
  const evenShare = 1 / shardCount;
  const hottestShardShare = evenShare + keySkew * (1 - evenShare);

  return {
    nominalRps,
    shardCount,
    hottestShardShare,
    effectiveRps: nominalRps / (shardCount * hottestShardShare),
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
  component: ComponentDef | undefined,
  contributors: NonNullable<Derivation["contributors"]>,
): Derivation {
  const isSkewed = capacity.shardCount > 1 && capacity.hottestShardShare > 1 / capacity.shardCount;

  return {
    equation: isSkewed
      ? "utilisation = offered / (replicas × rpsPerReplica ÷ (shards × hottestShardShare))"
      : "utilisation = offered / (replicas × rpsPerReplica)",
    terms: [
      { label: "offered", value: offeredRps, unit: "rps" },
      { label: "replicas", value: node.replicas, unit: "count" },
      { label: "rpsPerReplica", value: component?.capacity.rpsPerReplica ?? 0, unit: "rps" },
      ...(isSkewed
        ? [
            { label: "shards", value: capacity.shardCount, unit: "count" as const },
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
