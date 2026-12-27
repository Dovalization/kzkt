import { NumericValue, Provenance } from "kzkt/primitives";
import { RequestClass } from "kzkt/simulation/workload";
import { z } from "zod";

import { Design, Edge, EdgeRoute, Group, IgnoreEntry, LayoutHint, NodeInstance } from "../design";
import { buildIgnoreList } from "../ignore";
import { assertFiniteNumbers, assertNoSecretKeys } from "./checks";
import { listRefusedKeys } from "./slips";

import type { RetryPolicy } from "../design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * The FILE's version. The model carries no version tag: `Design` has no `schema` field, because
 * nothing read it and the version that `migrate.ts` walks is this one.
 */
const FIRST_SCHEMA_LINE = "kzkt/design@1";
/** The first version with `ignore`. A writer declares it only for a document that has the key. */
const IGNORE_SCHEMA_LINE = "kzkt/design@2";

/** An element's value once its `id` has become the key it is filed under. */
const NodeValue = NodeInstance.omit({ id: true });
const EdgeValue = Edge.omit({ id: true });
const GroupValue = Group.omit({ id: true });
const RequestClassValue = RequestClass.omit({ id: true });
const ProfileRequestClassValue = RequestClassValue.partial();

/**
 * The workload, as a section rather than a file. No `schema` line of its own —
 * the file has one, and §8.3's independent versioning went with the sidecars.
 */
const WorkloadSection = z.object({
  rps: NumericValue,
  requestClasses: z.record(z.string(), RequestClassValue),
  profiles: z
    .record(
      z.string(),
      z.object({
        label: z.string(),
        rps: NumericValue,
        requestClasses: z.record(z.string(), ProfileRequestClassValue).optional(),
      }),
    )
    .optional(),
  provenance: Provenance.optional(),
});
type WorkloadSection = z.infer<typeof WorkloadSection>;

const DocumentMeta = Design.shape.meta.unwrap().extend({
  writtenBy: z.string().optional(),
  migratedFrom: z.string().optional(),
});
type DocumentMeta = z.infer<typeof DocumentMeta>;

/**
 * Derived from `Design` rather than restated, so a field added to the type
 * cannot be silently absent from the file: a new REQUIRED field stops
 * `toDesignDocument` compiling until it is given a position in the order.
 */
/**
 * A string is the rule for the whole design. A mapping keeps the keys that nothing reads, so that
 * the entry is seen to be refused: without them it would be wider than what was written.
 */
const IgnoreValue = z.union([z.string(), z.looseObject(IgnoreEntry.shape)]);

export const DesignDocument = Design.omit({
  ignore: true,
  nodes: true,
  edges: true,
  groups: true,
  layout: true,
  routes: true,
}).extend({
  schema: z.enum([FIRST_SCHEMA_LINE, IGNORE_SCHEMA_LINE]),
  meta: DocumentMeta.optional(),
  ignore: z.array(IgnoreValue).optional(),
  nodes: z.record(z.string(), NodeValue),
  edges: z.record(z.string(), EdgeValue),
  groups: z.record(z.string(), GroupValue).optional(),
  workload: WorkloadSection.optional(),
  layout: z.record(z.string(), LayoutHint).optional(),
  routes: z.record(z.string(), EdgeRoute).optional(),
});
export type DesignDocument = z.infer<typeof DesignDocument>;

type NodeValue = z.infer<typeof NodeValue>;
type EdgeValue = z.infer<typeof EdgeValue>;
type GroupValue = z.infer<typeof GroupValue>;
type RequestClassValue = z.infer<typeof RequestClassValue>;
type ProfileRequestClassValue = z.infer<typeof ProfileRequestClassValue>;
type Profile = NonNullable<WorkloadSection["profiles"]>[string];

/** A value that is uniform across request classes, or stated per request class. */
type PerRequestClass<T> = { byRequestClass: Record<string, T>; default?: T | undefined };
type UniformOrPerRequestClass<T> = T | PerRequestClass<T>;

// ── Ordering ──

/**
 * Code units, not `localeCompare`.
 *
 * `canonical-form.ts` sorts with `localeCompare` and is right to — it compares
 * within one process. A file is read by another implementation in another
 * runtime, and a locale-sensitive collation is the classic way two conforming
 * writers produce different bytes for the same document. FORMAT §4.4.
 */
const compareByCodeUnit = (left: string, right: string): number => {
  if (left < right) return -1;
  return left > right ? 1 : 0;
};

const buildSortedRecord = <V>(entries: readonly (readonly [string, V])[]): Record<string, V> =>
  Object.fromEntries([...entries].sort(([left], [right]) => compareByCodeUnit(left, right)));

const buildRecordById = <T extends { id: string }, V>(
  elements: readonly T[],
  toValue: (element: T) => V,
): Record<string, V> =>
  buildSortedRecord(elements.map((element) => [element.id, toValue(element)] as const));

const withSortedKeys = <V>(map: Record<string, V>): Record<string, V> =>
  buildSortedRecord(Object.entries(map));

const buildElementList = <V, T>(
  map: Record<string, V>,
  toElement: (id: string, value: V) => T,
): T[] => Object.entries(map).map(([id, value]) => toElement(id, value));

// ── Values, each written in its declared order ──

const isPerRequestClass = <T>(value: UniformOrPerRequestClass<T>): value is PerRequestClass<T> =>
  typeof value === "object" && value !== null && "byRequestClass" in value;

const mapByRequestClass = <T>(
  value: UniformOrPerRequestClass<T>,
  inner: (each: T) => T = (each) => each,
): UniformOrPerRequestClass<T> => {
  if (!isPerRequestClass(value)) return inner(value);

  return {
    byRequestClass: buildSortedRecord(
      Object.entries(value.byRequestClass).map(([id, each]) => [id, inner(each)] as const),
    ),
    ...(value.default === undefined ? {} : { default: inner(value.default) }),
  };
};

const buildEndpoint = (end: Edge["from"]): Edge["from"] => ({
  nodeId: end.nodeId,
  ...(end.port === undefined ? {} : { port: end.port }),
});

const buildRetryValue = (retry: RetryPolicy): RetryPolicy => ({
  attempts: retry.attempts,
  ...(retry.backoff === undefined ? {} : { backoff: retry.backoff }),
  ...(retry.jitter === undefined ? {} : { jitter: retry.jitter }),
  ...(retry.budgetShare === undefined ? {} : { budgetShare: retry.budgetShare }),
});

const buildBreakerValue = (
  breaker: NonNullable<Edge["circuitBreaker"]>,
): Edge["circuitBreaker"] => ({
  ...(breaker.errorRateThreshold === undefined
    ? {}
    : { errorRateThreshold: breaker.errorRateThreshold }),
  ...(breaker.openMs === undefined ? {} : { openMs: breaker.openMs }),
  ...(breaker.halfOpenProbes === undefined ? {} : { halfOpenProbes: breaker.halfOpenProbes }),
  ...(breaker.openShare === undefined ? {} : { openShare: breaker.openShare }),
});

const buildNodeValue = (node: NodeInstance): NodeValue => ({
  componentId: node.componentId,
  ...(node.label === undefined ? {} : { label: node.label }),
  ...(node.notes === undefined ? {} : { notes: node.notes }),
  replicas: node.replicas,
  ...(node.autoscale === undefined
    ? {}
    : {
        autoscale: {
          maxReplicas: node.autoscale.maxReplicas,
          ...(node.autoscale.targetUtilisation === undefined
            ? {}
            : { targetUtilisation: node.autoscale.targetUtilisation }),
        },
      }),
  ...(node.rateLimitRps === undefined
    ? {}
    : { rateLimitRps: mapByRequestClass(node.rateLimitRps) }),
  ...(node.params === undefined ? {} : { params: withSortedKeys(node.params) }),
  ...(node.provenance === undefined ? {} : { provenance: withSortedKeys(node.provenance) }),
  ...(node.observed === undefined
    ? {}
    : {
        observed: {
          ...(node.observed.rps === undefined ? {} : { rps: node.observed.rps }),
          ...(node.observed.latencyP50Ms === undefined
            ? {}
            : { latencyP50Ms: node.observed.latencyP50Ms }),
          ...(node.observed.latencyP50LowMs === undefined
            ? {}
            : { latencyP50LowMs: node.observed.latencyP50LowMs }),
          ...(node.observed.latencyP50HighMs === undefined
            ? {}
            : { latencyP50HighMs: node.observed.latencyP50HighMs }),
          ...(node.observed.latencyP99Ms === undefined
            ? {}
            : { latencyP99Ms: node.observed.latencyP99Ms }),
          ...(node.observed.requestCount === undefined
            ? {}
            : { requestCount: node.observed.requestCount }),
        },
      }),
  ...(node.owners === undefined ? {} : { owners: node.owners }),
});

const buildEdgeValue = (edge: Edge): EdgeValue => ({
  from: buildEndpoint(edge.from),
  to: buildEndpoint(edge.to),
  mode: edge.mode,
  ...(edge.awaited === undefined ? {} : { awaited: edge.awaited }),
  ...(edge.carries === undefined ? {} : { carries: edge.carries }),
  fanout: mapByRequestClass(edge.fanout),
  ...(edge.trafficShare === undefined
    ? {}
    : { trafficShare: mapByRequestClass(edge.trafficShare) }),
  ...(edge.networkMs === undefined ? {} : { networkMs: edge.networkMs }),
  ...(edge.timeoutMs === undefined ? {} : { timeoutMs: mapByRequestClass(edge.timeoutMs) }),
  ...(edge.retry === undefined ? {} : { retry: mapByRequestClass(edge.retry, buildRetryValue) }),
  ...(edge.circuitBreaker === undefined
    ? {}
    : { circuitBreaker: buildBreakerValue(edge.circuitBreaker) }),
  ...(edge.fallback === undefined ? {} : { fallback: edge.fallback }),
  ...(edge.label === undefined ? {} : { label: edge.label }),
  ...(edge.notes === undefined ? {} : { notes: edge.notes }),
  ...(edge.provenance === undefined ? {} : { provenance: withSortedKeys(edge.provenance) }),
});

const buildGroupValue = (group: Group): GroupValue => ({
  label: group.label,
  tags: group.tags,
  childIds: group.childIds,
  ...(group.parentId === undefined ? {} : { parentId: group.parentId }),
  ...(group.owners === undefined ? {} : { owners: group.owners }),
});

const buildLayoutHintValue = (hint: LayoutHint): LayoutHint => {
  const { x, y, layer, ...extras } = hint;

  return {
    x: Math.round(x),
    y: Math.round(y),
    ...(layer === undefined ? {} : { layer }),
    ...withSortedKeys(extras),
  };
};

/**
 * One edge's route, with its parts in the order they are read.
 *
 * Coordinates rounded, exactly as `buildLayoutHintValue` rounds a position: a
 * waypoint is a pixel a human dragged to, and sub-pixel precision in a file
 * only ever produces a diff nobody caused.
 *
 * Unlike a layout hint this is NOT a loose object — a route has no
 * renderer-specific extras to carry, so §4.6's ordinary rule applies and an
 * unknown key is dropped like any other.
 */
const toRoundedRoute = (route: EdgeRoute): EdgeRoute => ({
  ...(route.from === undefined ? {} : { from: route.from }),
  ...(route.to === undefined ? {} : { to: route.to }),
  ...(route.waypoints === undefined
    ? {}
    : {
        waypoints: route.waypoints.map((point) => ({
          x: Math.round(point.x),
          y: Math.round(point.y),
        })),
      }),
});

const buildRequestClassValue = (requestClass: RequestClass): RequestClassValue => ({
  label: requestClass.label,
  entryNodeId: requestClass.entryNodeId,
  traffic: requestClass.traffic,
  ...(requestClass.kind === undefined ? {} : { kind: requestClass.kind }),
  ...(requestClass.payloadBytes === undefined ? {} : { payloadBytes: requestClass.payloadBytes }),
  ...(requestClass.color === undefined ? {} : { color: requestClass.color }),
});

const buildProfileValue = (profile: NonNullable<WorkloadInput["profiles"]>[number]) => ({
  label: profile.label,
  rps: profile.rps,
  ...(profile.requestClasses === undefined
    ? {}
    : {
        requestClasses: buildSortedRecord(
          profile.requestClasses.map(({ id, ...rest }) => [id, rest] as const),
        ),
      }),
});

const buildWorkloadSection = (workload: WorkloadInput): WorkloadSection => ({
  rps: workload.rps,
  requestClasses: buildRecordById(workload.requestClasses, buildRequestClassValue),
  ...(workload.profiles === undefined
    ? {}
    : {
        profiles: buildSortedRecord(
          workload.profiles.map((profile) => [profile.id, buildProfileValue(profile)] as const),
        ),
      }),
  ...(workload.provenance === undefined ? {} : { provenance: withSortedKeys(workload.provenance) }),
});

/**
 * A design and the traffic it is pinned to, as one document.
 *
 * The workload is a separate ARGUMENT because it is a separate thing —
 * invariant 4 — and optional because a design with no workload is complete and
 * merely uncheckable, which is what `kzkt check` reports rather than refuses.
 */
export function toDesignDocument(design: Design, workload?: WorkloadInput): DesignDocument {
  const nodes = buildRecordById(design.nodes, buildNodeValue);
  const edges = buildRecordById(design.edges, buildEdgeValue);
  const section = workload === undefined ? undefined : buildWorkloadSection(workload);
  const ignore = buildIgnoreList(design.ignore ?? []).map((entry) =>
    entry.at === undefined ? entry.rule : entry,
  );
  const document: DesignDocument = {
    schema: ignore.length === 0 ? FIRST_SCHEMA_LINE : IGNORE_SCHEMA_LINE,
    ...(design.meta === undefined ? {} : { meta: design.meta }),
    title: design.title,
    ...(design.scenarioId === undefined ? {} : { scenarioId: design.scenarioId }),
    ...(ignore.length === 0 ? {} : { ignore }),
    nodes,
    edges,
    ...(design.groups === undefined
      ? {}
      : { groups: buildRecordById(design.groups, buildGroupValue) }),
    ...(section === undefined ? {} : { workload: section }),
    ...(design.layout === undefined
      ? {}
      : {
          layout: buildSortedRecord(
            Object.entries(design.layout).map(
              ([id, hint]) => [id, buildLayoutHintValue(hint)] as const,
            ),
          ),
        }),
    ...(design.routes === undefined
      ? {}
      : {
          routes: buildSortedRecord(
            Object.entries(design.routes).map(
              ([id, route]) => [id, toRoundedRoute(route)] as const,
            ),
          ),
        }),
  };

  assertFiniteNumbers(document);
  assertNoSecretKeys(document.nodes);
  return document;
}

/** The fields a `Design` has in `meta`; the two a migration wrote stay on the file. */
const buildDesignMeta = (meta: DocumentMeta): NonNullable<Design["meta"]> => {
  const { writtenBy: _writtenBy, migratedFrom: _migratedFrom, ...carried } = meta;
  return carried;
};

/**
 * Moves the text that a node held as the param `notes`, which every component declared until the
 * key became a field of the node. A node that already has `notes` keeps them first. Blank text goes.
 */
const moveParamNotes = (node: NodeInstance): NodeInstance => {
  const paramNotes = node.params?.["notes"];
  if (typeof paramNotes !== "string") return node;

  const { notes: _moved, ...otherParams } = node.params ?? {};
  const { params: _params, ...withoutParams } = node;
  const notes = [node.notes, paramNotes.trim()].filter(Boolean).join("\n\n");
  return {
    ...withoutParams,
    ...(Object.keys(otherParams).length === 0 ? {} : { params: otherParams }),
    ...(notes === "" ? {} : { notes }),
  };
};

/**
 * The design half, with no workload in it — invariant 4, at the one boundary
 * where a file could have smuggled one in.
 */
/** The entry as written, or nothing for one with a key besides `rule` and `at`. */
export const readIgnoreValue = (
  value: NonNullable<DesignDocument["ignore"]>[number],
): IgnoreEntry | undefined => {
  if (typeof value === "string") return { rule: value };
  if (listRefusedKeys(value).length > 0) return undefined;
  const { rule, at } = value;
  return at === undefined ? { rule } : { rule, at };
};

export function fromDesignDocument(document: DesignDocument): Design {
  const ignore = buildIgnoreList(
    (document.ignore ?? []).flatMap((entry) => readIgnoreValue(entry) ?? []),
  );
  return {
    ...(ignore.length === 0 ? {} : { ignore }),
    ...(document.meta === undefined ? {} : { meta: buildDesignMeta(document.meta) }),
    title: document.title,
    nodes: buildElementList(document.nodes, (id, value) => moveParamNotes({ id, ...value })),
    edges: buildElementList(document.edges, (id, value) => ({ id, ...value })),
    ...(document.groups === undefined
      ? {}
      : { groups: buildElementList(document.groups, (id, value) => ({ id, ...value })) }),
    ...(document.layout === undefined ? {} : { layout: document.layout }),
    ...(document.routes === undefined ? {} : { routes: document.routes }),
    ...(document.scenarioId === undefined ? {} : { scenarioId: document.scenarioId }),
  };
}

/** The other half. Absent when the file declares no traffic to run. */
export function toWorkload(document: DesignDocument): WorkloadInput | undefined {
  const section = document.workload;
  if (section === undefined) return undefined;

  const profiles = section.profiles;

  return {
    rps: section.rps,
    requestClasses: buildElementList(section.requestClasses, (id, value) => ({ id, ...value })),
    ...(profiles === undefined
      ? {}
      : {
          profiles: buildElementList(profiles, (id, profile: Profile) => ({
            id,
            label: profile.label,
            rps: profile.rps,
            ...(profile.requestClasses === undefined
              ? {}
              : {
                  requestClasses: buildElementList(
                    profile.requestClasses,
                    (requestClassId, value) => ({
                      id: requestClassId,
                      ...value,
                    }),
                  ),
                }),
          })),
        }),
    ...(section.provenance === undefined ? {} : { provenance: section.provenance }),
  };
}
