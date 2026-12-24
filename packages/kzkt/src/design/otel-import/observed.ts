import { buildSpanDependencyKey, getMessageDirection } from "./dependencies";
import { findEntryServiceName } from "./edges";
import { toTraceFigure } from "./figure";
import { addToGroup } from "./groups";
import { findRequestEntrySpans, MIN_TAIL_REQUEST_COUNT, quantile } from "./timing";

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
export const getSpanWindowMs = (spans: readonly OtelSpan[]): number | undefined => {
  const timed = spans.flatMap((span) =>
    span.startUnixMs === undefined
      ? []
      : [{ startMs: span.startUnixMs, endMs: span.startUnixMs + (span.durationMs ?? 0) }],
  );
  if (timed.length === 0) return undefined;

  // Not `Math.min(...list)`: a large export has more spans than a call can take as arguments.
  const firstStartMs = timed.reduce((first, each) => Math.min(first, each.startMs), Infinity);
  const lastEndMs = timed.reduce((last, each) => Math.max(last, each.endMs), -Infinity);

  return lastEndMs - firstStartMs;
};

/** The spans where a request enters each service, by service. */
const buildEntrySpansByService = (spans: readonly OtelSpan[]): ReadonlyMap<string, OtelSpan[]> => {
  const byService = new Map<string, OtelSpan[]>();
  findRequestEntrySpans(spans).forEach((span) => {
    addToGroup(byService, span.serviceName, span);
  });

  return byService;
};

/**
 * The spans that call each store and each broker, by the key of the
 * dependency. A consumer span is not a call: its duration is a wait or the
 * work of the consumer, and neither is the time of the broker.
 */
const buildCallSpansByDependency = (
  spans: readonly OtelSpan[],
): ReadonlyMap<string, OtelSpan[]> => {
  const byDependency = new Map<string, OtelSpan[]>();

  spans.forEach((span) => {
    const key = buildSpanDependencyKey(span);
    if (key === undefined || getMessageDirection(span) === "consume") return;

    addToGroup(byDependency, key, span);
  });

  return byDependency;
};

/**
 * The rate and the latency of one set of spans. Sparse: a figure that the
 * spans do not give is absent, and a latency of zero is one: the spans carried
 * no usable time. The tail needs as many spans as a measured tail does, for
 * the same reason.
 */
const MEDIAN_INTERVAL_COVERAGE = 0.9;

/** `log(eˣ + eʸ)`, with no overflow and no underflow. */
const logAddExp = (left: number, right: number): number => {
  const larger = Math.max(left, right);
  return larger + Math.log1p(Math.exp(Math.min(left, right) - larger));
};

/**
 * The rank `k` of the 90% interval of the median of `count` values, or
 * undefined when no interval holds the median that often.
 *
 * Put the values in order. The `k`-th and the `(count + 1 − k)`-th hold the
 * median of the system between them unless at most `k − 1` values fall below
 * it or above it. Each value falls below it with a probability of ½, so the
 * interval misses with `2 × P(B ≤ k − 1)`, for `B` binomial with `count` and ½.
 * This is the largest `k` that keeps that at 10% or less. The probabilities go
 * in logarithms, because `2^−count` is zero in a double from 1,075 values.
 */
export const medianIntervalRank = (count: number): number | undefined => {
  const logTail = Math.log((1 - MEDIAN_INTERVAL_COVERAGE) / 2);
  const state = { rank: 0, logProbability: -count * Math.LN2, logCumulative: -count * Math.LN2 };
  while (state.logCumulative <= logTail) {
    state.logProbability += Math.log((count - state.rank) / (state.rank + 1));
    state.rank += 1;
    state.logCumulative = logAddExp(state.logCumulative, state.logProbability);
  }
  return state.rank === 0 ? undefined : state.rank;
};

/** The median with its count and, where one exists, its interval. Empty with no usable time. */
const toObservedMedian = (sortedDurations: readonly number[]): ObservedFigures => {
  const p50Ms = quantile(sortedDurations, 0.5);
  if (p50Ms === undefined || p50Ms <= 0) return {};

  const rank = medianIntervalRank(sortedDurations.length);
  const lowMs = rank === undefined ? undefined : sortedDurations[rank - 1];
  const highMs = rank === undefined ? undefined : sortedDurations[sortedDurations.length - rank];

  return {
    latencyP50Ms: toTraceFigure(p50Ms),
    ...(lowMs === undefined || highMs === undefined
      ? {}
      : { latencyP50LowMs: toTraceFigure(lowMs), latencyP50HighMs: toTraceFigure(highMs) }),
    requestCount: sortedDurations.length,
  };
};

const toObservedFigures = (
  spans: readonly OtelSpan[],
  windowMs: number | undefined,
): ObservedFigures => {
  const seconds = windowMs === undefined ? undefined : windowMs / MS_PER_SECOND;
  const durations = spans
    .flatMap((span) => (span.durationMs === undefined ? [] : [span.durationMs]))
    .sort((left, right) => left - right);
  const p99Ms = durations.length >= MIN_TAIL_REQUEST_COUNT ? quantile(durations, 0.99) : undefined;

  return {
    ...(seconds === undefined || seconds <= 0
      ? {}
      : { rps: toTraceFigure(spans.length / seconds) }),
    ...toObservedMedian(durations),
    ...(p99Ms === undefined || p99Ms <= 0 ? {} : { latencyP99Ms: toTraceFigure(p99Ms) }),
  };
};

/**
 * What the spans show at each service and at each dependency, by service name
 * and by dependency key. A service that no request enters is absent.
 */
export const getObservedFigures = (
  spans: readonly OtelSpan[],
): ReadonlyMap<string, ObservedFigures> => {
  const windowMs = getSpanWindowMs(spans);

  return new Map(
    [...buildEntrySpansByService(spans), ...buildCallSpansByDependency(spans)].map(
      ([name, entered]) => [name, toObservedFigures(entered, windowMs)],
    ),
  );
};

export interface MeasuredRate {
  rps: number;
  /** How many requests entered the entry service. */
  requestCount: number;
  /** The time that the spans cover. */
  windowMs: number;
  entryService: string;
}

/**
 * The rate of the system: the requests that enter the entry service, divided
 * by the time that the spans cover. Absent when the spans state no time.
 *
 * The form attached 2,000 rps to a trace of a system that took 1.72 (A59).
 */
export const getMeasuredRate = (spans: readonly OtelSpan[]): MeasuredRate | undefined => {
  const entryService = findEntryServiceName(spans);
  const windowMs = getSpanWindowMs(spans);
  if (entryService === undefined || windowMs === undefined || windowMs <= 0) return undefined;
  const seconds = windowMs / MS_PER_SECOND;

  const requestCount = buildEntrySpansByService(spans).get(entryService)?.length ?? 0;
  if (requestCount === 0) return undefined;

  return {
    rps: toTraceFigure(requestCount / seconds),
    requestCount,
    windowMs: toTraceFigure(windowMs),
    entryService,
  };
};
