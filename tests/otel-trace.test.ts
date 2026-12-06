import { parseTraces, readTraces } from "kzkt/design/otel-import/trace";
import { describe, expect, it } from "vitest";

/**
 * Trace reading, Phase 10 step 0. A trace export is untrusted, user-supplied
 * text arriving at runtime with no build-time gate ahead of it — the property
 * under test throughout, the same as `kubernetes-manifest.test.ts`'s for
 * Phase 8, is that `parseTraces` never throws and always returns whatever it
 * could recognize, rather than failing the whole upload over one bad or
 * unplaceable span.
 */

const traceExport = (resourceSpans: unknown[]): string => JSON.stringify({ resourceSpans });

const resource = (serviceName: string, spans: unknown[]) => ({
  resource: { attributes: [{ key: "service.name", value: { stringValue: serviceName } }] },
  scopeSpans: [{ spans }],
});

const CHECKOUT_CALLS_INVENTORY = traceExport([
  resource("checkout", [{ spanId: "aaaa", name: "POST /checkout" }]),
  resource("inventory", [
    { spanId: "bbbb", parentSpanId: "aaaa", name: "GET /stock" },
    {
      spanId: "cccc",
      parentSpanId: "bbbb",
      name: "SELECT",
      attributes: [{ key: "db.system", value: { stringValue: "postgresql" } }],
    },
  ]),
]);

describe("parseTraces", () => {
  it("tags every span with its resource's service.name", () => {
    const spans = parseTraces(CHECKOUT_CALLS_INVENTORY);

    expect(spans.map((span) => span.serviceName)).toEqual(["checkout", "inventory", "inventory"]);
  });

  it("normalizes a root span's empty parentSpanId to undefined", () => {
    const [root] = parseTraces(CHECKOUT_CALLS_INVENTORY);

    expect(root?.parentSpanId).toBeUndefined();
  });

  it("keeps a real parentSpanId as the span it names", () => {
    const spans = parseTraces(CHECKOUT_CALLS_INVENTORY);
    const child = spans.find((span) => span.spanId === "bbbb");

    expect(child?.parentSpanId).toBe("aaaa");
  });

  it("resolves a span's string attributes onto it", () => {
    const spans = parseTraces(CHECKOUT_CALLS_INVENTORY);
    const dbCall = spans.find((span) => span.spanId === "cccc");

    expect(dbCall?.attributes["db.system"]).toBe("postgresql");
  });

  it("has nothing for an attribute value that isn't a string", () => {
    const withIntValue = traceExport([
      resource("checkout", [
        {
          spanId: "aaaa",
          attributes: [{ key: "http.status_code", value: { intValue: "200" } }],
        },
      ]),
    ]);

    expect(parseTraces(withIntValue)[0]?.attributes["http.status_code"]).toBeUndefined();
  });

  it("silently omits a resource with no service.name at all", () => {
    // Not a reportable skip — nothing here ever claimed to place an anonymous
    // resource on the board. An unrecognized db.system/messaging.system value
    // is the reportable case, and that happens a step later.
    const anonymous = traceExport([
      { resource: { attributes: [] }, scopeSpans: [{ spans: [{ spanId: "aaaa" }] }] },
    ]);

    expect(parseTraces(anonymous)).toEqual([]);
  });

  it("reads several resourceSpans entries in one export", () => {
    const spans = parseTraces(CHECKOUT_CALLS_INVENTORY);

    expect(spans).toHaveLength(3);
  });

  it("reads newline-delimited exports, one ExportTraceServiceRequest per line", () => {
    const ndjson = [
      traceExport([resource("checkout", [{ spanId: "aaaa" }])]),
      traceExport([resource("inventory", [{ spanId: "bbbb", parentSpanId: "aaaa" }])]),
    ].join("\n");

    expect(parseTraces(ndjson).map((span) => span.serviceName)).toEqual(["checkout", "inventory"]);
  });

  it("reads a single pretty-printed export without shredding it on newlines", () => {
    const pretty = JSON.stringify(JSON.parse(CHECKOUT_CALLS_INVENTORY), null, 2);

    expect(parseTraces(pretty)).toHaveLength(3);
  });

  it("skips a malformed line but keeps reading the ones around it", () => {
    const malformed = "{ not valid json {{";
    const ndjson = [
      traceExport([resource("checkout", [{ spanId: "aaaa" }])]),
      malformed,
      traceExport([resource("inventory", [{ spanId: "bbbb" }])]),
    ].join("\n");

    expect(parseTraces(ndjson).map((span) => span.serviceName)).toEqual(["checkout", "inventory"]);
  });

  it("tolerates fields this schema does not name", () => {
    const withExtraFields = traceExport([
      {
        resource: {
          attributes: [{ key: "service.name", value: { stringValue: "checkout" } }],
        },
        scopeSpans: [
          {
            scope: { name: "some-instrumentation-library" },
            spans: [{ spanId: "aaaa", name: "POST /checkout", kind: 2, status: { code: 1 } }],
          },
        ],
      },
    ]);

    expect(parseTraces(withExtraFields)).toHaveLength(1);
  });

  it("never throws, even on text that is not JSON at all", () => {
    expect(() => parseTraces("not json at all {{{")).not.toThrow();
    expect(() => parseTraces("")).not.toThrow();
    expect(parseTraces("")).toEqual([]);
  });
});

describe("readTraces", () => {
  const anonymous = (spans: unknown[]) => ({
    resource: { attributes: [] },
    scopeSpans: [{ spans }],
  });

  it("gives the spans that parseTraces gives", () => {
    expect(readTraces(CHECKOUT_CALLS_INVENTORY).spans).toEqual(
      parseTraces(CHECKOUT_CALLS_INVENTORY),
    );
    expect(readTraces(CHECKOUT_CALLS_INVENTORY).unnamedSpanCount).toBe(0);
  });

  it("counts the spans of a resource that has no service name (A51)", () => {
    const text = traceExport([
      resource("checkout", [{ spanId: "aaaa" }]),
      anonymous([{ spanId: "bbbb" }, { spanId: "cccc" }]),
      anonymous([{ spanId: "dddd" }]),
    ]);

    expect(readTraces(text).spans).toHaveLength(1);
    expect(readTraces(text).unnamedSpanCount).toBe(3);
  });

  it("counts nothing for text that is not a trace export", () => {
    expect(readTraces("not a trace export at all: {{{")).toEqual({
      spans: [],
      unnamedSpanCount: 0,
    });
  });
});

describe("what a span says it did (A56)", () => {
  const message = (name: string, attribute: string, type: string) => ({
    name,
    attributes: [{ key: attribute, value: { stringValue: type } }],
  });

  const spanOf = (span: Record<string, unknown>) =>
    parseTraces(traceExport([resource("flagd", [{ spanId: "a", ...span }])]))[0];

  it("reads the name of the span", () => {
    expect(spanOf({ name: "flagd.evaluation.v1.Service/EventStream" })?.name).toBe(
      "flagd.evaluation.v1.Service/EventStream",
    );
  });

  it("has an empty name for a span that states none", () => {
    expect(spanOf({})?.name).toBe("");
  });

  it("is not a stream with one message received and one message sent", () => {
    const unary = spanOf({
      events: [
        message("message", "message.type", "RECEIVED"),
        message("message", "message.type", "SENT"),
      ],
    });

    expect(unary?.isStream).toBe(false);
  });

  it("is a stream with more than one message in one direction", () => {
    const stream = spanOf({
      events: [
        message("message", "message.type", "RECEIVED"),
        message("message", "message.type", "SENT"),
        message("message", "message.type", "SENT"),
      ],
    });

    expect(stream?.isStream).toBe(true);
  });

  it("reads the current name of the event and of its attribute", () => {
    const stream = spanOf({
      events: [
        message("rpc.message", "rpc.message.type", "RECEIVED"),
        message("rpc.message", "rpc.message.type", "RECEIVED"),
      ],
    });

    expect(stream?.isStream).toBe(true);
  });

  it("is not a stream with no event, or with events that are not messages", () => {
    expect(spanOf({})?.isStream).toBe(false);
    expect(
      spanOf({ events: [{ name: "Fetch cart" }, { name: "Fetch cart" }, { name: "exception" }] })
        ?.isStream,
    ).toBe(false);
  });
});
