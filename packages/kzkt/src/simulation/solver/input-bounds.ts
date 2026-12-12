import { EDGE_BOUNDS } from "kzkt/design/edge-bounds";

import type { Design, Edge, NodeInstance, RetryPolicy } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { FindingSubject, SolveInput } from "kzkt/simulation/output";
import type { WorkloadInput } from "kzkt/simulation/workload";

/** A value the solve read differently from the design. `used` is absent when the default applied. */
export interface BoundedValue {
  subject: FindingSubject | undefined;
  field: string;
  given: number;
  used: number | undefined;
}

interface NumericBounds {
  min: number;
  max: number;
  isWhole: boolean;
}

type ByRequestClass<T> = T | { byRequestClass: Record<string, T>; default?: T | undefined };

type Note = (given: number, used: number | undefined) => void;

const UNBOUNDED: NumericBounds = { min: -Infinity, max: Infinity, isWhole: false };
const NON_NEGATIVE: NumericBounds = { min: 0, max: Infinity, isWhole: false };
const FRACTION: NumericBounds = { min: 0, max: 1, isWhole: false };

const clampNumber = (
  value: number,
  bounds: NumericBounds,
  fallback: number | undefined,
  note: Note,
): number | undefined => {
  if (!Number.isFinite(value)) {
    note(value, fallback);
    return fallback;
  }
  const rounded = bounds.isWhole ? Math.round(value) : value;
  const used = Math.min(Math.max(rounded, bounds.min), bounds.max);
  if (used !== value) note(value, used);
  return used;
};

const mapByRequestClass = <T>(
  value: ByRequestClass<T>,
  isUniform: (candidate: ByRequestClass<T>) => candidate is T,
  map: (inner: T) => T | undefined,
): ByRequestClass<T> | undefined => {
  if (isUniform(value)) return map(value);

  const byRequestClass = Object.fromEntries(
    Object.entries(value.byRequestClass).flatMap(([requestClassId, inner]): [string, T][] => {
      const mapped = map(inner);
      return mapped === undefined ? [] : [[requestClassId, mapped]];
    }),
  );
  const fallback = value.default === undefined ? undefined : map(value.default);
  return fallback === undefined ? { byRequestClass } : { byRequestClass, default: fallback };
};

const isUniformNumber = (candidate: ByRequestClass<number>): candidate is number =>
  typeof candidate === "number";

const isUniformRetry = (candidate: ByRequestClass<RetryPolicy>): candidate is RetryPolicy =>
  !("byRequestClass" in candidate);

/** Sets or removes one optional key, so a dropped value leaves no `undefined` behind. */
const withOptional = <T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K] | undefined,
): T => {
  if (value !== undefined) return { ...target, [key]: value };
  const { [key]: _removed, ...rest } = target;
  return rest as T;
};

/**
 * The widest thread pool any component's slider offers. The pool model takes one step for each
 * thread, so a wider pool from a file is held here.
 */
const getThreadPoolBounds = (
  components: ReadonlyMap<string, ComponentDefinition>,
): NumericBounds => {
  const widest = Math.max(
    ...[...components.values()].flatMap((component) =>
      component.params.flatMap((spec) =>
        spec.kind === "number" && spec.affects?.includes("concurrency") ? [spec.max] : [],
      ),
    ),
  );
  return { min: -Infinity, max: widest, isWhole: false };
};

const clampNode = (
  node: NodeInstance,
  component: ComponentDefinition | undefined,
  threadPool: NumericBounds,
  record: (field: string) => Note,
): NodeInstance => {
  const replicas = clampNumber(node.replicas, NON_NEGATIVE, 1, record("Replicas")) ?? 1;

  const params =
    node.params === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(node.params).flatMap(
            ([key, value]): [string, string | number | boolean][] => {
              if (typeof value !== "number") return [[key, value]];
              const spec = component?.params.find((candidate) => candidate.key === key);
              const bounds = spec?.affects?.includes("concurrency") ? threadPool : UNBOUNDED;
              const used = clampNumber(value, bounds, undefined, record(spec?.label ?? key));
              return used === undefined ? [] : [[key, used]];
            },
          ),
        );

  const maxReplicas =
    node.autoscale === undefined
      ? undefined
      : clampNumber(node.autoscale.maxReplicas, UNBOUNDED, undefined, record("Max replicas"));
  const targetUtilisation =
    node.autoscale?.targetUtilisation === undefined
      ? undefined
      : clampNumber(
          node.autoscale.targetUtilisation,
          UNBOUNDED,
          undefined,
          record("Target utilisation"),
        );
  const autoscale =
    maxReplicas === undefined
      ? undefined
      : targetUtilisation === undefined
        ? { maxReplicas }
        : { maxReplicas, targetUtilisation };

  return withOptional(
    withOptional({ ...node, replicas }, "params", params),
    "autoscale",
    autoscale,
  );
};

const clampRetry = (policy: RetryPolicy, record: (field: string) => Note): RetryPolicy => {
  const attempts = clampNumber(policy.attempts, EDGE_BOUNDS.attempts, 1, record("Attempts")) ?? 1;
  const budget =
    policy.budgetShare === undefined
      ? undefined
      : clampNumber(policy.budgetShare, UNBOUNDED, undefined, record("Retry budget"));
  return withOptional({ ...policy, attempts }, "budgetShare", budget);
};

const clampCircuitBreaker = (
  breaker: NonNullable<Edge["circuitBreaker"]>,
  record: (field: string) => Note,
): NonNullable<Edge["circuitBreaker"]> => {
  const fields = [
    ["errorRateThreshold", "Error threshold", UNBOUNDED],
    ["openMs", "Open for", UNBOUNDED],
    ["halfOpenProbes", "Probes", UNBOUNDED],
    ["openShare", "Open fraction", FRACTION],
  ] as const;

  return fields.reduce((bounded, [key, label, bounds]) => {
    const value = breaker[key];
    if (value === undefined) return bounded;
    return withOptional(bounded, key, clampNumber(value, bounds, undefined, record(label)));
  }, breaker);
};

const clampEdge = (edge: Edge, record: (field: string) => Note): Edge => {
  const fanout =
    mapByRequestClass(edge.fanout, isUniformNumber, (value) =>
      clampNumber(value, EDGE_BOUNDS.fanout, 1, record("Fan-out")),
    ) ?? 1;
  const share =
    edge.trafficShare === undefined
      ? undefined
      : mapByRequestClass(edge.trafficShare, isUniformNumber, (value) =>
          clampNumber(value, NON_NEGATIVE, undefined, record("Share")),
        );
  const networkMs =
    edge.networkMs === undefined
      ? undefined
      : clampNumber(edge.networkMs, NON_NEGATIVE, undefined, record("Network"));
  const timeoutMs =
    edge.timeoutMs === undefined
      ? undefined
      : mapByRequestClass(edge.timeoutMs, isUniformNumber, (value) =>
          clampNumber(value, UNBOUNDED, undefined, record("Timeout")),
        );
  const retry =
    edge.retry === undefined
      ? undefined
      : mapByRequestClass(edge.retry, isUniformRetry, (policy) => clampRetry(policy, record));
  const circuitBreaker =
    edge.circuitBreaker === undefined
      ? undefined
      : clampCircuitBreaker(edge.circuitBreaker, record);

  const withShare = withOptional({ ...edge, fanout }, "trafficShare", share);
  const withNetwork = withOptional(withShare, "networkMs", networkMs);
  const withTimeout = withOptional(withNetwork, "timeoutMs", timeoutMs);
  const withRetry = withOptional(withTimeout, "retry", retry);
  return withOptional(withRetry, "circuitBreaker", circuitBreaker);
};

const clampWorkload = (workload: WorkloadInput, record: (field: string) => Note): WorkloadInput => {
  const rps = clampNumber(workload.rps, UNBOUNDED, 0, record("Traffic (rps)")) ?? 0;
  const requestClasses = workload.requestClasses.map((requestClass) => {
    const traffic =
      "share" in requestClass.traffic
        ? {
            share:
              clampNumber(
                requestClass.traffic.share,
                UNBOUNDED,
                0,
                record(`Request class ${requestClass.id} share`),
              ) ?? 0,
          }
        : {
            rps:
              clampNumber(
                requestClass.traffic.rps,
                UNBOUNDED,
                0,
                record(`Request class ${requestClass.id} rps`),
              ) ?? 0,
          };
    return { ...requestClass, traffic };
  });
  return { ...workload, rps, requestClasses: requestClasses };
};

export interface ClampedInput {
  input: SolveInput;
  boundedValues: BoundedValue[];
}

/**
 * The design and workload as the solve reads them. A value that is not a finite number falls back
 * to its default, and a value outside the range the solve reads is held to the nearest end of it.
 * Each such value is listed, and the input comes back unchanged when there is none.
 */
export const clampSolveInput = (
  input: SolveInput,
  components: ReadonlyMap<string, ComponentDefinition>,
): ClampedInput => {
  const boundedValues: BoundedValue[] = [];
  const buildClampRecorder =
    (subject: FindingSubject | undefined) =>
    (field: string): Note =>
    (given, used) => {
      boundedValues.push({ subject, field, given, used });
    };

  const threadPool = getThreadPoolBounds(components);
  const nodes = input.design.nodes.map((node) =>
    clampNode(
      node,
      components.get(node.componentId),
      threadPool,
      buildClampRecorder({ kind: "node", id: node.id }),
    ),
  );
  const edges = input.design.edges.map((edge) =>
    clampEdge(edge, buildClampRecorder({ kind: "edge", id: edge.id })),
  );
  const workload = clampWorkload(input.workload, buildClampRecorder(undefined));

  if (boundedValues.length === 0) return { input, boundedValues };

  const design: Design = { ...input.design, nodes, edges };
  return { input: { ...input, design, workload }, boundedValues };
};
