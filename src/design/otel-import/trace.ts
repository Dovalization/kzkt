import { z } from "zod";

/**
 * The OTLP trace JSON subset this importer reads, and nothing past it — not an
 * OTLP client, no gRPC, no protobuf, no collector connection. Zod strips
 * unknown keys, so a real export carrying span events, links and a dozen other
 * attributes parses and contributes nothing beyond what is declared here.
 *
 * Raw trace JSON rather than the Collector's `servicegraph` metrics, because it
 * is what people already have from any backend (`docs/MILESTONE-10.md`).
 */

const OtelAttribute = z.object({
  key: z.string(),
  /**
   * `AnyValue`'s JSON mapping is a oneof — `stringValue`, `intValue`,
   * `boolValue` and others. Every attribute this importer reads is a string by
   * OTel's own conventions, so anything shaped otherwise is silently nothing.
   */
  value: z.looseObject({ stringValue: z.string().optional() }),
});

const OtelRawSpan = z.object({
  spanId: z.string(),
  /**
   * A root span's parent renders as `""`, not as an absent key: proto3
   * serialises an empty `bytes` field rather than omitting it. Normalised to
   * `undefined` in `parseTraces`, so nothing downstream needs to know that.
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
 * A span flattened out of OTLP's resource/scope nesting and tagged with the
 * fact every later step needs first: which service it belongs to. `attributes`
 * is pre-resolved to a string map rather than carried as the wire's
 * `{key, value}[]`, since every lookup here asks the same question of it.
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
 * One JSON document, or several newline-delimited ones — what a Collector's
 * `file` exporter writes, one request per line rather than a JSON array.
 *
 * The whole text is tried FIRST, because every line of a pretty-printed export
 * fails to parse alone; falling through to a per-line split only when that
 * fails is what reads both without knowing which was pasted.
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
 * resource's `service.name`. A resource carrying no `service.name` is silently
 * absent rather than reported: nothing here claimed to place an anonymous
 * resource, so there is nothing nameable to skip.
 *
 * Never throws. A trace export is untrusted input arriving at runtime with no
 * build-time gate, so the failure mode is "parse what can be read" rather than
 * rejecting a whole upload over one malformed batch.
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
