import { z } from "zod";

import { NumericValue } from "@/shared/lib/primitives";
import { TrafficSegment } from "@/simulation/workload";

import { Design, Edge, Group, LayoutHint, NodeInstance } from "../design";
import { FormatError } from "./errors";

import type { RetryPolicy } from "../design";
import type { WorkloadSpec } from "@/simulation/workload";

/**
 * `Design` ↔ the shape that goes in a file, and nothing about YAML.
 *
 * The seam is deliberate and it is the one `scripts/build-registry.ts` already
 * argued for: the parsed document is the honest midpoint between text and typed
 * value. This module is the pure half — no `yaml`, no I/O, no clock — and the
 * half that gets extracted into the Apache-licensed package at Phase 22. The
 * parser and the emitter sit above it, and own the `yaml` dependency alone.
 *
 * `docs/FORMAT.md` is the specification, and where the two disagree the
 * specification is right. Three of its rules live here rather than there:
 *
 * - **Id-bearing arrays become maps keyed by id** (§4.3), which is the single
 *   decision that lets plain `git merge` be mostly-correct on a design.
 * - **Declared keys are written in declaration order and data keys in
 *   code-unit order** (§4.2, §4.4). Explicit construction rather than a spread
 *   of the source, because insertion order IS the emitted order and a spread
 *   would inherit whatever order the caller happened to build.
 * - **Non-finite numbers are refused, naming the path** (§4.5). Only on the way
 *   out: `z.number()` already refuses `NaN` and both infinities on the way in,
 *   and the issue it raises carries the path.
 *
 * What is NOT here: `-0` normalising to `0`, which §4.5 puts on the write path
 * and which only a text writer can act on — `JSON.stringify(-0)` is already
 * `"0"`, so there is nothing for this layer to do about it.
 */

export const DESIGN_FILE = "design.yaml";
export const LAYOUT_FILE = "layout.yaml";
export const WORKLOAD_FILE = "workload.yaml";

/** An element's value once its `id` has become the key it is filed under. */
const NodeValue = NodeInstance.omit({ id: true });
const EdgeValue = Edge.omit({ id: true });
const GroupValue = Group.omit({ id: true });
const SegmentValue = TrafficSegment.omit({ id: true });
const ProfileSegmentValue = SegmentValue.partial();

/**
 * `Design`'s `meta`, plus the two fields a migration writes and nothing else
 * does (§5.2).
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
 */
export const DesignDocument = Design.omit({
  nodes: true,
  edges: true,
  groups: true,
  layout: true,
}).extend({
  meta: DocumentMeta.optional(),
  nodes: z.record(z.string(), NodeValue),
  edges: z.record(z.string(), EdgeValue),
  groups: z.record(z.string(), GroupValue).optional(),
});
export type DesignDocument = z.infer<typeof DesignDocument>;

export const LayoutDocument = z.object({
  schema: z.literal("sdc/layout@1"),
  nodes: z.record(z.string(), LayoutHint),
});
export type LayoutDocument = z.infer<typeof LayoutDocument>;

export const WorkloadDocument = z.object({
  schema: z.literal("sdc/workload@1"),
  rps: NumericValue,
  segments: z.record(z.string(), SegmentValue),
  profiles: z
    .record(
      z.string(),
      z.object({
        label: z.string(),
        rps: NumericValue,
        segments: z.record(z.string(), ProfileSegmentValue).optional(),
      }),
    )
    .optional(),
});
export type WorkloadDocument = z.infer<typeof WorkloadDocument>;

type NodeValue = z.infer<typeof NodeValue>;
type EdgeValue = z.infer<typeof EdgeValue>;
type GroupValue = z.infer<typeof GroupValue>;
type SegmentValue = z.infer<typeof SegmentValue>;
type ProfileSegmentValue = z.infer<typeof ProfileSegmentValue>;
type Profile = NonNullable<WorkloadDocument["profiles"]>[string];

/** A value that is uniform across traffic segments, or stated per segment. */
type PerSegment<T> = { bySegment: Record<string, T>; default?: T | undefined };
type Segmented<T> = T | PerSegment<T>;

// ── Ordering ──

/**
 * Code units, not `localeCompare`.
 *
 * `canonical-form.ts` sorts with `localeCompare` and is right to — it compares
 * within one process. A file is read by another implementation in another
 * runtime, and a locale-sensitive collation is the classic way two conforming
 * writers produce different bytes for the same document. `docs/FORMAT.md` §4.4.
 */
const byCodeUnit = (left: string, right: string): number => {
  if (left < right) return -1;
  return left > right ? 1 : 0;
};

const keyed = <V>(entries: readonly (readonly [string, V])[]): Record<string, V> =>
  Object.fromEntries([...entries].sort(([left], [right]) => byCodeUnit(left, right)));

const keyedById = <T extends { id: string }, V>(
  elements: readonly T[],
  toValue: (element: T) => V,
): Record<string, V> => keyed(elements.map((element) => [element.id, toValue(element)] as const));

const sortedByKey = <V>(map: Record<string, V>): Record<string, V> => keyed(Object.entries(map));

const listedById = <V, T>(map: Record<string, V>, toElement: (id: string, value: V) => T): T[] =>
  Object.entries(map).map(([id, value]) => toElement(id, value));

// ── Values, each written in its declared order ──

const isPerSegment = <T>(value: Segmented<T>): value is PerSegment<T> =>
  typeof value === "object" && value !== null && "bySegment" in value;

const perSegment = <T>(
  value: Segmented<T>,
  inner: (each: T) => T = (each) => each,
): Segmented<T> => {
  if (!isPerSegment(value)) return inner(value);

  return {
    bySegment: keyed(
      Object.entries(value.bySegment).map(([id, each]) => [id, inner(each)] as const),
    ),
    ...(value.default === undefined ? {} : { default: inner(value.default) }),
  };
};

const endpoint = (end: Edge["from"]): Edge["from"] => ({
  node: end.node,
  ...(end.port === undefined ? {} : { port: end.port }),
});

const retryValue = (retry: RetryPolicy): RetryPolicy => ({
  attempts: retry.attempts,
  ...(retry.backoff === undefined ? {} : { backoff: retry.backoff }),
  ...(retry.jitter === undefined ? {} : { jitter: retry.jitter }),
  ...(retry.budget === undefined ? {} : { budget: retry.budget }),
});

const breakerValue = (breaker: NonNullable<Edge["circuitBreaker"]>): Edge["circuitBreaker"] => ({
  errorThreshold: breaker.errorThreshold,
  openMs: breaker.openMs,
  ...(breaker.halfOpenProbes === undefined ? {} : { halfOpenProbes: breaker.halfOpenProbes }),
  ...(breaker.openFraction === undefined ? {} : { openFraction: breaker.openFraction }),
});

const nodeValue = (node: NodeInstance): NodeValue => ({
  component: node.component,
  ...(node.label === undefined ? {} : { label: node.label }),
  replicas: node.replicas,
  ...(node.params === undefined ? {} : { params: sortedByKey(node.params) }),
  ...(node.provenance === undefined ? {} : { provenance: sortedByKey(node.provenance) }),
  ...(node.owners === undefined ? {} : { owners: node.owners }),
});

const edgeValue = (edge: Edge): EdgeValue => ({
  from: endpoint(edge.from),
  to: endpoint(edge.to),
  mode: edge.mode,
  ...(edge.awaited === undefined ? {} : { awaited: edge.awaited }),
  ...(edge.carries === undefined ? {} : { carries: edge.carries }),
  fanout: perSegment(edge.fanout),
  ...(edge.share === undefined ? {} : { share: perSegment(edge.share) }),
  ...(edge.timeoutMs === undefined ? {} : { timeoutMs: perSegment(edge.timeoutMs) }),
  ...(edge.retry === undefined ? {} : { retry: perSegment(edge.retry, retryValue) }),
  ...(edge.circuitBreaker === undefined
    ? {}
    : { circuitBreaker: breakerValue(edge.circuitBreaker) }),
  ...(edge.fallback === undefined ? {} : { fallback: edge.fallback }),
  ...(edge.label === undefined ? {} : { label: edge.label }),
  ...(edge.provenance === undefined ? {} : { provenance: sortedByKey(edge.provenance) }),
});

const groupValue = (group: Group): GroupValue => ({
  label: group.label,
  tags: group.tags,
  children: group.children,
  ...(group.parent === undefined ? {} : { parent: group.parent }),
});

/**
 * `x`, `y`, `layer`, then whatever the renderer added.
 *
 * The one mapping in this format that keeps unknown keys instead of dropping
 * them (§6): `LayoutHint` is a loose object because renderer-specific extras
 * are its stated purpose, and nothing in this file is semantic — delete it
 * whole and the design still simulates.
 */
const layoutHintValue = (hint: LayoutHint): LayoutHint => {
  const { x, y, layer, ...extras } = hint;

  return {
    x,
    y,
    ...(layer === undefined ? {} : { layer }),
    ...sortedByKey(extras),
  };
};

const segmentValue = (segment: TrafficSegment): SegmentValue => ({
  label: segment.label,
  source: segment.source,
  rate: segment.rate,
  ...(segment.kind === undefined ? {} : { kind: segment.kind }),
  ...(segment.payloadBytes === undefined ? {} : { payloadBytes: segment.payloadBytes }),
  ...(segment.color === undefined ? {} : { color: segment.color }),
});

/**
 * An override has to name what it overrides.
 *
 * `WorkloadSpec` types a profile's segments as `TrafficSegment.partial()`,
 * which makes `id` optional — and an override with no id names nothing, so
 * there is no key to file it under. Refused rather than invented, and filed as
 * a finding for the Phase 19 gate rather than fixed here: the milestone rules
 * out schema edits taken mid-phase.
 */
const profileValue = (
  profileId: string,
  profile: NonNullable<WorkloadSpec["profiles"]>[number],
) => ({
  label: profile.label,
  rps: profile.rps,
  ...(profile.segments === undefined
    ? {}
    : {
        segments: keyed(
          profile.segments.map((segment, index) => {
            if (segment.id === undefined) {
              throw new FormatError(
                WORKLOAD_FILE,
                `profiles.${profileId}.segments[${index}]`,
                "a profile's segment override states no `id`, so it names nothing to override",
              );
            }
            const { id: _id, ...rest } = segment;
            return [segment.id, rest] as const;
          }),
        ),
      }),
});

// ── Refusals ──

/**
 * Every number in a document, checked once on the way out.
 *
 * A walk rather than a check at each of the thirty positions a number can
 * occupy, because `params` is an open record and no per-field check would ever
 * reach it. `canonicalDesignForm` refuses the same values for the same reason —
 * a form that silently differs is worse than one that refuses.
 *
 * Exported because the parser runs it too, BEFORE Zod: YAML spells `.inf` and
 * `.nan`, so a file can carry one, and Zod's own refusal reports "expected
 * number, received number" — a true sentence that tells a reader nothing. One
 * walk in both directions is also what makes `docs/FORMAT.md` §4.5's "at parse
 * and at write" one mechanism rather than two that can disagree.
 */
export const refuseNonFiniteNumbers = (value: unknown, file: string, path = ""): void => {
  if (typeof value === "number") {
    if (Number.isFinite(value)) return;
    throw new FormatError(file, path, `${String(value)} is not a finite number`);
  }

  if (Array.isArray(value)) {
    value.forEach((each, index) => refuseNonFiniteNumbers(each, file, `${path}[${index}]`));
    return;
  }

  if (value !== null && typeof value === "object") {
    Object.entries(value).forEach(([key, each]) =>
      refuseNonFiniteNumbers(each, file, path === "" ? key : `${path}.${key}`),
    );
  }
};

export function toDesignDocument(design: Design): DesignDocument {
  const document: DesignDocument = {
    schema: "sdc/design@1",
    ...(design.meta === undefined ? {} : { meta: design.meta }),
    title: design.title,
    ...(design.scenarioId === undefined ? {} : { scenarioId: design.scenarioId }),
    nodes: keyedById(design.nodes, nodeValue),
    edges: keyedById(design.edges, edgeValue),
    ...(design.groups === undefined ? {} : { groups: keyedById(design.groups, groupValue) }),
  };

  refuseNonFiniteNumbers(document, DESIGN_FILE);
  return document;
}

/**
 * Absent when the design has no `layout` at all, which is what makes the file
 * optional rather than empty — invariant 5 as a file you can not-have.
 */
export function toLayoutDocument(design: Design): LayoutDocument | undefined {
  if (design.layout === undefined) return undefined;

  const document: LayoutDocument = {
    schema: "sdc/layout@1",
    nodes: keyed(
      Object.entries(design.layout).map(([id, hint]) => [id, layoutHintValue(hint)] as const),
    ),
  };

  refuseNonFiniteNumbers(document, LAYOUT_FILE);
  return document;
}

export function toWorkloadDocument(workload: WorkloadSpec): WorkloadDocument {
  const document: WorkloadDocument = {
    schema: "sdc/workload@1",
    rps: workload.rps,
    segments: keyedById(workload.segments, segmentValue),
    ...(workload.profiles === undefined
      ? {}
      : {
          profiles: keyed(
            workload.profiles.map(
              (profile) => [profile.id, profileValue(profile.id, profile)] as const,
            ),
          ),
        }),
  };

  refuseNonFiniteNumbers(document, WORKLOAD_FILE);
  return document;
}

/** The four fields a `Design` has; the two a migration wrote stay on the file. */
const designMeta = (meta: DocumentMeta): NonNullable<Design["meta"]> => {
  const { writtenBy: _writtenBy, migratedFrom: _migratedFrom, ...carried } = meta;
  return carried;
};

/**
 * The layout document is a separate argument because it is a separate FILE —
 * a design directory may not have one, and a design without one is complete.
 */
export function fromDesignDocument(
  document: DesignDocument,
  layout?: LayoutDocument | undefined,
): Design {
  return {
    schema: "sdc/design@1",
    ...(document.meta === undefined ? {} : { meta: designMeta(document.meta) }),
    title: document.title,
    nodes: listedById(document.nodes, (id, value) => ({ id, ...value })),
    edges: listedById(document.edges, (id, value) => ({ id, ...value })),
    ...(document.groups === undefined
      ? {}
      : { groups: listedById(document.groups, (id, value) => ({ id, ...value })) }),
    ...(layout === undefined ? {} : { layout: layout.nodes }),
    ...(document.scenarioId === undefined ? {} : { scenarioId: document.scenarioId }),
  };
}

export function fromWorkloadDocument(document: WorkloadDocument): WorkloadSpec {
  const profiles = document.profiles;

  return {
    rps: document.rps,
    segments: listedById(document.segments, (id, value) => ({ id, ...value })),
    ...(profiles === undefined
      ? {}
      : {
          profiles: listedById(profiles, (id, profile: Profile) => ({
            id,
            label: profile.label,
            rps: profile.rps,
            ...(profile.segments === undefined
              ? {}
              : {
                  segments: listedById(profile.segments, (segmentId, value) => ({
                    id: segmentId,
                    ...value,
                  })),
                }),
          })),
        }),
  };
}
