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

/**
 * Nanoseconds since the epoch, as proto3's JSON mapping writes a `fixed64`:
 * a decimal STRING, because the value does not survive a JSON number. Some
 * exporters emit a number anyway, so both are read and neither is trusted to
 * be a safe integer — see `toNanoseconds`.
 */
const OtelTimestamp = z.union([z.string(), z.number()]).optional();

const OtelRawSpan = z.object({
  spanId: z.string(),
  /**
   * A root span's parent renders as `""`, not as an absent key: proto3
   * serialises an empty `bytes` field rather than omitting it. Normalised to
   * `undefined` in `parseTraces`, so nothing downstream needs to know that.
   */
  parentSpanId: z.string().optional(),
  startTimeUnixNano: OtelTimestamp,
  endTimeUnixNano: OtelTimestamp,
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
  /**
   * How long this span took, in milliseconds, when the export said.
   *
   * **Absent is a real answer**, not a gap to fill: a span carrying no
   * timestamps, or a pair that does not go forwards, has no duration to
   * report, and `timing.ts` counts only what it was actually told. Every
   * OTLP exporter writes these — they are required fields — but this parser
   * reads untrusted text and refuses to invent a number for one that did not.
   */
  durationMs: number | undefined;
}

/**
 * A timestamp as an exact integer, or nothing.
 *
 * `BigInt` rather than `Number`, and the reason is arithmetic rather than
 * taste: nanoseconds since the epoch are around 1.7e18, and a double holds
 * integers exactly only to 9e15. Converting each end to a double first would
 * quantise both to about 256ns before the subtraction — small against a
 * millisecond, and the sort of small that is invisible until somebody traces
 * something fast. The difference is taken in integers and converted after.
 */
const toNanoseconds = (value: string | number | undefined): bigint | undefined => {
  if (value === undefined) return undefined;

  try {
    return BigInt(value);
  } catch {
    // A non-integer string, or a float from an exporter that should not have
    // sent one. Neither is a timestamp this can use.
    return undefined;
  }
};

const NANOSECONDS_PER_MS = 1_000_000n;

/** Forward-going pairs only: a negative duration is a clock, not a span. */
const toDurationMs = (span: z.infer<typeof OtelRawSpan>): number | undefined => {
  const start = toNanoseconds(span.startTimeUnixNano);
  const end = toNanoseconds(span.endTimeUnixNano);
  if (start === undefined || end === undefined || end < start) return undefined;

  // Scaled to milliseconds as a rational rather than truncated, so a
  // sub-millisecond span reads as the fraction it is rather than as zero.
  return Number(end - start) / Number(NANOSECONDS_PER_MS);
};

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
          durationMs: toDurationMs(span),
        })),
      );
    });
  });
}
