import { observedServiceTimes } from "kzkt/design/otel-import/timing";
import { parseTraces } from "kzkt/design/otel-import/trace";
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
): OtelSpan => ({ spanId, serviceName, parentSpanId, attributes: {}, durationMs, kind });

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
    const [parsed] = parseTraces(exportWith("1700000000000000000", "1700000000045000000"));

    expect(parsed?.durationMs).toBe(45);
  });

  it("reads a pair written as numbers, which exporters emit anyway", () => {
    const [parsed] = parseTraces(exportWith(1_700_000_000_000_000_000, 1_700_000_000_012_000_000));

    expect(parsed?.durationMs).toBe(12);
  });

  it("keeps a sub-millisecond span rather than truncating it to nothing", () => {
    // A load balancer's own work is hundreds of microseconds. Integer
    // milliseconds would report every one of them as zero.
    const [parsed] = parseTraces(exportWith("1700000000000000000", "1700000000000400000"));

    expect(parsed?.durationMs).toBeCloseTo(0.4, 9);
  });

  it("does not lose the low bits to a double", () => {
    /*
     * Nanoseconds since the epoch are around 1.7e18 and a double holds integers
     * exactly only to 9e15, so converting each end before subtracting quantises
     * both to roughly 256ns. Invisible against a millisecond and not against a
     * fast span, which is why the difference is taken in `BigInt`.
     */
    const [parsed] = parseTraces(exportWith("1700000000000000001", "1700000000000001001"));

    expect(parsed?.durationMs).toBeCloseTo(0.001, 12);
  });

  it("reports no duration for a span that states none", () => {
    // Absent rather than zero: a span nobody timed did not take no time.
    const [parsed] = parseTraces(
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
    const kinds = parseTraces(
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

  it("refuses a pair that does not go forwards", () => {
    // A negative duration is a clock, not a span.
    const [parsed] = parseTraces(exportWith("1700000000045000000", "1700000000000000000"));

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

    expect(observedServiceTimes(spans)).toEqual([
      { serviceName: "records", samples: 1, p50Ms: 18, p99Ms: 18 },
      { serviceName: "orders", samples: 1, p50Ms: 7, p99Ms: 7 },
      { serviceName: "gateway", samples: 1, p50Ms: 5, p99Ms: 5 },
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
   * `docs/scoping/scope-competitor-hands-on.md` §18.
   */
  it("does not count a call the service made as work the service did", () => {
    const spans = [
      span("root", "api", undefined, 30, "server"),
      span("db", "api", "root", 20, "client"),
      span("cache", "api", "root", 1, "client"),
    ];

    const [api] = observedServiceTimes(spans);

    // 30 less its two children, and nothing else. Were the client spans
    // counted, the three samples would be [1, 9, 20] and the median 9.
    expect(api?.samples).toBe(1);
    expect(api?.p50Ms).toBe(9);
  });

  it("still subtracts a call it made from the span that waited on it", () => {
    // The exclusion is at the sampling step, not before the subtraction: a
    // server span's exclusive time is its duration MINUS those same children,
    // so filtering them out earlier would report the whole 30.
    const spans = [
      span("root", "api", undefined, 30, "server"),
      span("db", "api", "root", 20, "client"),
    ];

    expect(observedServiceTimes(spans)[0]?.p50Ms).toBe(10);
  });

  it("counts a consumer's work, which is its own, and not a producer's send", () => {
    const spans = [
      span("consume", "worker", undefined, 40, "consumer"),
      span("publish", "worker", undefined, 5, "producer"),
    ];

    const [worker] = observedServiceTimes(spans);

    expect(worker?.samples).toBe(1);
    expect(worker?.p50Ms).toBe(40);
  });

  it("counts a span whose export states no kind, which is how one always read", () => {
    // An exporter that omits `kind` has always been read as own work, and
    // turning that into a silent absence would be a worse trade than the
    // mis-measurement it replaces.
    const spans = [span("a", "api", undefined, 12, "unspecified")];

    expect(observedServiceTimes(spans)[0]?.samples).toBe(1);
  });

  it("subtracts direct children only, never a grandchild twice", () => {
    // A grandchild's time is already inside its parent's duration. Taking it
    // off the grandparent as well would charge it to nobody.
    const spans = [
      span("a", "top", undefined, 100),
      span("b", "middle", "a", 80),
      span("c", "bottom", "b", 60),
    ];
    const byName = new Map(observedServiceTimes(spans).map((each) => [each.serviceName, each]));

    expect(byName.get("top")?.p50Ms).toBe(20);
    expect(byName.get("middle")?.p50Ms).toBe(20);
    expect(byName.get("bottom")?.p50Ms).toBe(60);
  });

  it("sums siblings, because a caller waits on all of them", () => {
    const spans = [
      span("a", "api", undefined, 50),
      span("b", "left", "a", 20),
      span("c", "right", "a", 25),
    ];

    expect(observedServiceTimes(spans).find((each) => each.serviceName === "api")?.p50Ms).toBe(5);
  });

  it("clamps a child that outlasts its parent rather than dropping the sample", () => {
    /*
     * Ordinary cross-host clock skew, not a corrupt export. Dropping these
     * would bias the answer toward whichever services happen to share a clock
     * with their callers; keeping them at zero biases it low, which is the
     * direction that under-claims.
     */
    const spans = [span("a", "api", undefined, 10), span("b", "db", "a", 14)];

    expect(observedServiceTimes(spans).find((each) => each.serviceName === "api")?.p50Ms).toBe(0);
  });

  it("says nothing about a service whose spans carried no timings", () => {
    const spans = [span("a", "timed", undefined, 10), span("b", "untimed", undefined, undefined)];

    expect(observedServiceTimes(spans).map((each) => each.serviceName)).toEqual(["timed"]);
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

    const gateway = observedServiceTimes(spans).find((each) => each.serviceName === "gateway");

    expect(gateway?.samples).toBe(400);
    expect(gateway?.p50Ms).toBe(5);
    expect(gateway?.p99Ms).toBe(41);
  });
});
