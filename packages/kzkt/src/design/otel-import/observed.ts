import { messageDirection, spanDependencyKey } from "./dependencies";
import { entryServiceName, hasSameServiceParent, toSpanById } from "./edges";
import { toTraceFigure } from "./figure";
import { handlesRequest, quantile, TAIL_SAMPLE_FLOOR } from "./timing";

import type { OtelSpan } from "./trace";
import type { ObservedFigures } from "kzkt/design/design";

/**
 * What production shows at each node, read from the spans.
 *
 * `timing.ts` reads the work of a service alone, which is what the model takes
 * as a service time. This file reads the figure that a dashboard shows: how
 * long a request took at the service, with the calls that it made. The solver
 * never reads these. They sit beside the figures of the board, so a user can
 * see how far the model is from the system (A59).
 */

const MS_PER_SECOND = 1000;

/** The time that the spans cover, from the first start to the last end. */
export const coveredSeconds = (spans: readonly OtelSpan[]): number | undefined => {
  const timed = spans.flatMap((span) =>
    span.startUnixMs === undefined
      ? []
      : [{ startMs: span.startUnixMs, endMs: span.startUnixMs + (span.durationMs ?? 0) }],
  );
  if (timed.length === 0) return undefined;

  const firstStartMs = Math.min(...timed.map((each) => each.startMs));
  const lastEndMs = Math.max(...timed.map((each) => each.endMs));

  return (lastEndMs - firstStartMs) / MS_PER_SECOND;
};

/**
 * The spans where a request enters each service: a request span with no parent
 * in the same service. A span with no kind counts, as it does for a service time.
 */
const entrySpansByService = (spans: readonly OtelSpan[]): ReadonlyMap<string, OtelSpan[]> => {
  const spanById = toSpanById(spans);
  const byService = new Map<string, OtelSpan[]>();

  spans.forEach((span) => {
    if (!handlesRequest(span) && span.kind !== "unspecified") return;
    if (hasSameServiceParent(span, spanById)) return;

    byService.set(span.serviceName, [...(byService.get(span.serviceName) ?? []), span]);
  });

  return byService;
};

/**
 * The spans that call each store and each broker, by the key of the
 * dependency. A consumer span is not a call: its duration is a wait or the
 * work of the consumer, and neither is the time of the broker.
 */
const callSpansByDependency = (spans: readonly OtelSpan[]): ReadonlyMap<string, OtelSpan[]> => {
  const byDependency = new Map<string, OtelSpan[]>();

  spans.forEach((span) => {
    const key = spanDependencyKey(span);
    if (key === undefined || messageDirection(span) === "consume") return;

    byDependency.set(key, [...(byDependency.get(key) ?? []), span]);
  });

  return byDependency;
};

/**
 * The rate and the latency of one set of spans. Sparse: a figure that the
 * spans do not give is absent, and a latency of zero is one: the spans carried
 * no usable time. The tail needs as many spans as a measured tail does, for
 * the same reason.
 */
const figuresFrom = (spans: readonly OtelSpan[], seconds: number | undefined): ObservedFigures => {
  const durations = spans
    .flatMap((span) => (span.durationMs === undefined ? [] : [span.durationMs]))
    .sort((left, right) => left - right);
  const p50Ms = quantile(durations, 0.5);
  const p99Ms = durations.length >= TAIL_SAMPLE_FLOOR ? quantile(durations, 0.99) : undefined;

  return {
    ...(seconds === undefined || seconds <= 0
      ? {}
      : { rps: toTraceFigure(spans.length / seconds) }),
    ...(p50Ms === undefined || p50Ms <= 0 ? {} : { p50Ms: toTraceFigure(p50Ms) }),
    ...(p99Ms === undefined || p99Ms <= 0 ? {} : { p99Ms: toTraceFigure(p99Ms) }),
  };
};

/**
 * What the spans show at each service and at each dependency, by service name
 * and by dependency key. A service that no request enters is absent.
 */
export const observedFigures = (
  spans: readonly OtelSpan[],
): ReadonlyMap<string, ObservedFigures> => {
  const seconds = coveredSeconds(spans);

  return new Map(
    [...entrySpansByService(spans), ...callSpansByDependency(spans)].map(([name, entered]) => [
      name,
      figuresFrom(entered, seconds),
    ]),
  );
};

export interface MeasuredRate {
  rps: number;
  /** How many requests entered the entry service. */
  requests: number;
  /** The time that the spans cover. */
  seconds: number;
  entryService: string;
}

/**
 * The rate of the system: the requests that enter the entry service, divided
 * by the time that the spans cover. Absent when the spans state no time.
 *
 * The form attached 2,000 rps to a trace of a system that took 1.72 (A59).
 */
export const measuredRate = (spans: readonly OtelSpan[]): MeasuredRate | undefined => {
  const entryService = entryServiceName(spans);
  const seconds = coveredSeconds(spans);
  if (entryService === undefined || seconds === undefined || seconds <= 0) return undefined;

  const requests = entrySpansByService(spans).get(entryService)?.length ?? 0;
  if (requests === 0) return undefined;

  return {
    rps: toTraceFigure(requests / seconds),
    requests,
    seconds: toTraceFigure(seconds),
    entryService,
  };
};
