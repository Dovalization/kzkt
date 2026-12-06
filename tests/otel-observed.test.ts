import { coveredSeconds, measuredRate, observedFigures } from "kzkt/design/otel-import/observed";
import { describe, expect, it } from "vitest";

import type { OtelSpan } from "kzkt/design/otel-import/trace";

/**
 * What production shows at each node, read from the spans (A59).
 *
 * The service time of a node is the work of the node alone. A dashboard shows
 * a different figure: how long a request took at the service, with the calls
 * that it made. That is the duration of the span where the request enters, and
 * the import did not read it.
 */

const START = 1_700_000_000_000;

const span = (
  spanId: string,
  serviceName: string,
  over: Partial<OtelSpan> & { atMs?: number } = {},
): OtelSpan => {
  const { atMs = 0, ...rest } = over;

  return {
    spanId,
    serviceName,
    parentSpanId: undefined,
    attributes: {},
    durationMs: 10,
    startUnixMs: START + atMs,
    kind: "server",
    name: "",
    isStream: false,
    ...rest,
  };
};

/** `count` requests into `serviceName`, one each second, each of `durationMs`. */
const requests = (serviceName: string, count: number, durationMs = 10): OtelSpan[] =>
  Array.from({ length: count }, (_, index) =>
    span(`${serviceName}-${String(index)}`, serviceName, { atMs: index * 1000, durationMs }),
  );

describe("coveredSeconds", () => {
  it("is the time from the first start to the last end", () => {
    const spans = [
      span("a", "api", { atMs: 0, durationMs: 100 }),
      span("b", "api", { atMs: 9_000, durationMs: 1_000 }),
    ];

    expect(coveredSeconds(spans)).toBe(10);
  });

  it("is undefined when no span states a time", () => {
    expect(
      coveredSeconds([span("a", "api", { startUnixMs: undefined, durationMs: undefined })]),
    ).toBe(undefined);
    expect(coveredSeconds([])).toBe(undefined);
  });
});

describe("measuredRate", () => {
  it("divides the requests that enter the entry service by the time that the spans cover", () => {
    // 21 requests, the last one starts at 20 s and takes 10 ms.
    const spans = requests("gateway", 21);

    expect(measuredRate(spans)).toEqual({
      rps: 1.05,
      requests: 21,
      seconds: 20,
      entryService: "gateway",
    });
  });

  it("counts a request that a different service sends to the entry service", () => {
    const spans = [
      ...requests("gateway", 4),
      span("load", "load-generator", { atMs: 500, kind: "client" }),
      span("from-load", "gateway", { atMs: 500, parentSpanId: "load" }),
    ];

    expect(measuredRate(spans)).toMatchObject({ requests: 5, entryService: "gateway" });
  });

  it("does not count the work below a request", () => {
    const spans = [
      ...requests("gateway", 4),
      span("inner", "gateway", { parentSpanId: "gateway-0", kind: "internal" }),
      span("call", "gateway", { parentSpanId: "gateway-0", kind: "client" }),
    ];

    expect(measuredRate(spans)?.requests).toBe(4);
  });

  it("gives a rate of three significant digits", () => {
    const spans = [
      ...requests("gateway", 7),
      span("late", "gateway", { atMs: 31_955, durationMs: 0 }),
    ];

    // 8 requests in 31.955 s is 0.25035…
    expect(measuredRate(spans)?.rps).toBe(0.25);
    expect(measuredRate(spans)?.seconds).toBe(32);
  });

  it("is undefined when the spans state no time, or cover none", () => {
    expect(
      measuredRate([span("a", "api", { startUnixMs: undefined, durationMs: undefined })]),
    ).toBeUndefined();
    expect(measuredRate([span("a", "api", { durationMs: 0 })])).toBeUndefined();
    expect(measuredRate([])).toBeUndefined();
  });
});

describe("observedFigures", () => {
  it("gives a service the rate and the median of the spans where a request enters", () => {
    const spans = [
      ...requests("gateway", 21, 40),
      span("inner", "gateway", { parentSpanId: "gateway-0", kind: "internal", durationMs: 5 }),
    ];

    expect(observedFigures(spans).get("gateway")).toEqual({ rps: 1.05, p50Ms: 40 });
  });

  it("gives the tail only from 100 spans, as a measured tail", () => {
    const fast = requests("gateway", 99, 10);
    const slow = span("slow", "gateway", { atMs: 99_000, durationMs: 900 });

    expect(observedFigures(fast).get("gateway")).not.toHaveProperty("p99Ms");
    expect(observedFigures([...fast, slow]).get("gateway")?.p99Ms).toBe(900);
  });

  it("takes the time of the request with its calls, not the work of the service alone", () => {
    const spans = [
      ...requests("gateway", 3, 100),
      span("call", "gateway", { parentSpanId: "gateway-0", kind: "client", durationMs: 80 }),
    ];

    expect(observedFigures(spans).get("gateway")?.p50Ms).toBe(100);
  });

  it("does not take a stream or a wait for a message as a request", () => {
    const spans = [
      ...requests("flagd", 3, 4),
      span("stream", "flagd", { isStream: true, durationMs: 600_000 }),
      span("receive", "flagd", {
        kind: "consumer",
        attributes: { "messaging.operation": "receive" },
        durationMs: 500,
      }),
    ];

    expect(observedFigures(spans).get("flagd")?.p50Ms).toBe(4);
  });

  it("gives nothing to a service that no request enters", () => {
    const spans = [
      ...requests("gateway", 3),
      span("loop", "accounting", { kind: "internal", durationMs: 1042 }),
      span("fetch", "frontend-web", { kind: "client" }),
    ];

    expect(observedFigures(spans).has("accounting")).toBe(false);
    expect(observedFigures(spans).has("frontend-web")).toBe(false);
  });

  it("gives a store the figures of the client spans that call it", () => {
    const query = (id: string, atMs: number, durationMs: number): OtelSpan =>
      span(id, "cart", {
        parentSpanId: "cart-0",
        kind: "client",
        atMs,
        durationMs,
        attributes: { "db.system": "redis", "server.address": "valkey-cart" },
      });
    const spans = [
      ...requests("cart", 11),
      query("q1", 0, 2),
      query("q2", 1000, 4),
      query("q3", 2000, 6),
    ];

    expect(observedFigures(spans).get("redis:valkey-cart")).toEqual({ rps: 0.3, p50Ms: 4 });
  });

  it("gives a broker the figures of the spans that publish to it, and not of the consumers", () => {
    const orders = { "messaging.system": "kafka", "messaging.destination.name": "orders" };
    const spans = [
      ...requests("checkout", 11),
      span("publish", "checkout", {
        parentSpanId: "checkout-0",
        kind: "producer",
        attributes: orders,
        durationMs: 3,
      }),
      span("receive", "accounting", {
        kind: "consumer",
        attributes: { ...orders, "messaging.operation": "receive" },
        durationMs: 91.5,
      }),
    ];

    // One message in 10.01 s.
    expect(observedFigures(spans).get("kafka:orders")).toEqual({ rps: 0.0999, p50Ms: 3 });
  });

  it("gives each figure three significant digits", () => {
    const spans = [
      span("a", "api", { atMs: 0, durationMs: 12.3456 }),
      span("b", "api", { atMs: 31_955, durationMs: 0 }),
      span("c", "api", { atMs: 100, durationMs: 12.3456 }),
    ];

    expect(observedFigures(spans).get("api")).toEqual({ rps: 0.0939, p50Ms: 12.3 });
  });

  it("gives no latency of zero, because the spans carried no usable time", () => {
    const spans = [
      span("a", "api", { atMs: 0, durationMs: 0 }),
      span("b", "api", { atMs: 10_000, durationMs: 0 }),
    ];

    expect(observedFigures(spans).get("api")).toEqual({ rps: 0.2 });
  });

  it("gives the median alone when the spans cover no time", () => {
    const spans = [span("a", "api", { startUnixMs: undefined, durationMs: 12 })];

    expect(observedFigures(spans).get("api")).toEqual({ p50Ms: 12 });
  });
});
