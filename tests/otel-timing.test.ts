import {
  buildMeasuredServiceTimes,
  buildSkippedUntimedSpans,
} from "kzkt/design/otel-import/timing";
import { parseSpans } from "kzkt/design/otel-import/trace";
import { describe, expect, it } from "vitest";

import type { OtelSpan, OtelSpanKind } from "kzkt/design/otel-import/trace";

/**
 * The half of a trace the importer used to throw away.
 *
 * Every OTLP span carries `startTimeUnixNano` and `endTimeUnixNano` — required
 * fields — and the parser read neither, so an import took a real system's
 * topology and then modelled its latency with the registry's generic guesses.
 * These are the tests for reading them back.
 */

const span = (
  spanId: string,
  serviceName: string,
  parentSpanId: string | undefined,
  durationMs: number | undefined,
  kind: OtelSpanKind = "server",
  described: Partial<Pick<OtelSpan, "name" | "isStream" | "attributes">> = {},
): OtelSpan => ({
  spanId,
  serviceName,
  parentSpanId,
  attributes: {},
  durationMs,
  kind,
  name: "",
  isStream: false,
  startUnixMs: undefined,
  ...described,
});

describe("span durations, off the wire", () => {
  /** One OTLP export, written the way proto3's JSON mapping writes one. */
  const exportWith = (start: string | number, end: string | number): string =>
    JSON.stringify({
      resourceSpans: [
        {
          resource: { attributes: [{ key: "service.name", value: { stringValue: "api" } }] },
          scopeSpans: [[{ spanId: "a", startTimeUnixNano: start, endTimeUnixNano: end }]].map(
            (spans) => ({ spans }),
          ),
        },
      ],
    });

  it("reads a nanosecond pair written as strings, which is what OTLP emits", () => {
    // `fixed64` has no JSON number that holds it, so proto3 writes a decimal
    // string. An importer that only accepted numbers would read nothing at all
    // from a conforming export.
    const [parsed] = parseSpans(exportWith("1700000000000000000", "1700000000045000000"));

    expect(parsed?.durationMs).toBe(45);
  });

  it("reads a pair written as numbers, which exporters emit anyway", () => {
    const [parsed] = parseSpans(exportWith(1_700_000_000_000_000_000, 1_700_000_000_012_000_000));

    expect(parsed?.durationMs).toBe(12);
  });

  it("keeps a sub-millisecond span rather than truncating it to nothing", () => {
    // A load balancer's own work is hundreds of microseconds. Integer
    // milliseconds would report every one of them as zero.
    const [parsed] = parseSpans(exportWith("1700000000000000000", "1700000000000400000"));

    expect(parsed?.durationMs).toBeCloseTo(0.4, 9);
  });

  it("does not lose the low bits to a double", () => {
    /*
     * Nanoseconds since the epoch are around 1.7e18 and a double holds integers
     * exactly only to 9e15, so converting each end before subtracting quantises
     * both to roughly 256ns. Invisible against a millisecond and not against a
     * fast span, which is why the difference is taken in `BigInt`.
     */
    const [parsed] = parseSpans(exportWith("1700000000000000001", "1700000000000001001"));

    expect(parsed?.durationMs).toBeCloseTo(0.001, 12);
  });

  it("reports no duration for a span that states none", () => {
    // Absent rather than zero: a span nobody timed did not take no time.
    const [parsed] = parseSpans(
      JSON.stringify({
        resourceSpans: [
          {
            resource: { attributes: [{ key: "service.name", value: { stringValue: "api" } }] },
            scopeSpans: [{ spans: [{ spanId: "a" }] }],
          },
        ],
      }),
    );

    expect(parsed?.durationMs).toBeUndefined();
  });

  it("reads a kind written either way proto3 writes an enum", () => {
    // The enum NAME is proto3's default JSON mapping; the integer is what
    // several exporters emit anyway — the same split the timestamps have. An
    // unknown spelling lands on `unspecified` rather than throwing, so a
    // future SpanKind cannot make an export unreadable.
    const kinds = parseSpans(
      JSON.stringify({
        resourceSpans: [
          {
            resource: { attributes: [{ key: "service.name", value: { stringValue: "api" } }] },
            scopeSpans: [
              {
                spans: [
                  { spanId: "a", kind: "SPAN_KIND_CLIENT" },
                  { spanId: "b", kind: 3 },
                  { spanId: "c", kind: "SPAN_KIND_SERVER" },
                  { spanId: "d", kind: "SPAN_KIND_FROM_THE_FUTURE" },
                  { spanId: "e" },
                ],
              },
            ],
          },
        ],
      }),
    ).map((span) => span.kind);

    expect(kinds).toEqual(["client", "client", "server", "unspecified", "unspecified"]);
  });

  it("keeps the start of a span to the microsecond", () => {
    // Whole milliseconds would put two calls inside one millisecond at the same
    // start, and the union of the calls of a request needs to tell them apart.
    const [parsed] = parseSpans(exportWith("1700000000000123456", "1700000000001000000"));

    expect(parsed?.startUnixMs).toBe(1_700_000_000_000.123);
  });

  it("refuses a pair that does not go forwards", () => {
    // A negative duration is a clock, not a span.
    const [parsed] = parseSpans(exportWith("1700000000045000000", "1700000000000000000"));

    expect(parsed?.durationMs).toBeUndefined();
  });
});

describe("observedServiceTimes", () => {
  it("takes a caller's own work out of the time it spent waiting", () => {
    /*
     * The computation the whole thing rests on. `gateway` took 30ms end to end
     * and 25 of those were spent inside `orders`, so its own work is 5 — and 5
     * is what `serviceTimeMs` means: "latency when comfortably below
     * saturation" for the component ITSELF. Feeding the raw 30 back in would
     * charge the gateway for a hop `latencyMs` already walks.
     */
    const spans = [
      span("gw", "gateway", undefined, 30),
      span("ord", "orders", "gw", 25),
      span("db", "records", "ord", 18),
    ];

    expect(buildMeasuredServiceTimes(spans)).toEqual([
      {
        serviceName: "records",
        requestCount: 1,
        serviceTimeP50Ms: 18,
        serviceTimeP99Ms: 18,
        p99Operation: "",
      },
      {
        serviceName: "orders",
        requestCount: 1,
        serviceTimeP50Ms: 7,
        serviceTimeP99Ms: 7,
        p99Operation: "",
      },
      {
        serviceName: "gateway",
        requestCount: 1,
        serviceTimeP50Ms: 5,
        serviceTimeP99Ms: 5,
        p99Operation: "",
      },
    ]);
  });

  /**
   * The defect this file's `kind` argument exists for.
   *
   * A service emits one server span per request and a client span per call it
   * makes, and every one of them carries that service's `service.name`. A
   * client span has no children, so exclusive time leaves its whole duration —
   * which is the far end plus the wire. Counted as own work it drags the
   * measured pair toward whichever dependency is fastest.
   *
   * Found by importing 600 realistic spans and reading the preview: 4.3ms
   * against a true 18ms, four times low, in the unsafe direction.
   */
  it("does not count a call the service made as work the service did", () => {
    const spans = [
      span("root", "api", undefined, 30, "server"),
      span("db", "api", "root", 20, "client"),
      span("cache", "api", "root", 1, "client"),
    ];

    const [api] = buildMeasuredServiceTimes(spans);

    // 30 less its two children, and nothing else. Were the client spans
    // counted, the three samples would be [1, 9, 20] and the median 9.
    expect(api?.requestCount).toBe(1);
    expect(api?.serviceTimeP50Ms).toBe(9);
  });

  it("still subtracts a call it made from the span that waited on it", () => {
    // The exclusion is at the sampling step, not before the subtraction: a
    // server span's exclusive time is its duration MINUS those same children,
    // so filtering them out earlier would report the whole 30.
    const spans = [
      span("root", "api", undefined, 30, "server"),
      span("db", "api", "root", 20, "client"),
    ];

    expect(buildMeasuredServiceTimes(spans)[0]?.serviceTimeP50Ms).toBe(10);
  });

  it("counts a consumer's work, which is its own, and not a producer's send", () => {
    const spans = [
      span("consume", "worker", undefined, 40, "consumer"),
      span("publish", "worker", undefined, 5, "producer"),
    ];

    const [worker] = buildMeasuredServiceTimes(spans);

    expect(worker?.requestCount).toBe(1);
    expect(worker?.serviceTimeP50Ms).toBe(40);
  });

  it("counts a span whose export states no kind, which is how one always read", () => {
    // An exporter that omits `kind` has always been read as own work, and
    // turning that into a silent absence would be a worse trade than the
    // mis-measurement it replaces.
    const spans = [span("a", "api", undefined, 12, "unspecified")];

    expect(buildMeasuredServiceTimes(spans)[0]?.requestCount).toBe(1);
  });

  it("subtracts direct children only, never a grandchild twice", () => {
    // A grandchild's time is already inside its parent's duration. Taking it
    // off the grandparent as well would charge it to nobody.
    const spans = [
      span("a", "top", undefined, 100),
      span("b", "middle", "a", 80),
      span("c", "bottom", "b", 60),
    ];
    const byName = new Map(
      buildMeasuredServiceTimes(spans).map((each) => [each.serviceName, each]),
    );

    expect(byName.get("top")?.serviceTimeP50Ms).toBe(20);
    expect(byName.get("middle")?.serviceTimeP50Ms).toBe(20);
    expect(byName.get("bottom")?.serviceTimeP50Ms).toBe(60);
  });

  it("subtracts each call to another service in full, because another clock cannot place it", () => {
    const spans = [
      span("a", "api", undefined, 50),
      span("b", "left", "a", 20),
      span("c", "right", "a", 25),
    ];

    expect(
      buildMeasuredServiceTimes(spans).find((each) => each.serviceName === "api")?.serviceTimeP50Ms,
    ).toBe(5);
  });

  it("clamps a child that outlasts its parent rather than dropping the sample", () => {
    /*
     * Ordinary cross-host clock skew, not a corrupt export. Dropping these
     * would bias the answer toward whichever services happen to share a clock
     * with their callers; keeping them at zero biases it low, which is the
     * direction that under-claims.
     */
    const spans = [span("a", "api", undefined, 10), span("b", "db", "a", 14)];

    expect(
      buildMeasuredServiceTimes(spans).find((each) => each.serviceName === "api")?.serviceTimeP50Ms,
    ).toBe(0);
  });

  it("says nothing about a service whose spans carried no timings", () => {
    const spans = [span("a", "timed", undefined, 10), span("b", "untimed", undefined, undefined)];

    expect(buildMeasuredServiceTimes(spans).map((each) => each.serviceName)).toEqual(["timed"]);
  });

  it("recovers a known pair from a synthetic fleet", () => {
    /*
     * Ground truth, because every other test here is one span deep. Four
     * hundred traces of `gateway -> orders`, where orders always takes 20ms and
     * the gateway's own work is 5 — with the slowest ONE PERCENT at 41, which
     * is what a p99 is for. The pair that comes back is the pair that went in.
     *
     * Four slow spans and not one: nearest-rank puts the p99 at index 396 of
     * 400, so a single outlier is 0.25% of the population and the p99 is right
     * to ignore it. The first draft of this test asserted otherwise.
     */
    const spans = Array.from({ length: 400 }, (_, index) => {
      const own = index >= 396 ? 41 : 5;
      return [
        span(`gw${String(index)}`, "gateway", undefined, own + 20),
        span(`ord${String(index)}`, "orders", `gw${String(index)}`, 20),
      ];
    }).flat();

    const gateway = buildMeasuredServiceTimes(spans).find((each) => each.serviceName === "gateway");

    expect(gateway?.requestCount).toBe(400);
    expect(gateway?.serviceTimeP50Ms).toBe(5);
    expect(gateway?.serviceTimeP99Ms).toBe(41);
  });
});

describe("service time from request work only (A56)", () => {
  const RECEIVE = { attributes: { "messaging.system": "kafka", "messaging.operation": "receive" } };
  const PROCESS = { attributes: { "messaging.system": "kafka", "messaging.operation": "process" } };

  const timeOf = (spans: OtelSpan[], serviceName: string) =>
    buildMeasuredServiceTimes(spans).find((observed) => observed.serviceName === serviceName);

  it("does not count an internal span that no server span is above — the lag span", () => {
    // The accounting service of the demo: a loop that waits for a message, and
    // the wait is inside the root span.
    const spans = [
      span("loop", "accounting", undefined, 1042.2, "internal", { name: "order-consumed" }),
      span("receive", "accounting", "loop", 91.5, "consumer", {
        name: "receive orders",
        ...RECEIVE,
      }),
    ];

    expect(timeOf(spans, "accounting")).toBeUndefined();
  });

  it("does not count a consumer span that waits for a message", () => {
    const spans = [span("receive", "billing", undefined, 500, "consumer", RECEIVE)];

    expect(timeOf(spans, "billing")).toBeUndefined();
  });

  it("counts a consumer span that handles a message as one request, with the span below it", () => {
    const spans = [
      span("process", "billing", undefined, 30, "consumer", PROCESS),
      span("work", "billing", "process", 10, "internal"),
    ];

    expect(timeOf(spans, "billing")).toMatchObject({
      requestCount: 1,
      serviceTimeP50Ms: 30,
      serviceTimeP99Ms: 30,
    });
  });

  it("takes one sample for a request, through internal spans below its entry (T2)", () => {
    const spans = [
      span("serve", "api", undefined, 30, "server"),
      span("outer", "api", "serve", 20, "internal"),
      span("inner", "api", "outer", 5, "internal"),
    ];

    expect(timeOf(spans, "api")).toMatchObject({ requestCount: 1, serviceTimeP50Ms: 30 });
  });

  it("takes a request span below another in the same service as part of that request", () => {
    const spans = [
      span("outer", "flagd", undefined, 30, "server"),
      span("inner", "flagd", "outer", 20, "server"),
    ];

    expect(timeOf(spans, "flagd")).toMatchObject({ requestCount: 1, serviceTimeP50Ms: 30 });
  });

  it("does not count a server span that is a stream, and counts the call beside it", () => {
    const spans = [
      span("stream", "flagd", undefined, 600_000, "server", {
        name: "EventStream",
        isStream: true,
      }),
      span("held", "flagd", "stream", 100, "internal"),
      span("unary", "flagd", undefined, 4, "server", { name: "ResolveBoolean" }),
    ];

    expect(timeOf(spans, "flagd")).toMatchObject({
      requestCount: 1,
      serviceTimeP50Ms: 4,
      serviceTimeP99Ms: 4,
    });
  });

  it("does not count an internal span below a call that the service made", () => {
    const spans = [
      span("serve", "api", undefined, 30, "server"),
      span("call", "api", "serve", 20, "client"),
      span("lookup", "api", "call", 5, "internal"),
    ];

    expect(timeOf(spans, "api")?.requestCount).toBe(1);
  });

  it("does not count an internal span whose parent is in a different service", () => {
    const spans = [
      span("serve", "api", undefined, 30, "server"),
      span("job", "worker", "serve", 20, "internal"),
    ];

    expect(timeOf(spans, "worker")).toBeUndefined();
  });

  it("counts a span with no kind as a request, with the internal span below it", () => {
    const spans = [
      span("root", "legacy", undefined, 30, "unspecified"),
      span("work", "legacy", "root", 10, "internal"),
    ];

    expect(timeOf(spans, "legacy")).toMatchObject({ requestCount: 1, serviceTimeP50Ms: 30 });
  });

  it("stops on internal spans that name each other as parent", () => {
    const spans = [span("a", "loop", "b", 10, "internal"), span("b", "loop", "a", 10, "internal")];

    expect(timeOf(spans, "loop")).toBeUndefined();
  });

  it("names the operation that sets the p99", () => {
    const spans = [
      span("fast-1", "flagd", undefined, 2, "server", { name: "ResolveBoolean" }),
      span("fast-2", "flagd", undefined, 3, "server", { name: "ResolveBoolean" }),
      span("slow", "flagd", undefined, 2200, "server", { name: "EventStream" }),
    ];

    expect(timeOf(spans, "flagd")).toMatchObject({
      serviceTimeP99Ms: 2200,
      p99Operation: "EventStream",
    });
  });
});

describe("a figure from a trace has three significant digits (A58)", () => {
  it("rounds the pair of a service", () => {
    const spans = [
      span("a", "flagd", undefined, 0.023915999999999993),
      span("b", "flagd", undefined, 2.6975000000000002),
      span("c", "flagd", undefined, 1042.2),
    ];

    expect(buildMeasuredServiceTimes(spans)).toEqual([
      expect.objectContaining({ serviceTimeP50Ms: 2.7, serviceTimeP99Ms: 1040 }),
    ]);
  });
});

describe("untimedSpans", () => {
  const RECEIVE = { attributes: { "messaging.system": "kafka", "messaging.operation": "receive" } };

  it("names a service whose spans wait for a message", () => {
    const spans = [
      span("loop", "accounting", undefined, 1042.2, "internal"),
      span("receive", "accounting", "loop", 91.5, "consumer", RECEIVE),
    ];

    expect(buildSkippedUntimedSpans(spans)).toEqual([
      { label: "accounting", reason: expect.stringMatching(/wait for a message/) },
    ]);
  });

  it("names a service that has no span that handles a request", () => {
    const spans = [
      span("load", "frontend-web", undefined, 1370, "internal"),
      span("fetch", "frontend-web", undefined, 15, "client"),
    ];

    expect(buildSkippedUntimedSpans(spans)).toEqual([
      { label: "frontend-web", reason: expect.stringMatching(/no span that handles a request/) },
    ]);
  });

  it("names a service whose server spans are all streams", () => {
    const spans = [span("stream", "events", undefined, 600_000, "server", { isStream: true })];

    expect(buildSkippedUntimedSpans(spans)).toEqual([
      { label: "events", reason: expect.stringMatching(/stream/) },
    ]);
  });

  it("names a service whose request spans state no time", () => {
    const spans = [span("serve", "api", undefined, undefined, "server")];

    expect(buildSkippedUntimedSpans(spans)).toEqual([
      { label: "api", reason: expect.stringMatching(/no time/) },
    ]);
  });

  it("counts the stream spans of a service that has a time, by operation", () => {
    const spans = [
      span("s1", "flagd", undefined, 600_000, "server", { name: "EventStream", isStream: true }),
      span("s2", "flagd", undefined, 600_000, "server", { name: "EventStream", isStream: true }),
      span("unary", "flagd", undefined, 4, "server", { name: "ResolveBoolean" }),
    ];

    expect(buildSkippedUntimedSpans(spans)).toEqual([
      { label: "flagd: EventStream, 2 spans", reason: expect.stringMatching(/stream/) },
    ]);
  });

  it("counts the receive spans of a service that has a time", () => {
    const spans = [
      span("receive", "billing", undefined, 500, "consumer", {
        name: "receive orders",
        ...RECEIVE,
      }),
      span("serve", "billing", undefined, 4, "server"),
    ];

    expect(buildSkippedUntimedSpans(spans)).toEqual([
      { label: "billing: receive orders, 1 span", reason: expect.stringMatching(/wait/) },
    ]);
  });

  it("is empty when each service has a time and no span is left out", () => {
    expect(buildSkippedUntimedSpans([span("serve", "api", undefined, 4, "server")])).toEqual([]);
  });
});

describe("one sample for each request, less the time that its calls cover (T2)", () => {
  const START = 1_700_000_000_000_000_000n;
  const NANOSECONDS_PER_MICROSECOND = 1_000n;

  interface ExportedSpan {
    spanId: string;
    parentSpanId?: string;
    kind: "SPAN_KIND_SERVER" | "SPAN_KIND_CLIENT";
    fromMicroseconds: number;
    toMicroseconds: number;
  }

  /** One service's spans as an OTLP export, timed in microseconds from one start. */
  const exportOf = (spans: ExportedSpan[]): string =>
    JSON.stringify({
      resourceSpans: [
        {
          resource: { attributes: [{ key: "service.name", value: { stringValue: "api" } }] },
          scopeSpans: [
            {
              spans: spans.map(({ fromMicroseconds, toMicroseconds, ...rest }) => ({
                ...rest,
                startTimeUnixNano: String(
                  START + BigInt(fromMicroseconds) * NANOSECONDS_PER_MICROSECOND,
                ),
                endTimeUnixNano: String(
                  START + BigInt(toMicroseconds) * NANOSECONDS_PER_MICROSECOND,
                ),
              })),
            },
          ],
        },
      ],
    });

  const ownWorkOf = (spans: ExportedSpan[]) =>
    buildMeasuredServiceTimes(parseSpans(exportOf(spans)))[0];

  it("subtracts two calls in parallel once, as the time that they cover", () => {
    const spans: ExportedSpan[] = [
      { spanId: "serve", kind: "SPAN_KIND_SERVER", fromMicroseconds: 0, toMicroseconds: 40_000 },
      {
        spanId: "left",
        parentSpanId: "serve",
        kind: "SPAN_KIND_CLIENT",
        fromMicroseconds: 5_000,
        toMicroseconds: 25_000,
      },
      {
        spanId: "right",
        parentSpanId: "serve",
        kind: "SPAN_KIND_CLIENT",
        fromMicroseconds: 10_000,
        toMicroseconds: 30_000,
      },
    ];

    // The calls cover 5 ms to 30 ms. Their sum, 40 ms, would leave no own work.
    expect(ownWorkOf(spans)).toMatchObject({ requestCount: 1, serviceTimeP50Ms: 15 });
  });

  it("tells apart two calls that start inside one millisecond", () => {
    const spans: ExportedSpan[] = [
      { spanId: "serve", kind: "SPAN_KIND_SERVER", fromMicroseconds: 0, toMicroseconds: 1_000 },
      {
        spanId: "left",
        parentSpanId: "serve",
        kind: "SPAN_KIND_CLIENT",
        fromMicroseconds: 100,
        toMicroseconds: 500,
      },
      {
        spanId: "right",
        parentSpanId: "serve",
        kind: "SPAN_KIND_CLIENT",
        fromMicroseconds: 300,
        toMicroseconds: 700,
      },
    ];

    expect(ownWorkOf(spans)?.serviceTimeP50Ms).toBeCloseTo(0.4, 9);
  });

  it("subtracts only the part of a call that is inside its request", () => {
    // A call that the request does not wait for can end after the request.
    const spans: ExportedSpan[] = [
      { spanId: "serve", kind: "SPAN_KIND_SERVER", fromMicroseconds: 0, toMicroseconds: 10_000 },
      {
        spanId: "send",
        parentSpanId: "serve",
        kind: "SPAN_KIND_CLIENT",
        fromMicroseconds: 8_000,
        toMicroseconds: 30_000,
      },
    ];

    expect(ownWorkOf(spans)?.serviceTimeP50Ms).toBe(8);
  });
});
