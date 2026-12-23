import {
  getMeasuredRate,
  getObservedFigures,
  getSpanWindowMs,
  medianIntervalRank,
} from "kzkt/design/otel-import/observed";
import { FEWEST_REQUESTS_FOR_INTERVAL } from "kzkt/simulation/observed";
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

    expect(getSpanWindowMs(spans)).toBe(10000);
  });

  it("is undefined when no span states a time", () => {
    expect(
      getSpanWindowMs([span("a", "api", { startUnixMs: undefined, durationMs: undefined })]),
    ).toBe(undefined);
    expect(getSpanWindowMs([])).toBe(undefined);
  });
});

describe("measuredRate", () => {
  it("divides the requests that enter the entry service by the time that the spans cover", () => {
    // 21 requests, the last one starts at 20 s and takes 10 ms.
    const spans = requests("gateway", 21);

    expect(getMeasuredRate(spans)).toEqual({
      rps: 1.05,
      requestCount: 21,
      windowMs: 20000,
      entryService: "gateway",
    });
  });

  it("counts a request that a different service sends to the entry service", () => {
    const spans = [
      ...requests("gateway", 4),
      span("load", "load-generator", { atMs: 500, kind: "client" }),
      span("from-load", "gateway", { atMs: 500, parentSpanId: "load" }),
    ];

    expect(getMeasuredRate(spans)).toMatchObject({ requestCount: 5, entryService: "gateway" });
  });

  it("does not count the work below a request", () => {
    const spans = [
      ...requests("gateway", 4),
      span("inner", "gateway", { parentSpanId: "gateway-0", kind: "internal" }),
      span("call", "gateway", { parentSpanId: "gateway-0", kind: "client" }),
    ];

    expect(getMeasuredRate(spans)?.requestCount).toBe(4);
  });

  it("gives a rate of three significant digits", () => {
    const spans = [
      ...requests("gateway", 7),
      span("late", "gateway", { atMs: 31_955, durationMs: 0 }),
    ];

    // 8 requests in 31.955 s is 0.25035…
    expect(getMeasuredRate(spans)?.rps).toBe(0.25);
    expect(getMeasuredRate(spans)?.windowMs).toBe(32000);
  });

  it("is undefined when the spans state no time, or cover none", () => {
    expect(
      getMeasuredRate([span("a", "api", { startUnixMs: undefined, durationMs: undefined })]),
    ).toBeUndefined();
    expect(getMeasuredRate([span("a", "api", { durationMs: 0 })])).toBeUndefined();
    expect(getMeasuredRate([])).toBeUndefined();
  });
});

describe("observedFigures", () => {
  it("gives a service the rate and the median of the spans where a request enters", () => {
    const spans = [
      ...requests("gateway", 21, 40),
      span("inner", "gateway", { parentSpanId: "gateway-0", kind: "internal", durationMs: 5 }),
    ];

    expect(getObservedFigures(spans).get("gateway")).toEqual({
      rps: 1.05,
      latencyP50Ms: 40,
      latencyP50LowMs: 40,
      latencyP50HighMs: 40,
      requestCount: 21,
    });
  });

  it("gives the tail only from 100 spans, as a measured tail", () => {
    const fast = requests("gateway", 99, 10);
    const slow = span("slow", "gateway", { atMs: 99_000, durationMs: 900 });

    expect(getObservedFigures(fast).get("gateway")).not.toHaveProperty("latencyP99Ms");
    expect(getObservedFigures([...fast, slow]).get("gateway")?.latencyP99Ms).toBe(900);
  });

  it("takes the time of the request with its calls, not the work of the service alone", () => {
    const spans = [
      ...requests("gateway", 3, 100),
      span("call", "gateway", { parentSpanId: "gateway-0", kind: "client", durationMs: 80 }),
    ];

    expect(getObservedFigures(spans).get("gateway")?.latencyP50Ms).toBe(100);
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

    expect(getObservedFigures(spans).get("flagd")?.latencyP50Ms).toBe(4);
  });

  it("gives nothing to a service that no request enters", () => {
    const spans = [
      ...requests("gateway", 3),
      span("loop", "accounting", { kind: "internal", durationMs: 1042 }),
      span("fetch", "frontend-web", { kind: "client" }),
    ];

    expect(getObservedFigures(spans).has("accounting")).toBe(false);
    expect(getObservedFigures(spans).has("frontend-web")).toBe(false);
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

    expect(getObservedFigures(spans).get("redis:valkey-cart")).toEqual({
      rps: 0.3,
      latencyP50Ms: 4,
      requestCount: 3,
    });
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
    expect(getObservedFigures(spans).get("kafka:orders")).toEqual({
      rps: 0.0999,
      latencyP50Ms: 3,
      requestCount: 1,
    });
  });

  it("gives each figure three significant digits", () => {
    const spans = [
      span("a", "api", { atMs: 0, durationMs: 12.3456 }),
      span("b", "api", { atMs: 31_955, durationMs: 0 }),
      span("c", "api", { atMs: 100, durationMs: 12.3456 }),
    ];

    expect(getObservedFigures(spans).get("api")).toEqual({
      rps: 0.0939,
      latencyP50Ms: 12.3,
      requestCount: 3,
    });
  });

  it("gives no latency of zero, because the spans carried no usable time", () => {
    const spans = [
      span("a", "api", { atMs: 0, durationMs: 0 }),
      span("b", "api", { atMs: 10_000, durationMs: 0 }),
    ];

    expect(getObservedFigures(spans).get("api")).toEqual({ rps: 0.2 });
  });

  it("gives the median alone when the spans cover no time", () => {
    const spans = [span("a", "api", { startUnixMs: undefined, durationMs: 12 })];

    expect(getObservedFigures(spans).get("api")).toEqual({ latencyP50Ms: 12, requestCount: 1 });
  });
});

describe("the count and the interval of an observed median (T3)", () => {
  /** `P(B ≤ j)` for `B` binomial with `count` and ½, exactly, for a small count. */
  const binomialAtMost = (count: number, atMost: number): number => {
    const choose = (pick: number): number =>
      Array.from({ length: pick }, (_, index) => (count - index) / (index + 1)).reduce(
        (product, factor) => product * factor,
        1,
      );
    return (
      Array.from({ length: atMost + 1 }, (_, pick) => choose(pick)).reduce(
        (sum, ways) => sum + ways,
        0,
      ) /
      2 ** count
    );
  };

  it("finds no interval for 4 values or fewer, because none holds the median 90% of the time", () => {
    // The full range of 4 values misses the median when all 4 fall on one side: 2 × 1/16.
    expect([1, 2, 3, 4].map(medianIntervalRank)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(medianIntervalRank(5)).toBe(1);
  });

  it("agrees with the count below which the inspector holds back a difference", () => {
    expect(medianIntervalRank(FEWEST_REQUESTS_FOR_INTERVAL - 1)).toBeUndefined();
    expect(medianIntervalRank(FEWEST_REQUESTS_FOR_INTERVAL)).toBeDefined();
  });

  it("takes the largest rank that holds the median at least 90% of the time", () => {
    [5, 9, 18, 40, 101].forEach((count) => {
      const rank = medianIntervalRank(count) ?? 0;

      expect(
        1 - 2 * binomialAtMost(count, rank - 1),
        `${String(count)} values`,
      ).toBeGreaterThanOrEqual(0.9);
      expect(1 - 2 * binomialAtMost(count, rank), `${String(count)} values`).toBeLessThan(0.9);
    });
    expect(medianIntervalRank(18)).toBe(6);
  });

  it("finds a rank for a count whose probabilities a double cannot hold", () => {
    // 2^−2000 is zero in a double, so the search works in logarithms.
    const rank = medianIntervalRank(2000) ?? 0;

    expect(rank).toBeGreaterThan(950);
    expect(rank).toBeLessThan(1000);
  });

  it("writes the count, and from 5 requests the interval from the k-th to the (n + 1 − k)-th time", () => {
    const durations = [3, 9, 1, 14, 7, 2, 11, 5, 8, 12, 4, 6, 10, 13, 15, 16, 17, 18];
    const spans = durations.map((durationMs, index) =>
      span(`r${String(index)}`, "catalog", { atMs: index * 1000, durationMs }),
    );

    // 18 values, rank 6: from the 6th to the 13th, and the median is the 10th.
    expect(getObservedFigures(spans).get("catalog")).toMatchObject({
      latencyP50Ms: 10,
      latencyP50LowMs: 6,
      latencyP50HighMs: 13,
      requestCount: 18,
    });
  });

  it("writes the count and no interval for 4 requests", () => {
    const figures = getObservedFigures(requests("cart", 4, 5)).get("cart");

    expect(figures).toMatchObject({ latencyP50Ms: 5, requestCount: 4 });
    expect(figures).not.toHaveProperty("latencyP50LowMs");
    expect(figures).not.toHaveProperty("latencyP50HighMs");
  });
});
