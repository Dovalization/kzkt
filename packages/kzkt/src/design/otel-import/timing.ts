import { messagingOperation } from "./component-mapping";
import { toTraceFigure } from "./figure";

import type { OtelSpan } from "./trace";
import type { Skipped } from "kzkt/design/import-result";

/**
 * What a trace says each service's own work costs, as against what the
 * registry assumed.
 *
 * **A trace carries the two numbers the model most guesses at**, and the
 * importer read neither until now: `serviceTimeMs.p50` and `.p99` are
 * `rule_of_thumb` figures for a generic component, and every span in an export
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
  span.kind === "consumer" && messagingOperation(span.attributes) === "receive";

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

/** The internal spans below a set of spans, in the same service, with the set itself. */
const withInternalSpansBelow = (
  frontier: readonly OtelSpan[],
  found: ReadonlySet<string>,
  internalByParent: ReadonlyMap<string, readonly OtelSpan[]>,
): ReadonlySet<string> => {
  const next = frontier
    .flatMap((span) => internalByParent.get(span.spanId) ?? [])
    .filter((span) => !found.has(span.spanId));

  return next.length === 0
    ? found
    : withInternalSpansBelow(
        next,
        new Set([...found, ...next.map((span) => span.spanId)]),
        internalByParent,
      );
};

/**
 * The spans whose duration is the work of a request, by id.
 *
 * A server span counts, and so does a consumer span that handles a message. An
 * internal span counts when one of those is above it in the same service. A
 * span with no kind counts, because an export that states no kind was always
 * read as own work.
 *
 * **What this leaves out, measured.** A `client` or `producer` span is a call
 * the service MADE: its duration is the far end plus the wire. A 600-span
 * export where `checkout-api` emitted one server span and three client spans
 * per trace reported a p50 of 4.3ms against a true 18ms, because 360 of its 480
 * samples were calls to postgres, redis and kafka. scope-competitor-hands-on §18.
 *
 * An internal span with no request above it is the other case. The root span
 * of the demo's accounting service starts before the consumer waits for a
 * message, so 950.7 ms of wait read as its p50, and the `documentLoad` span of
 * a browser gave `frontend-web` 1,360.2 ms the same way (A56).
 *
 * What this does NOT do is give a client span's duration to the dependency it
 * timed. A caller's view of a dependency includes the wire, which is not the
 * same quantity as the dependency's own `serviceTimeMs`.
 */
const requestWorkSpanIds = (spans: readonly OtelSpan[]): ReadonlySet<string> => {
  const spanById = new Map(spans.map((span) => [span.spanId, span]));
  const internalByParent = new Map<string, OtelSpan[]>();

  spans.forEach((span) => {
    if (span.kind !== "internal" || span.parentSpanId === undefined) return;
    if (spanById.get(span.parentSpanId)?.serviceName !== span.serviceName) return;

    internalByParent.set(span.parentSpanId, [
      ...(internalByParent.get(span.parentSpanId) ?? []),
      span,
    ]);
  });

  const entries = spans.filter((span) => handlesRequest(span) || span.kind === "unspecified");

  return withInternalSpansBelow(
    entries,
    new Set(entries.map((span) => span.spanId)),
    internalByParent,
  );
};

interface SelfTime {
  ms: number;
  /** The name of the span, for the preview. */
  operation: string;
}

/**
 * A span's own work: its duration, less what it spent waiting on the calls it
 * made.
 *
 * The standard exclusive-time computation, and the only one that answers the
 * question the model asks. `serviceTimeMs` is "latency when comfortably below
 * saturation" for the component ITSELF — a span's raw duration is that plus
 * every downstream hop, which is the number `latencyMs` already walks and
 * would be double-counted if it were fed back in as service time.
 *
 * Direct children only. A grandchild's time is already inside its parent's
 * duration, so subtracting it again would take it off twice.
 */
const selfTimesByService = (spans: readonly OtelSpan[]): Map<string, SelfTime[]> => {
  const childDurationBySpan = new Map<string, number>();
  spans.forEach((span) => {
    if (span.parentSpanId === undefined || span.durationMs === undefined) return;
    childDurationBySpan.set(
      span.parentSpanId,
      (childDurationBySpan.get(span.parentSpanId) ?? 0) + span.durationMs,
    );
  });

  const requestWork = requestWorkSpanIds(spans);
  const byService = new Map<string, SelfTime[]>();
  spans.forEach((span) => {
    if (span.durationMs === undefined) return;
    if (!requestWork.has(span.spanId)) return;

    /*
     * Clamped at zero, and the clamp is load-bearing rather than defensive.
     * Spans in one trace come from different hosts with different clocks, and
     * a child that appears to outlast its parent is ordinary skew rather than
     * a corrupt export. Dropping those samples would bias the result toward
     * whichever services happen to share a clock with their callers; keeping
     * them at zero biases it low, which is the direction that under-claims.
     */
    const ms = Math.max(0, span.durationMs - (childDurationBySpan.get(span.spanId) ?? 0));
    byService.set(span.serviceName, [
      ...(byService.get(span.serviceName) ?? []),
      { ms, operation: span.name },
    ]);
  });

  return byService;
};

/**
 * How many spans a tail needs before it is one.
 *
 * Nearest-rank puts the p99 at `floor(n × 0.99)`, so below a hundred samples
 * the "p99" IS the largest thing observed — the maximum of a small draw, which
 * systematically understates a tail because the slow one percent has not
 * happened yet. Understating a tail is the flattering direction, and flattering
 * is the specific failure this tool cannot afford: somebody checks one number
 * against production, finds it optimistic, and never opens it again.
 *
 * The median has no such bias, so it carries no threshold. A median of nine
 * spans is a weak median; a p99 of nine spans is not a p99.
 *
 * Exported because the import preview has to SAY which rows were withheld and
 * why, and a second `100` in the UI is the drift this codebase keeps finding.
 */
export const TAIL_SAMPLE_FLOOR = 100;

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

export interface ObservedServiceTime {
  serviceName: string;
  /** How many spans the pair was taken from. One is not a distribution. */
  samples: number;
  p50Ms: number;
  p99Ms: number;
  /** The name of the span that is the p99. A stream that the import did not prove shows here. */
  p99Operation: string;
}

/**
 * Every service the export timed, with the pair its spans actually show.
 *
 * Services with no span that counts are absent rather than reported at zero,
 * and `untimedSpans` says why for each one.
 */
export const observedServiceTimes = (spans: readonly OtelSpan[]): ObservedServiceTime[] =>
  [...selfTimesByService(spans)]
    .map(([serviceName, selfTimes]) => {
      const sorted = [...selfTimes].sort((left, right) => left.ms - right.ms);
      const tail = quantile(sorted, 0.99);

      return {
        serviceName,
        samples: sorted.length,
        p50Ms: toTraceFigure(quantile(sorted, 0.5)?.ms ?? 0),
        p99Ms: toTraceFigure(tail?.ms ?? 0),
        p99Operation: tail?.operation ?? "",
      };
    })
    .sort((left, right) => right.p99Ms - left.p99Ms);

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

const countedByOperation = (
  serviceName: string,
  spans: readonly OtelSpan[],
  reason: string,
): Skipped[] =>
  [...new Set(spans.map((span) => span.name))].map((operation) => {
    const count = spans.filter((span) => span.name === operation).length;
    return {
      name: `${serviceName}: ${operation}, ${String(count)} ${count === 1 ? "span" : "spans"}`,
      reason,
    };
  });

/**
 * Each service that got no service time, and each span that a timed service
 * did not count, with the reason. A call that a service made is not here: it
 * is on the board as an edge.
 */
export const untimedSpans = (spans: readonly OtelSpan[]): Skipped[] => {
  const requestWork = requestWorkSpanIds(spans);
  const serviceNames = [...new Set(spans.map((span) => span.serviceName))];

  return serviceNames.flatMap((serviceName): Skipped[] => {
    const own = spans.filter((span) => span.serviceName === serviceName);
    const counted = own.filter((span) => requestWork.has(span.spanId));
    const streams = own.filter((span) => span.kind === "server" && span.isStream);
    const receives = own.filter(isReceive);

    if (counted.some((span) => span.durationMs !== undefined)) {
      return [
        ...countedByOperation(serviceName, streams, UNTIMED.spanIsStream),
        ...countedByOperation(serviceName, receives, UNTIMED.spanWaits),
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

    return [{ name: serviceName, reason }];
  });
};
