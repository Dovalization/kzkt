import type { NodeInstance } from "@/design/design";
import type { CapacitySpec, ComponentDef, SolverField } from "@/registry/component";

/**
 * The solver's view of a component: every field present, every default already
 * decided.
 *
 * `CapacitySpec` is what a contributor writes, so almost all of it is optional —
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
   * server. Both `servedFraction` and `statusFrom` discriminate on exactly this,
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
   * it is a registry fact multiplied by `replicas` in `capacityFrom`.
   */
  costUnits: number;
  /** One shard, evenly keyed — the shape every unsharded component has. */
  sharding: { shardCount: number; keySkew: number };
}

/**
 * The registry states a default; a node's sparse `params` can override some of
 * it. `ParamSpec.affects` is the declared bridge between the two — this is
 * where it actually gets walked. Before this, nothing in `engine/` read
 * `node.params` at all, so the bridge was declared and dead.
 *
 * Walked in registry-declared order, not `Object.keys(node.params)` order:
 * resolution has to be deterministic for the same logical input (invariant 1),
 * and object key order is an accident of how the value was constructed, not
 * part of the contract.
 */
export function resolveCapacity(
  node: NodeInstance,
  component: ComponentDef | undefined,
): ResolvedCapacity {
  return withSolverDefaults(component ? overriddenCapacity(node, component) : {});
}

const overriddenCapacity = (node: NodeInstance, component: ComponentDef): CapacitySpec =>
  component.params.reduce((resolved, spec) => {
    const value = node.params?.[spec.key];

    // Invariant 10: text never reaches the solver. A stored value that
    // doesn't match the param's own kind — stale or malformed design data — is
    // treated as absent, not thrown; `solve()` doesn't get to refuse a design
    // (invariant 6).
    if (spec.kind !== "number" || typeof value !== "number") return resolved;

    return (spec.affects ?? []).reduce(
      (capacity, field) => applyField(capacity, field, value, component.capacity),
      resolved,
    );
  }, component.capacity);

/**
 * Every default the solver used to restate at its call sites, in one list.
 *
 * The clamps live here too, for the same reason: `shardCount` below one and
 * `keySkew` outside `[0, 1]` are nonsense the arithmetic downstream should not
 * have to keep defending against, and `capacityFrom` was the only thing doing so.
 */
const withSolverDefaults = (capacity: CapacitySpec): ResolvedCapacity => ({
  rpsPerReplica: capacity.rpsPerReplica ?? 0,
  serviceTimeMs: { p50: capacity.serviceTimeMs?.p50 ?? 0, p99: capacity.serviceTimeMs?.p99 ?? 0 },
  concurrency: capacity.concurrency ?? 0,
  queueDepth: capacity.queueDepth ?? Infinity,
  shedAbove: capacity.shedAbove ?? 1,
  baseErrorRate: capacity.baseErrorRate ?? 0,
  hitRate: capacity.hitRate ?? 0,
  costUnits: capacity.costUnits ?? 0,
  sharding: {
    shardCount: Math.max(1, capacity.sharding?.shardCount ?? 1),
    keySkew: Math.min(Math.max(capacity.sharding?.keySkew ?? 0, 0), 1),
  },
});

/**
 * One `SolverField` landing on the `CapacitySpec` it actually feeds.
 *
 * Two are not a plain rename:
 *  - `errorRate` maps to `baseErrorRate`, the input a contributor tunes.
 *    `errorRate` on `NodeState` is a solver *output* (offered/served/base
 *    combined) — writing a `resolved.errorRate` key would create a field
 *    nothing reads, the same failure shape as the bug this function exists
 *    to fix.
 *  - `serviceTimeMs` moves the whole latency curve, not just its median —
 *    see `scaleServiceTime`.
 *
 * `shardCount`/`keySkew` only apply when the component already declares a
 * `sharding` block. A component with the param but no `sharding` in its
 * capacity is a registry bug; fabricating a `strategy` to hold the override
 * would hide it instead of leaving it visibly inert.
 */
function applyField(
  capacity: CapacitySpec,
  field: SolverField,
  value: number,
  registryDefault: CapacitySpec,
): CapacitySpec {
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
    case "serviceTimeMs":
      return { ...capacity, serviceTimeMs: scaleServiceTime(value, registryDefault) };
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
 * Moves the whole latency curve, not just the median.
 *
 * The only registry param declaring `affects: [serviceTimeMs]` today is
 * labelled "Service time (p50)" and carries one number, while the solver
 * reads BOTH quantiles — the walk carries two tracks, and `quantiles.ts`
 * fits its distribution to the pair. Overlaying the param onto `p50` alone
 * would move the median and leave the declared tail where the registry
 * default put it, silently narrowing the distribution.
 *
 * So `p99` scales by the same factor the param moves `p50` away from the
 * registry default, keeping the p99/p50 ratio — the tail shape — the
 * registry shipped fixed across the override. The assumption: tuning a
 * component's own work (a leaner handler, a slower disk) shifts its whole
 * latency distribution uniformly rather than reshaping its tail; reshaping
 * the tail would need a second number this schema doesn't carry.
 */
function scaleServiceTime(
  p50Override: number,
  registryDefault: CapacitySpec,
): { p50: number; p99: number } {
  const defaultP50 = registryDefault.serviceTimeMs?.p50 ?? 0;
  const defaultP99 = registryDefault.serviceTimeMs?.p99 ?? 0;
  const ratio = defaultP50 > 0 ? p50Override / defaultP50 : 1;

  return { p50: p50Override, p99: defaultP99 * ratio };
}
