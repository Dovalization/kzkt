import { clamp } from "kzkt/clamp";
import { findParamKeyFor, SOLVER_FIELD_DOMAIN } from "kzkt/registry/component";

import { exp, pow } from "./correctly-rounded";
import { findShallowBufferWaitRatio, getShallowBuffer, MAX_QUEUEING_SERVERS } from "./finite-queue";
import { toMean, toSigma } from "./lognormal";

import type { NodeInstance } from "kzkt/design/design";
import type {
  Archetype,
  Baseline,
  ComponentDefinition,
  SolverField,
} from "kzkt/registry/component";

export interface ResolvedCapacity {
  /**
   * `0` means no capacity AT ALL — a traffic source rather than a
   * server. Both `getThroughputShare` and `toStatus` discriminate on exactly this,
   * and it is why a client with zero replicas is not "down": it was never
   * serving.
   */
  replicaCapacityRps: number;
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
  queueCapacity: number;
  parallelServers: number;
  /** `1` means it never sheds early: nothing is refused until capacity is gone. */
  shedAbove: number;
  baseErrorRate: number;
  /** `0` absorbs nothing. Only a `cache` forwards less than it receives. */
  hitRate: number;
  costUnits: number;
  sharding: { shards: number; keySkew: number };
  isRateFromConcurrency: boolean;
}

export type ServiceTimeMs = ResolvedCapacity["serviceTimeMs"];

/**
 * Walked in registry-declared order, not `Object.keys(node.params)` order:
 * resolution has to be deterministic for the same logical input (invariant 1),
 * and object key order is an accident of how the value was constructed, not
 * part of the contract.
 */
export function resolveCapacity(
  node: NodeInstance,
  component: ComponentDefinition | undefined,
): ResolvedCapacity {
  return withSolverDefaults(component ? buildBaseline(node, component) : {});
}

/**
 * Invariant 10: text never reaches the solver. A stored value that doesn't
 * match the param's own kind — stale or malformed design data — is treated as
 * absent, not thrown; `solve()` doesn't get to refuse a design (invariant 6).
 */
const buildDeclaredOverrides = (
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

const buildBaseline = (node: NodeInstance, component: ComponentDefinition): Baseline => {
  const overrides = buildDeclaredOverrides(node, component);

  return [...overrides].reduce(
    (capacity, [field, value]) =>
      applyField(capacity, field, { value, overrides, registryDefault: component.baseline }),
    component.baseline,
  );
};

const clampToSolverFieldDomain = (field: SolverField, value: number): number => {
  const { min, max } = SOLVER_FIELD_DOMAIN[field];
  return clamp(value, min, max);
};

const getRpsFromConcurrency = (capacity: Baseline): number | undefined => {
  const serviceP50Ms = capacity.serviceTimeMs?.p50 ?? 0;
  if (!capacity.concurrency || serviceP50Ms <= 0) return undefined;

  return capacity.concurrency / (serviceP50Ms / 1000);
};

const getServers = (capacity: Baseline, derivedRps: number | undefined): number => {
  const { p50 = 0, p99 = 0 } = capacity.serviceTimeMs ?? {};
  if (capacity.replicaCapacityRps === undefined) return ((derivedRps ?? 0) * p50) / 1000;

  return (capacity.replicaCapacityRps * toMean(p50, p99)) / 1000;
};

const withSolverDefaults = (capacity: Baseline): ResolvedCapacity => {
  const rpsFromConcurrency = getRpsFromConcurrency(capacity);

  return {
    replicaCapacityRps: clampToSolverFieldDomain(
      "replicaCapacityRps",
      capacity.replicaCapacityRps ?? rpsFromConcurrency ?? 0,
    ),
    isRateFromConcurrency:
      capacity.replicaCapacityRps === undefined && rpsFromConcurrency !== undefined,
    serviceTimeMs: {
      p50: clampToSolverFieldDomain("serviceTimeP50Ms", capacity.serviceTimeMs?.p50 ?? 0),
      p99: clampToSolverFieldDomain("serviceTimeP99Ms", capacity.serviceTimeMs?.p99 ?? 0),
    },
    writeServiceTimeMs: capacity.writeServiceTimeMs && {
      p50: clampToSolverFieldDomain("serviceTimeP50Ms", capacity.writeServiceTimeMs.p50),
      p99: clampToSolverFieldDomain("serviceTimeP99Ms", capacity.writeServiceTimeMs.p99),
    },
    concurrency: clampToSolverFieldDomain("concurrency", capacity.concurrency ?? 0),
    parallelServers: capacity.parallelServers ?? getServers(capacity, rpsFromConcurrency),
    queueCapacity: clampToSolverFieldDomain("queueCapacity", capacity.queueCapacity ?? Infinity),
    shedAbove: capacity.shedAbove ?? 1,
    baseErrorRate: clampToSolverFieldDomain("errorRate", capacity.baseErrorRate ?? 0),
    hitRate: clampToSolverFieldDomain("hitRate", capacity.hitRate ?? 0),
    costUnits: capacity.costUnits ?? 0,
    sharding: {
      shards: clampToSolverFieldDomain("shards", capacity.sharding?.shards ?? 1),
      keySkew: clampToSolverFieldDomain("keySkew", capacity.sharding?.keySkew ?? 0),
    },
  };
};

/**
 * **That shared arm is the order-independence, and it is structural rather than
 * a convention to remember.** Params fold in registry-declared order, so a
 * component listing its p99 param above its p50 would otherwise have the p50's
 * scaling overwrite a stated tail. Both labels compute the complete pair from
 * the same two inputs, so whichever runs last produces the same answer.
 *
 * `shards`/`keySkew` only apply when the component already declares a
 * `sharding` block. A component with the param but no `sharding` in its
 * capacity is a registry bug; fabricating a `sharding` block to hold the
 * override would hide it instead of leaving it visibly inert.
 */
function applyField(
  capacity: Baseline,
  field: SolverField,
  declared: {
    value: number;
    overrides: ReadonlyMap<SolverField, number>;
    registryDefault: Baseline;
  },
): Baseline {
  const { value, overrides, registryDefault } = declared;

  switch (field) {
    case "replicaCapacityRps":
      return { ...capacity, replicaCapacityRps: value };
    case "concurrency":
      return { ...capacity, concurrency: value };
    case "queueCapacity":
      return { ...capacity, queueCapacity: value };
    case "hitRate":
      return { ...capacity, hitRate: value };
    case "errorRate":
      return { ...capacity, baseErrorRate: value };
    case "serviceTimeP50Ms":
    case "serviceTimeP99Ms":
      return { ...capacity, serviceTimeMs: resolveServiceTime(overrides, registryDefault) };
    case "shards":
      return capacity.sharding
        ? { ...capacity, sharding: { ...capacity.sharding, shards: value } }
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
 * The `max` is not defensive: a p99 below the p50 is not a distribution, and
 * `toSigma` would hand the walk a negative sigma. Clamped rather than refused,
 * because a design is always simulable (invariant 6) — and a component that
 * ships such a pair fails at load instead, where a contributor sees it.
 */
function resolveServiceTime(
  overrides: ReadonlyMap<SolverField, number>,
  registryDefault: Baseline,
): ServiceTimeMs {
  const defaultP50 = registryDefault.serviceTimeMs?.p50 ?? 0;
  const defaultP99 = registryDefault.serviceTimeMs?.p99 ?? 0;

  const p50 = overrides.get("serviceTimeP50Ms") ?? defaultP50;
  const ratio = defaultP50 > 0 ? p50 / defaultP50 : 1;
  const p99 = overrides.get("serviceTimeP99Ms") ?? defaultP99 * ratio;

  return { p50, p99: Math.max(p50, p99) };
}

export const DEFAULT_AUTOSCALE_TARGET = 0.7;

export interface Capacity {
  /** Requests per second the node can serve, after any shard penalty. */
  effectiveRps: number;
  /** The whole fleet's throughput: every replica, key distribution ignored. */
  nominalRps: number;
  /** Share of traffic landing on the busiest shard. `1` when unsharded. */
  hottestShardShare: number;
  shards: number;
  costUnits: number;
}

/** MODEL.md §1.2 */
export function toCapacity(replicas: number, resolved: ResolvedCapacity): Capacity {
  const nominalRps = resolved.replicaCapacityRps * replicas;

  const { shards, keySkew } = resolved.sharding;
  const evenShare = 1 / shards;
  const hottestShardShare = evenShare + keySkew * (1 - evenShare);

  /**
   * How many machines hold each partition, which is the one quantity the rest
   * of this reduces to.
   *
   * `replicas / shards`, floored at one: four partitions on two machines
   * puts two partitions on each, so each partition has exactly one copy and a
   * fractional answer would be a machine that does not exist.
   */
  const replicationFactor = Math.max(1, replicas / shards);

  const oneShardCapacity = replicationFactor * resolved.replicaCapacityRps;

  return {
    nominalRps,
    shards,
    hottestShardShare,
    effectiveRps: Math.min(nominalRps, oneShardCapacity / hottestShardShare),
    costUnits: resolved.costUnits * replicas,
  };
}

/** MODEL.md §1.2 */
export function getScaledReplicas(
  node: NodeInstance,
  resolved: ResolvedCapacity,
  offeredRps: number,
): number {
  const policy = node.autoscale;
  if (!policy) return node.replicas;

  const target = policy.targetUtilisation ?? DEFAULT_AUTOSCALE_TARGET;
  const perReplica = resolved.replicaCapacityRps * target;
  const needed = perReplica > 0 ? Math.ceil(offeredRps / perReplica) : node.replicas;

  // The floor is the design's own `replicas`, so a policy can only ever add
  // machines to what was declared — `maxReplicas` below a floor is a design
  // somebody should fix, not a fleet that shrinks below what it says it has.
  return Math.min(Math.max(needed, node.replicas), Math.max(policy.maxReplicas, node.replicas));
}

export function getNextScaleRps(
  node: NodeInstance,
  resolved: ResolvedCapacity,
  offeredRps: number,
): number {
  const policy = node.autoscale;
  if (!policy) return Infinity;
  const replicas = getScaledReplicas(node, resolved, offeredRps);
  if (replicas >= Math.max(policy.maxReplicas, node.replicas)) return Infinity;

  return (
    replicas * resolved.replicaCapacityRps * (policy.targetUtilisation ?? DEFAULT_AUTOSCALE_TARGET)
  );
}

export const writeCostMultiplier = (
  archetype: Archetype | undefined,
  replicas: number,
  capacity: Capacity,
): number => (archetype === "datastore" ? Math.max(1, replicas / capacity.shards) : 1);

export const writeServiceRatio = (capacity: ResolvedCapacity): number => {
  const write = capacity.writeServiceTimeMs?.p50;
  const read = capacity.serviceTimeMs.p50;
  if (write === undefined || read <= 0) return 1;

  return write / read;
};

export const writeChargeMultiplier = (
  archetype: Archetype | undefined,
  replicas: number,
  capacity: Capacity,
  resolved: ResolvedCapacity,
): number => writeCostMultiplier(archetype, replicas, capacity) * writeServiceRatio(resolved);

export const getChargedRps = (offeredRps: number, writeRps: number, multiplier: number): number =>
  offeredRps + writeRps * (multiplier - 1);

/** MODEL.md §2.4 */
export const getQueuedServiceRatio = ({
  offeredRps,
  writeRps,
  replicationFactor,
  writeServiceRatio,
}: {
  offeredRps: number;
  writeRps: number;
  replicationFactor: number;
  writeServiceRatio: number;
}): number => {
  const machineLoad = getChargedRps(offeredRps, writeRps, replicationFactor);
  if (machineLoad <= 0) return 1;

  return getChargedRps(offeredRps, writeRps, replicationFactor * writeServiceRatio) / machineLoad;
};

const MAX_UTILISATION_FOR_LATENCY = 0.985;

/**
 * Erlang-B, by the recursion rather than the definition.
 *
 * The textbook form divides `a^n / n!` by a sum of the same, and 200! is not a
 * double — `cdn` implies 200 parallel servers, so the naive form returns
 * `NaN` for a component the registry already has. This recursion is
 * algebraically identical, uses no factorial, and is stable for any `servers`
 * a machine could plausibly hold.
 */
const erlangBlockingProbability = (servers: number, offeredLoad: number): number => {
  // A loop over one object, not a reduce over an array of `servers` entries: the array was most of
  // the cost of this function, and each walk calls it for each node.
  //
  // Well below the load the blocking is near 1 and each step shrinks an error by about n / a, so a
  // start at 1 there reaches the same double by n = a. A blocking of 0 stays 0, so the loop stops.
  const warmStart = Math.max(0, Math.floor(offeredLoad - 9 * Math.sqrt(offeredLoad) - 50));
  const recursion = { occupied: Math.min(warmStart, servers), blocking: 1 };
  while (recursion.occupied < servers && recursion.blocking !== 0) {
    recursion.occupied += 1;
    recursion.blocking =
      (offeredLoad * recursion.blocking) / (recursion.occupied + offeredLoad * recursion.blocking);
  }
  return recursion.blocking;
};

/**
 * **One expression, because two copies of it have already disagreed.** The
 * walk computes this per node and `design/fix.ts` replays it for a candidate
 * replica count — and a resolver that disagrees with the solver searches for a
 * number that does not clear the finding it was asked to clear.
 *
 * `isFull` has to be passed rather than inferred, because congestion
 * cannot say it. Congestion runs on the SERVED rate, which `shedAbove` holds
 * below one by construction, so a node at any overload reports the utilisation
 * of the traffic it admitted.
 */
export const getNodeLatencyMs = (
  serviceMs: number,
  stretchFactor: number,
  drainMs: number,
  isFull: boolean,
  poolWait = 0,
): number =>
  isFull && Number.isFinite(drainMs)
    ? serviceMs + drainMs + poolWait
    : Math.min(serviceMs * stretchFactor, serviceMs + drainMs);

/**
 * Clamped to 1 rather than trusted, because the schema check that keeps this
 * below 1 lives on the registry and a node's params can move `replicaCapacityRps`
 * and `serviceTimeMs` afterwards.
 */
const getContendedShare = (capacity: ResolvedCapacity): number => {
  const inFlightAtCapacity = (capacity.replicaCapacityRps * capacity.serviceTimeMs.p50) / 1000;
  if (inFlightAtCapacity <= 0) return 1;

  return Math.min(1, capacity.parallelServers / inFlightAtCapacity);
};

/**
 * The share of the mean service time that a request spends on a server, where `getContendedShare`
 * takes the share of the median. At this share the servers of a replica serve `replicaCapacityRps`.
 */
export const getContendedShareOfMean = (capacity: ResolvedCapacity): number => {
  const { p50, p99 } = capacity.serviceTimeMs;
  const inFlightAtCapacity = (capacity.replicaCapacityRps * toMean(p50, p99)) / 1000;
  if (inFlightAtCapacity <= 0) return 1;

  return Math.min(1, capacity.parallelServers / inFlightAtCapacity);
};

/** MODEL.md §2.1 */
export const getNodeStretchFactor = (
  capacity: ResolvedCapacity,
  utilisation: number,
  isMeasured: boolean,
): number => {
  const variability = getServiceVariability(capacity.serviceTimeMs, isMeasured);
  const shallowBuffer = getShallowBuffer(capacity);
  const inflation = shallowBuffer
    ? 1 +
      findShallowBufferWaitRatio(shallowBuffer, utilisation) *
        ((POISSON_ARRIVAL_VARIABILITY + variability) / 2)
    : getStretchFactor(capacity.parallelServers, utilisation, variability);

  return 1 + getContendedShare(capacity) * (inflation - 1);
};

export const getCachedStretchFactor = (
  known: Map<number, number>,
  capacity: ResolvedCapacity,
  utilisation: number,
  isMeasured: boolean,
): number => {
  const loaded = Math.min(Math.max(utilisation, 0), MAX_UTILISATION_FOR_LATENCY);
  const cached = known.get(loaded);
  if (cached !== undefined) return cached;

  const stretchFactor = getNodeStretchFactor(capacity, loaded, isMeasured);
  known.set(loaded, stretchFactor);
  return stretchFactor;
};

const EXPONENTIAL_VARIABILITY = 1;

/**
 * **Both halves or neither.** A measured median under an assumed tail gives a
 * ratio that is half real, and the ratio is the entire input here — that
 * combination is exactly what the importer's `MIN_TAIL_REQUEST_COUNT` produces when
 * an export has too few spans to place a p99, so it is the ordinary case
 * rather than a hypothetical.
 */
export const hasMeasuredServiceTime = (
  node: Pick<NodeInstance, "provenance">,
  component: ComponentDefinition | undefined,
): boolean => {
  if (component?.baseline?.confidence?.serviceTimeMs?.tier === "benchmarked") return true;

  const isMeasured = (key: string | undefined): boolean =>
    key !== undefined && node.provenance?.[key]?.source === "measured";

  return (
    isMeasured(findParamKeyFor(component, "serviceTimeP50Ms")) &&
    isMeasured(findParamKeyFor(component, "serviceTimeP99Ms"))
  );
};

export const getServiceVariability = (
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

const POISSON_ARRIVAL_VARIABILITY = 1;

export const getStretchFactor = (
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
