import type { OtelSpan } from "./trace";

/**
 * What a trace says each service's own work costs, as against what the
 * registry assumed.
 *
 * **A trace carries the two numbers the model most guesses at**, and the
 * importer read neither until now: `serviceTimeMs.p50` and `.p99` are
 * `rule_of_thumb` figures for a generic component, and every span in an export
 * states what one really took. `docs/scoping/` has the sizing argument; this is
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
 * comparison is what tells a reader whether the registry was close.
 */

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
const selfTimesByService = (spans: readonly OtelSpan[]): Map<string, number[]> => {
  const childDurationBySpan = new Map<string, number>();
  spans.forEach((span) => {
    if (span.parentSpanId === undefined || span.durationMs === undefined) return;
    childDurationBySpan.set(
      span.parentSpanId,
      (childDurationBySpan.get(span.parentSpanId) ?? 0) + span.durationMs,
    );
  });

  const byService = new Map<string, number[]>();
  spans.forEach((span) => {
    if (span.durationMs === undefined) return;

    /*
     * Clamped at zero, and the clamp is load-bearing rather than defensive.
     * Spans in one trace come from different hosts with different clocks, and
     * a child that appears to outlast its parent is ordinary skew rather than
     * a corrupt export. Dropping those samples would bias the result toward
     * whichever services happen to share a clock with their callers; keeping
     * them at zero biases it low, which is the direction that under-claims.
     */
    const self = Math.max(0, span.durationMs - (childDurationBySpan.get(span.spanId) ?? 0));
    byService.set(span.serviceName, [...(byService.get(span.serviceName) ?? []), self]);
  });

  return byService;
};

/**
 * Nearest-rank, on a sorted copy.
 *
 * No interpolation: with a handful of spans an interpolated quantile invents a
 * value between two real observations, and every number here is meant to be
 * one somebody's system actually produced.
 */
const quantile = (sorted: readonly number[], probability: number): number =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * probability))] ?? 0;

export interface ObservedServiceTime {
  serviceName: string;
  /** How many spans the pair was taken from. One is not a distribution. */
  samples: number;
  p50Ms: number;
  p99Ms: number;
}

/**
 * Every service the export timed, with the pair its spans actually show.
 *
 * Services whose spans carried no usable timestamps are absent rather than
 * reported at zero — the same reading `parseTraces` gives a resource with no
 * `service.name`, for the same reason: nothing here claimed to time them, so
 * there is nothing to say about them.
 */
export const observedServiceTimes = (spans: readonly OtelSpan[]): ObservedServiceTime[] =>
  [...selfTimesByService(spans)]
    .map(([serviceName, selfTimes]) => {
      const sorted = [...selfTimes].sort((left, right) => left - right);
      return {
        serviceName,
        samples: sorted.length,
        p50Ms: quantile(sorted, 0.5),
        p99Ms: quantile(sorted, 0.99),
      };
    })
    .sort((left, right) => right.p99Ms - left.p99Ms);
