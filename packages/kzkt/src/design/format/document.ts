import { NumericValue, Provenance } from "kzkt/primitives";
import { TrafficSegment } from "kzkt/simulation/workload";
import { z } from "zod";

import { Design, Edge, EdgeRoute, Group, LayoutHint, NodeInstance } from "../design";
import { assertFiniteNumbers, assertNoSecretKeys } from "./checks";

import type { RetryPolicy } from "../design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/**
 * `Design` ↔ the shape that goes in a file, and nothing about YAML.
 *
 * The seam is deliberate and it is the one `scripts/build-registry.ts` already
 * argued for: the parsed document is the honest midpoint between text and typed
 * value. This module is the pure half — no `yaml`, no I/O, no clock — and the
 * parser and the emitter sit above it, owning the `yaml` dependency alone.
 *
 * FORMAT is the specification, and where the two disagree the
 * specification is right. Three of its rules live here rather than there:
 *
 * - **Id-bearing arrays become maps keyed by id** (§4.3), which is the single
 *   decision that lets plain `git merge` be mostly-correct on a design.
 * - **Declared keys are written in declaration order and data keys in
 *   code-unit order** (§4.2, §4.4). Explicit construction rather than a spread
 *   of the source, because insertion order IS the emitted order and a spread
 *   would inherit whatever order the caller happened to build.
 * - **A value the format may not carry is refused, naming the path** — a
 *   non-finite number (§4.5) or a param key that names a secret (§4.8). Both
 *   live in `checks.ts`, and the parser runs the same two on the way in.
 *
 * What is NOT here: `-0` normalising to `0`, which §4.5 puts on the write path
 * and which only a text writer can act on — `JSON.stringify(-0)` is already
 * `"0"`, so there is nothing for this layer to do about it.
 *
 * ── One file, two documents ──────────────────────────────────
 *
 * `layout` and `workload` are sections of the design file rather than sidecars
 * beside it, and the invariants they used to be justified by are untouched,
 * because both were always about the MODEL. Invariant 4 says the workload is
 * not part of the `Design`, and it is not: `fromDesignDocument` produces a
 * design with no workload in it and `toWorkload` is a separate door.
 * Invariant 5 says deleting the layout leaves a valid design, and it does: no
 * `layout:` key says exactly what no layout.yaml said. A file is a container,
 * and using a model invariant to justify a file boundary was a category error.
 * Phase 31.5.
 */

/**
 * The FILE's version. The model carries no version tag: `Design` has no `schema` field, because
 * nothing read it and the version that `migrate.ts` walks is this one.
 */
const DESIGN_SCHEMA_LINES = [
  "sdc/design@2",
  "sdc/design@3",
  "sdc/design@4",
  "sdc/design@5",
  "sdc/design@6",
  "sdc/design@7",
] as const;

/** Param keys `@4` introduced, and the reason a document naming one needs it. */
const SERVICE_TIME_KEYS = ["serviceTimeP50Ms", "serviceTimeP99Ms"];

/**
 * The lowest version able to express what this document contains, as code
 * rather than as a rule somebody has to remember.
 *
 * A writer that always stamped `latest` would make every save unreadable to the
 * colleague who had not upgraded, over a field their file does not use. So the
 * version a design declares is a statement about its CONTENT: `@3` says "this
 * document needs `networkMs`", and a design that does not use it keeps saying
 * `@2` forever.
 *
 * That is why this is a function and not a constant, and why it takes the
 * document rather than the design: what a file needs is decided by what is in
 * the file. Each new version adds one clause, tested HIGHEST first — a document
 * that needs `@4` is not asked whether it also needs `@3`.
 */
const getLowestSchemaLine = (document: {
  nodes: Record<string, NodeValue>;
  edges: Record<string, EdgeValue>;
  workload: WorkloadSection | undefined;
}): (typeof DESIGN_SCHEMA_LINES)[number] => {
  const isUsingAnAdditionOfSeven = Object.values(document.edges).some(
    ({ circuitBreaker }) =>
      circuitBreaker !== undefined &&
      (circuitBreaker.errorRateThreshold === undefined || circuitBreaker.openMs === undefined),
  );
  if (isUsingAnAdditionOfSeven) return "sdc/design@7";

  const nodes = Object.values(document.nodes);
  const isAssumed = (provenance: Provenance | undefined): boolean =>
    Object.values(provenance ?? {}).some((entry) => entry.source === "assumed");
  const isUsingAnAdditionOfSix =
    document.workload?.provenance !== undefined ||
    nodes.some((node) => node.observed !== undefined || isAssumed(node.provenance)) ||
    Object.values(document.edges).some((edge) => isAssumed(edge.provenance));
  if (isUsingAnAdditionOfSix) return "sdc/design@6";

  if (nodes.some((node) => node.autoscale !== undefined)) {
    return "sdc/design@5";
  }

  /*
   * `@4` renamed a param key rather than adding a field, so what it looks for
   * is a NAME in an open map — `params` is keyed by registry references (§5.3)
   * and the format does not enumerate them. A design that states no service
   * time is untouched by the rename and keeps whatever version it had.
   */
  const isNamingTheTail = nodes.some((node) =>
    SERVICE_TIME_KEYS.some(
      (key) => node.params?.[key] !== undefined || node.provenance?.[key] !== undefined,
    ),
  );
  if (isNamingTheTail) return "sdc/design@4";

  return Object.values(document.edges).some((edge) => edge.networkMs !== undefined)
    ? "sdc/design@3"
    : "sdc/design@2";
};

/** An element's value once its `id` has become the key it is filed under. */
const NodeValue = NodeInstance.omit({ id: true });
const EdgeValue = Edge.omit({ id: true });
// `owners` reaches the file with the next schema line. An older reader drops an unknown key, so
// a file at today's line that carried it would lose it in silence (FORMAT.md §4.6).
const GroupValue = Group.omit({ id: true, owners: true });
const SegmentValue = TrafficSegment.omit({ id: true });
const ProfileSegmentValue = SegmentValue.partial();

/**
 * The workload, as a section rather than a file. No `schema` line of its own —
 * the file has one, and §8.3's independent versioning went with the sidecars.
 */
const WorkloadSection = z.object({
  rps: NumericValue,
  requestClasses: z.record(z.string(), SegmentValue),
  profiles: z
    .record(
      z.string(),
      z.object({
        label: z.string(),
        rps: NumericValue,
        requestClasses: z.record(z.string(), ProfileSegmentValue).optional(),
      }),
    )
    .optional(),
  provenance: Provenance.optional(),
});
type WorkloadSection = z.infer<typeof WorkloadSection>;

/**
 * `Design`'s `meta`, plus the two fields that describe the file and not the
 * design (§5.2).
 *
 * They live on the FILE rather than on the document, and so do not survive
 * `fromDesignDocument`: a design loaded, edited and saved is a fresh write of
 * current content, and "the file this came from had been migrated" is history
 * about a file that no longer exists in that form. Carrying them into `Design`
 * would put file provenance in the in-memory type for the sake of a sentence
 * nothing reads.
 */
const DocumentMeta = Design.shape.meta.unwrap().extend({
  writtenBy: z.string().optional(),
  migratedFrom: z.string().optional(),
});
type DocumentMeta = z.infer<typeof DocumentMeta>;

/**
 * Derived from `Design` rather than restated, so a field added to the type
 * cannot be silently absent from the file: a new REQUIRED field stops
 * `toDesignDocument` compiling until it is given a position in the order.
 *
 * `id` is not omitted here because `Design` no longer has one — a design is
 * identified by where it lives (§3).
 *
 * **`layout` and `routes` are last, and that is the key order the emitter
 * writes.** They are the generated half of the file: a reader scanning a diff
 * should reach the end of what somebody designed before the coordinates start,
 * and a rearranged board should not push a semantic hunk down the page.
 * `routes` follows `layout` because a route is read against the positions it
 * was pinned between.
 */
export const DesignDocument = Design.omit({
  nodes: true,
  edges: true,
  groups: true,
  layout: true,
  routes: true,
}).extend({
  schema: z.enum(DESIGN_SCHEMA_LINES),
  meta: DocumentMeta.optional(),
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
type SegmentValue = z.infer<typeof SegmentValue>;
type ProfileSegmentValue = z.infer<typeof ProfileSegmentValue>;
type Profile = NonNullable<WorkloadSection["profiles"]>[string];

/** A value that is uniform across traffic segments, or stated per segment. */
type PerSegment<T> = { byRequestClass: Record<string, T>; default?: T | undefined };
type Segmented<T> = T | PerSegment<T>;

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

const isPerSegment = <T>(value: Segmented<T>): value is PerSegment<T> =>
  typeof value === "object" && value !== null && "byRequestClass" in value;

const mapByRequestClass = <T>(
  value: Segmented<T>,
  inner: (each: T) => T = (each) => each,
): Segmented<T> => {
  if (!isPerSegment(value)) return inner(value);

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
  ...(edge.provenance === undefined ? {} : { provenance: withSortedKeys(edge.provenance) }),
});

const buildGroupValue = (group: Group): GroupValue => ({
  label: group.label,
  tags: group.tags,
  childIds: group.childIds,
  ...(group.parentId === undefined ? {} : { parentId: group.parentId }),
});

/**
 * `x`, `y`, `layer`, then whatever the renderer added.
 *
 * **`x` and `y` are rounded, and `layer` is not.** A coordinate is a position
 * on a board whose grid is 48 units across, so a fraction of a unit is noise
 * that churns the diff and reads as a number nobody chose — and the board
 * snaps, so a rounded value is what a drag produces anyway. Rounding here is
 * the net under that: an imported design, or a hand-edited file, gets integers
 * without the board having to have been the thing that placed them.
 *
 * `layer` is a paint order, where a fraction is the entire signal rather than
 * noise — `layer: 1.5` is somebody putting a node between two others, and
 * rounding it would silently restack their board. Nothing this codebase writes
 * produces one, which is exactly why the rule has to be stated: the value of a
 * fractional layer is that a hand-edited file may have one.
 *
 * The one mapping in this format that keeps unknown keys instead of dropping
 * them (§6): `LayoutHint` is a loose object because renderer-specific extras
 * are its stated purpose, and nothing in this section is semantic — delete it
 * whole and the design still simulates.
 */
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

const buildRequestClassValue = (segment: TrafficSegment): SegmentValue => ({
  label: segment.label,
  entryNodeId: segment.entryNodeId,
  traffic: segment.traffic,
  ...(segment.kind === undefined ? {} : { kind: segment.kind }),
  ...(segment.payloadBytes === undefined ? {} : { payloadBytes: segment.payloadBytes }),
  ...(segment.color === undefined ? {} : { color: segment.color }),
});

/**
 * An override has to name what it overrides, and the TYPE says so now.
 *
 * This carried a refusal — `WorkloadInput` made `id` optional on a profile's
 * segments, so a writer could be handed an override naming no segment, and
 * there is no key to file that under. Phase 19 filed it for its gate rather
 * than editing the schema mid-phase; the gate decided on 2026-08-25 that the
 * schema was the wrong shape, `id` became required, and the throw became
 * unreachable. Phase 19.
 */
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
  const document: DesignDocument = {
    schema: getLowestSchemaLine({ nodes, edges, workload: section }),
    ...(design.meta === undefined ? {} : { meta: design.meta }),
    title: design.title,
    ...(design.scenarioId === undefined ? {} : { scenarioId: design.scenarioId }),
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

/** The four fields a `Design` has; the two a migration wrote stay on the file. */
const buildDesignMeta = (meta: DocumentMeta): NonNullable<Design["meta"]> => {
  const { writtenBy: _writtenBy, migratedFrom: _migratedFrom, ...carried } = meta;
  return carried;
};

/**
 * The design half, with no workload in it — invariant 4, at the one boundary
 * where a file could have smuggled one in.
 */
export function fromDesignDocument(document: DesignDocument): Design {
  return {
    ...(document.meta === undefined ? {} : { meta: buildDesignMeta(document.meta) }),
    title: document.title,
    nodes: buildElementList(document.nodes, (id, value) => ({ id, ...value })),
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
                  requestClasses: buildElementList(profile.requestClasses, (segmentId, value) => ({
                    id: segmentId,
                    ...value,
                  })),
                }),
          })),
        }),
    ...(section.provenance === undefined ? {} : { provenance: section.provenance }),
  };
}
