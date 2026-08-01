import type { CapacitySpec, ComponentDef, NodeInstance, SolverField } from "../schema";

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
): CapacitySpec {
  if (!component) return {};

  return component.params.reduce((resolved, spec) => {
    const value = node.params?.[spec.key];

    // Invariant 10: text never reaches the solver. A stored value that
    // doesn't match the param's own kind — stale or malformed scene data — is
    // treated as absent, not thrown; `solve()` doesn't get to refuse a scene
    // (invariant 6).
    if (spec.kind !== "number" || typeof value !== "number") return resolved;

    return (spec.affects ?? []).reduce(
      (capacity, field) => applyField(capacity, field, value, component.capacity),
      resolved,
    );
  }, component.capacity);
}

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
 * labelled "Service time (p50)" and carries one number — but the solver only
 * ever reads `.p99` (`solve.ts`'s `ownLatencyMs`); `.p50` is otherwise unread
 * anywhere. Overlaying the param onto `p50` alone would move a field nothing
 * consumes and leave the solver's answer exactly where the registry default
 * put it — the same bug, renamed.
 *
 * `p99` scales by the same factor the param moves `p50` away from the
 * registry default, keeping the p99/p50 ratio the registry shipped fixed
 * across the override — the same tail-shape stand-in `solver/failure.ts`'s
 * `meanFromP99` already leans on. The assumption: tuning a component's own
 * work (a leaner handler, a slower disk) shifts its whole latency
 * distribution uniformly rather than reshaping its tail; reshaping the tail
 * would need a second number this schema doesn't carry. `p50` is written
 * into the result even though nothing currently reads it — the honest value
 * for that field, and free.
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
