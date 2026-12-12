import { getMessagingOperation } from "./component-mapping";
import { hasSameServiceParent, toSpanById } from "./edges";
import { toTraceFigure } from "./figure";

import type { OtelSpan } from "./trace";
import type { Skipped } from "kzkt/design/import-result";

/**
 * What a trace says each service's own work costs, as against what the
 * registry assumed.
 *
 * **A trace carries the two numbers the model most guesses at**, and the
 * importer read neither until now: `serviceTimeMs.p50` and `.p99` are
 * `rule-of-thumb` figures for a generic component, and every span in an export
 * states what one really took. the evidence notes have the sizing argument; this is
 * the measurement half of it.
 *
 * **It reports, and `import-traces.ts` writes.** The split is the registry: this
 * file reads spans and nothing else, so it has no assumed pair to compare
 * against and no component to attribute a measurement to.
 *
 * Both were reported and neither was written until the pair became settable —
 * the `serviceTimeMs` param took ONE number, the p50, and the resolver imposed
 * the registry's own p99/p50 ratio on top of it, so handing the model a
 * measured median made it invent a tail. Measured tails run flatter than
 * generic shapes, so the invention was not small: a service whose real ratio is
 * 1.5 got the app server's 3.75. The report survives the writing, because the
 * comparison is what tells a user whether the registry was close.
 */

/**
 * A consumer span that waits for a message. Its duration is the wait, which
 * belongs to the publisher's schedule and not to this service's work.
 */
const isReceive = (span: OtelSpan): boolean =>
  span.kind === "consumer" && getMessagingOperation(span.attributes) === "receive";

/**
 * Where a request enters the work of a service: a server span, or a consumer
 * span that handles a message.
 *
 * A stream and a receive are the two that do not, and each has a proof: the
 * `message` events of the span, and its `messaging.operation`. Without a proof
 * the span counts, and the preview names the operation that sets the p99 so a
 * user can correct what the import did not prove. Phase 57, decision 6.
 */
export const handlesRequest = (span: OtelSpan): boolean =>
  (span.kind === "server" && !span.isStream) || (span.kind === "consumer" && !isReceive(span));

/** A span with no kind counts, because an export that states no kind was always read as own work. */
const isRequestSpan = (span: OtelSpan): boolean =>
  handlesRequest(span) || span.kind === "unspecified";

/**
 * The spans where a request enters a service: a request span with no parent in
 * the same service. Each one is one request.
 *
 * A request span below another one in the same service is part of that
 * request. So is an internal span. An internal span with no request above it
 * is no request at all: the root span of the demo's accounting service starts
 * before the consumer waits for a message, so 950.7 ms of wait read as its
 * p50 when such spans counted (A56).
 */
export const findRequestEntrySpans = (spans: readonly OtelSpan[]): OtelSpan[] => {
  const spanById = toSpanById(spans);
  return spans.filter((span) => isRequestSpan(span) && !hasSameServiceParent(span, spanById));
};

/**
 * A `client` or `producer` span is a call the service MADE: its duration is
 * the far end plus the wire. A 600-span export where `checkout-api` emitted one
 * server span and three client spans per trace reported a p50 of 4.3ms against
 * a true 18ms when those counted as own work.
 */
const isCall = (span: OtelSpan): boolean => span.kind === "client" || span.kind === "producer";

/**
 * The calls that one request made: below its entry, through the other spans of
 * its service, each call span of the service and each span of another service.
 * A span of another service below the entry is a call that the caller did not
 * time itself.
 */
const findCallsBelow = (
  entry: OtelSpan,
  childrenByParent: ReadonlyMap<string, readonly OtelSpan[]>,
): OtelSpan[] => {
  const isCallOfEntry = (span: OtelSpan): boolean =>
    span.serviceName !== entry.serviceName || isCall(span);
  const collect = (
    frontier: readonly OtelSpan[],
    seen: ReadonlySet<string>,
    calls: readonly OtelSpan[],
  ): OtelSpan[] => {
    const children = frontier
      .flatMap((span) => childrenByParent.get(span.spanId) ?? [])
      .filter((child) => !seen.has(child.spanId));
    if (children.length === 0) return [...calls];

    return collect(
      children.filter((child) => !isCallOfEntry(child)),
      new Set([...seen, ...children.map((child) => child.spanId)]),
      [...calls, ...children.filter(isCallOfEntry)],
    );
  };

  return collect([entry], new Set([entry.spanId]), []);
};

interface Interval {
  startMs: number;
  endMs: number;
}

const toInterval = (span: OtelSpan): Interval | undefined =>
  span.startUnixMs === undefined || span.durationMs === undefined
    ? undefined
    : { startMs: span.startUnixMs, endMs: span.startUnixMs + span.durationMs };

/** How long a set of intervals covers, with a time that two of them share counted once. */
const getCoveredMs = (intervals: readonly Interval[]): number =>
  [...intervals]
    .sort((left, right) => left.startMs - right.startMs)
    .reduce(
      (state, { startMs, endMs }) =>
        endMs <= state.coveredToMs
          ? state
          : {
              totalMs: state.totalMs + endMs - Math.max(startMs, state.coveredToMs),
              coveredToMs: endMs,
            },
      { totalMs: 0, coveredToMs: -Infinity },
    ).totalMs;

/**
 * How long a request waited on its calls.
 *
 * Calls in parallel overlap, so the wait is the time that the calls cover, and
 * not the sum of their durations. A call of the same service runs on the clock
 * of the entry, so its place in time is real, and only its part inside the
 * request counts. A span of another service may run on another clock, so only
 * its duration is real, and it counts in full. So does a call that states no
 * start.
 */
const getCallWaitMs = (entry: OtelSpan, calls: readonly OtelSpan[]): number => {
  const request = toInterval(entry);
  const placeInRequest = (call: OtelSpan): Interval | undefined => {
    const interval = toInterval(call);
    if (!request || !interval || call.serviceName !== entry.serviceName) return undefined;
    return {
      startMs: Math.max(interval.startMs, request.startMs),
      endMs: Math.min(interval.endMs, request.endMs),
    };
  };
  const placed = calls.map((call) => ({ call, interval: placeInRequest(call) }));
  const insideMs = getCoveredMs(
    placed.flatMap(({ interval }) =>
      interval && interval.endMs > interval.startMs ? [interval] : [],
    ),
  );
  const unplacedMs = placed
    .filter(({ interval }) => interval === undefined)
    .reduce((sum, { call }) => sum + (call.durationMs ?? 0), 0);

  return insideMs + unplacedMs;
};

interface OwnWork {
  ms: number;
  /** The name of the entry span, for the preview. */
  operation: string;
}

/**
 * The own work of each request: the duration of its entry span, less the time
 * that it waited on its calls. One sample for each request, however many spans
 * the request has.
 *
 * `serviceTimeMs` is "latency when comfortably below saturation" for the
 * component ITSELF. The raw duration also holds every downstream hop, which
 * `latencyMs` already walks and would count twice.
 */
const buildOwnWorkByService = (spans: readonly OtelSpan[]): Map<string, OwnWork[]> => {
  const childrenByParent = new Map<string, OtelSpan[]>();
  spans.forEach((span) => {
    if (span.parentSpanId === undefined) return;
    childrenByParent.set(span.parentSpanId, [
      ...(childrenByParent.get(span.parentSpanId) ?? []),
      span,
    ]);
  });

  const byService = new Map<string, OwnWork[]>();
  findRequestEntrySpans(spans).forEach((entry) => {
    if (entry.durationMs === undefined) return;

    /*
     * Clamped at zero, and the clamp is load-bearing rather than defensive.
     * Spans in one trace come from different hosts with different clocks, and
     * a call that appears to outlast its request is ordinary skew rather than
     * a corrupt export. Dropping those samples would bias the result toward
     * whichever services happen to share a clock with their callers.
     */
    const ms = Math.max(
      0,
      entry.durationMs - getCallWaitMs(entry, findCallsBelow(entry, childrenByParent)),
    );
    byService.set(entry.serviceName, [
      ...(byService.get(entry.serviceName) ?? []),
      { ms, operation: entry.name },
    ]);
  });

  return byService;
};

/**
 * How many requests a tail needs before it is one.
 *
 * Nearest-rank puts the p99 at `floor(n × 0.99)`, so below a hundred samples
 * the "p99" IS the largest thing observed — the maximum of a small draw, which
 * systematically understates a tail because the slow one percent has not
 * happened yet. Understating a tail is the flattering direction, and flattering
 * is the specific failure this tool cannot afford: somebody checks one number
 * against production, finds it optimistic, and never opens it again.
 *
 * The median has no such bias, so it carries no threshold. A median of nine
 * requests is a weak median; a p99 of nine requests is not a p99.
 *
 * Exported because the import preview has to SAY which rows were withheld and
 * why, and a second `100` in the UI is the drift this codebase keeps finding.
 */
export const MIN_TAIL_REQUEST_COUNT = 100;

/**
 * Nearest-rank, on a sorted copy.
 *
 * No interpolation: with a handful of spans an interpolated quantile invents a
 * value between two real observations, and every number here is meant to be
 * one somebody's system actually produced.
 */
export const quantile = <Sample>(
  sorted: readonly Sample[],
  probability: number,
): Sample | undefined =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * probability))];

export interface MeasuredServiceTime {
  serviceName: string;
  /** How many requests the pair was taken from, one sample each. One is not a distribution. */
  requestCount: number;
  serviceTimeP50Ms: number;
  serviceTimeP99Ms: number;
  /** The name of the span that is the p99. A stream that the import did not prove shows here. */
  p99Operation: string;
}

/**
 * Every service the export timed, with the pair its spans actually show.
 *
 * Services with no span that counts are absent rather than reported at zero,
 * and `buildSkippedUntimedSpans` says why for each one.
 */
export const buildMeasuredServiceTimes = (spans: readonly OtelSpan[]): MeasuredServiceTime[] =>
  [...buildOwnWorkByService(spans)]
    .map(([serviceName, ownWork]) => {
      const sorted = [...ownWork].sort((left, right) => left.ms - right.ms);
      const tail = quantile(sorted, 0.99);

      return {
        serviceName,
        requestCount: sorted.length,
        serviceTimeP50Ms: toTraceFigure(quantile(sorted, 0.5)?.ms ?? 0),
        serviceTimeP99Ms: toTraceFigure(tail?.ms ?? 0),
        p99Operation: tail?.operation ?? "",
      };
    })
    .sort((left, right) => right.serviceTimeP99Ms - left.serviceTimeP99Ms);

/** Why a service or a span gave no service time. One sentence for one cause: the preview groups by it. */
const UNTIMED = {
  serviceWaits: "The spans of these services wait for a message, and no span handles one.",
  serviceStreams:
    "Each server span of these services is a stream. A stream is not the work of one request.",
  serviceStatesNoTime: "The request spans of these services state no time.",
  serviceHasNoRequest: "These services have no span that handles a request.",
  spanIsStream: "These spans are streams. A stream is not the work of one request.",
  spanWaits: "These spans wait for a message.",
} as const;

const buildSkippedByOperation = (
  serviceName: string,
  spans: readonly OtelSpan[],
  reason: string,
): Skipped[] =>
  [...new Set(spans.map((span) => span.name))].map((operation) => {
    const count = spans.filter((span) => span.name === operation).length;
    return {
      label: `${serviceName}: ${operation}, ${String(count)} ${count === 1 ? "span" : "spans"}`,
      reason,
    };
  });

/**
 * Each service that got no service time, and each span that a timed service
 * did not count, with the reason. A call that a service made is not here: it
 * is on the board as an edge.
 */
export const buildSkippedUntimedSpans = (spans: readonly OtelSpan[]): Skipped[] => {
  const entryIds = new Set(findRequestEntrySpans(spans).map((span) => span.spanId));
  const serviceNames = [...new Set(spans.map((span) => span.serviceName))];

  return serviceNames.flatMap((serviceName): Skipped[] => {
    const own = spans.filter((span) => span.serviceName === serviceName);
    const counted = own.filter((span) => entryIds.has(span.spanId));
    const streams = own.filter((span) => span.kind === "server" && span.isStream);
    const receives = own.filter(isReceive);

    if (counted.some((span) => span.durationMs !== undefined)) {
      return [
        ...buildSkippedByOperation(serviceName, streams, UNTIMED.spanIsStream),
        ...buildSkippedByOperation(serviceName, receives, UNTIMED.spanWaits),
      ];
    }

    const reason =
      counted.length > 0
        ? UNTIMED.serviceStatesNoTime
        : receives.length > 0
          ? UNTIMED.serviceWaits
          : streams.length > 0
            ? UNTIMED.serviceStreams
            : UNTIMED.serviceHasNoRequest;

    return [{ label: serviceName, reason }];
  });
};
