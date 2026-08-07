import { z } from "zod";

/**
 * The OTLP trace JSON subset this importer reads, and nothing past it.
 *
 * Not an OTLP client — no gRPC, no protobuf, no collector connection. JSON
 * only, and only the fields the rest of the pipeline actually consumes:
 * enough to place a service, tell two services apart, and connect them.
 * Zod strips unknown keys by default, so a real export carrying span events,
 * links, and a dozen attributes this schema never names still parses — it
 * just contributes nothing beyond what is declared here.
 *
 * `docs/MILESTONE-10.md`'s gate table: raw OTLP trace JSON, not the OTel
 * Collector's `servicegraph` connector metrics — the format closer to "the
 * thing most people already have" from any backend (Jaeger, Tempo, a
 * Collector's `file` exporter), the same reasoning Phase 8 chose Kubernetes
 * manifests over Terraform with.
 */

const OtelAttribute = z.object({
  key: z.string(),
  /**
   * `AnyValue`'s JSON mapping is a oneof — `stringValue`, `intValue`,
   * `boolValue`, and others this pipeline has no use for. Every attribute
   * this importer reads (`service.name`, `db.system`, `messaging.system`,
   * the names identifying what they target) is a string by OTel's own
   * semantic conventions, so this schema only ever looks for `stringValue`
   * and silently has nothing for an attribute shaped any other way — the
   * same posture `manifest.ts` takes toward a field it does not name.
   */
  value: z.looseObject({ stringValue: z.string().optional() }),
});

const OtelRawSpan = z.object({
  spanId: z.string(),
  /**
   * Empty string, not absent, is how a root span's parent renders in OTLP
   * JSON — proto3 serializes an empty `bytes` field as `""` rather than
   * omitting the key. Normalized to `undefined` in `parseTraces` below, so
   * nothing downstream has to know OTLP's own encoding convention to ask
   * "does this span have a parent."
   */
  parentSpanId: z.string().optional(),
  attributes: z.array(OtelAttribute).optional(),
});

const OtelScopeSpans = z.object({
  spans: z.array(OtelRawSpan).optional(),
});

const OtelResource = z.object({
  attributes: z.array(OtelAttribute).optional(),
});

const OtelResourceSpans = z.object({
  resource: OtelResource.optional(),
  scopeSpans: z.array(OtelScopeSpans).optional(),
});

/** One `ExportTraceServiceRequest` — OTLP's own top-level trace export shape. */
const OtelTraceExport = z.object({
  resourceSpans: z.array(OtelResourceSpans).optional(),
});

const SERVICE_NAME_ATTRIBUTE = "service.name";

/**
 * A span, flattened out of OTLP's resource/scope nesting and tagged with the
 * one fact every later step needs first: which service it belongs to.
 *
 * `attributes` is pre-resolved to a plain string map rather than carried as
 * the original `{key, value}[]` — every lookup this pipeline ever does
 * (`db.system`, `messaging.system`, `server.address`, …) is "does this key
 * hold a string," and resolving that once here is simpler than every later
 * step re-deriving it from the wire shape.
 */
export interface OtelSpan {
  spanId: string;
  parentSpanId: string | undefined;
  serviceName: string;
  attributes: Record<string, string>;
}

const stringAttributes = (
  attributes: readonly z.infer<typeof OtelAttribute>[] | undefined,
): Record<string, string> => {
  const result: Record<string, string> = {};
  (attributes ?? []).forEach((attribute) => {
    if (attribute.value.stringValue !== undefined)
      result[attribute.key] = attribute.value.stringValue;
  });
  return result;
};

const tryParseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/**
 * One JSON document, or several newline-delimited ones — the shape a
 * Collector's `file` exporter actually writes, one `ExportTraceServiceRequest`
 * per line, rather than one JSON array wrapping them.
 *
 * The whole text is tried as a single document first, so a normal
 * pretty-printed export (multi-line, indented) is read as the one object it
 * is rather than shredded by a line split before it ever reaches
 * `JSON.parse` — every line of an indented object fails to parse alone.
 * Falling through to a per-line split only when that whole-text parse fails
 * is what makes NDJSON and a single pretty-printed export both readable
 * without knowing up front which one was pasted.
 */
const parseJsonBatches = (text: string): unknown[] => {
  const whole = tryParseJson(text);
  if (whole !== undefined) return [whole];

  return text.split("\n").flatMap((line) => {
    const trimmed = line.trim();
    if (!trimmed) return [];
    const parsed = tryParseJson(trimmed);
    return parsed !== undefined ? [parsed] : [];
  });
};

/**
 * Every span across a trace export, in document order, each tagged with its
 * resource's `service.name`.
 *
 * A `resourceSpans` entry whose resource carries no `service.name` — an
 * incomplete or non-service resource, not a span this pipeline can place
 * anywhere — is silently absent from the result, the same posture
 * `parseManifests` takes toward a YAML document that isn't one of the four
 * kinds it reads: nothing here ever claimed to place an anonymous resource on
 * the board, so there is nothing nameable to report as skipped. A span
 * naming a real `db.system`/`messaging.system` this pipeline doesn't
 * recognize is a different, reportable case — that happens a step later,
 * once there is a component table to fail against.
 *
 * Never throws. A trace export is untrusted, user-supplied input arriving at
 * runtime with no build-time gate ahead of it, so the failure mode is "parse
 * what can be read," not "reject the whole upload over one malformed batch."
 */
export function parseTraces(traceJsonText: string): OtelSpan[] {
  return parseJsonBatches(traceJsonText).flatMap((value) => {
    const result = OtelTraceExport.safeParse(value);
    if (!result.success) return [];

    return (result.data.resourceSpans ?? []).flatMap((resourceSpans) => {
      const serviceName = stringAttributes(resourceSpans.resource?.attributes)[
        SERVICE_NAME_ATTRIBUTE
      ];
      if (!serviceName) return [];

      return (resourceSpans.scopeSpans ?? []).flatMap((scopeSpans) =>
        (scopeSpans.spans ?? []).map((span): OtelSpan => ({
          spanId: span.spanId,
          parentSpanId: span.parentSpanId || undefined,
          serviceName,
          attributes: stringAttributes(span.attributes),
        })),
      );
    });
  });
}
