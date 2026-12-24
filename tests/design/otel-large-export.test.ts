import { importTraces } from "kzkt/design/otel-import/import-traces";
import { getObservedFigures, getSpanWindowMs } from "kzkt/design/otel-import/observed";
import { buildMeasuredServiceTimes } from "kzkt/design/otel-import/timing";
import { describe, expect, it } from "vitest";

import type { OtelSpan } from "kzkt/design/otel-import/trace";

/** A large export of a real system: more spans than one call takes as arguments. */

const START = 1_700_000_000_000;

const request = (index: number): OtelSpan => ({
  spanId: `s${String(index)}`,
  parentSpanId: undefined,
  serviceName: "gateway",
  kind: "server",
  name: "GET /cart",
  isStream: false,
  attributes: {},
  durationMs: 5 + (index % 7),
  startUnixMs: START + index,
});

/** `count` requests into one service, each with one call to one store. */
const requestsWithACall = (count: number): OtelSpan[] =>
  Array.from({ length: count }, (_, index): OtelSpan[] => [
    request(index),
    {
      ...request(index),
      spanId: `c${String(index)}`,
      parentSpanId: `s${String(index)}`,
      kind: "client",
      attributes: { "db.system": "redis" },
      durationMs: 2,
    },
  ]).flat();

/** One request that makes `count` calls. */
const oneRequestWithCalls = (count: number): OtelSpan[] => [
  request(0),
  ...Array.from({ length: count }, (_, index): OtelSpan => {
    const call = request(index + 1);
    return { ...call, parentSpanId: "s0", kind: "client" };
  }),
];

/** The least of three runs, since a pause of the machine only ever adds time. */
const timeOf = (work: () => unknown): number =>
  Math.min(
    ...[1, 2, 3].map(() => {
      const started = performance.now();
      work();
      return performance.now() - started;
    }),
  );

describe("a large trace export", () => {
  it("imports a file of 130,000 spans", () => {
    const lines = Array.from({ length: 130 }, (_, batch) => {
      const spans = Array.from({ length: 1000 }, (__, index) => {
        const sequence = batch * 1000 + index;
        const startNano = BigInt(START + sequence * 10) * 1_000_000n;
        return {
          spanId: sequence.toString(16).padStart(16, "0"),
          name: "GET /cart",
          kind: 2,
          startTimeUnixNano: startNano.toString(),
          endTimeUnixNano: (startNano + 8_000_000n).toString(),
        };
      });
      const resource = { attributes: [{ key: "service.name", value: { stringValue: "gateway" } }] };
      return JSON.stringify({ resourceSpans: [{ resource, scopeSpans: [{ spans }] }] });
    });

    const result = importTraces(() => crypto.randomUUID(), lines.join("\n"));

    expect(result.measuredRate?.requestCount).toBe(130_000);
  }, 120_000);

  it("reads the time that 200,000 spans cover", () => {
    const spans = Array.from({ length: 200_000 }, (_, index) => ({
      ...request(index),
      durationMs: 10,
    }));

    expect(getSpanWindowMs(spans)).toBe(199_999 + 10);
  });

  // A shape and not a duration, as `tests/simulation/solver-scaling.test.ts` asserts one. Four times
  // the spans takes about four times as long, and took sixteen times or more with a copy for each.
  it.each([
    ["the figures of each node", requestsWithACall, getObservedFigures],
    ["the service time of each request", requestsWithACall, buildMeasuredServiceTimes],
    ["a request with many calls", oneRequestWithCalls, buildMeasuredServiceTimes],
  ])(
    "reads %s in a time that grows with the spans",
    (_, buildSpans, read) => {
      const small = buildSpans(10_000);
      const large = buildSpans(40_000);
      read(small);

      const growth =
        timeOf(() => read(large)) /
        Math.max(
          1,
          timeOf(() => read(small)),
        );

      expect(growth, `4x the spans took ${growth.toFixed(1)}x the time`).toBeLessThan(12);
    },
    120_000,
  );
});
