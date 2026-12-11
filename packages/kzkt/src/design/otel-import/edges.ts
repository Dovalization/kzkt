import { getDependencyMapping } from "./component-mapping";

import type { OtelSpan } from "./trace";

/**
 * Service-to-service edges, from a fact a trace states outright: a span's
 * parent in a different service is a call across the boundary. Kubernetes
 * manifests can say two workloads call each other; only a trace says how often.
 *
 * `buildInvocationsByService` is exported because `dependencies.ts` divides by the
 * identical count — the same number asked for twice, not an early extraction.
 */

export interface InferredServiceEdge {
  from: string;
  to: string;
  /**
   * Downstream calls to `to` per inbound call to `from` — one ratio across the
   * whole batch, not a per-trace average. `1` is pass-through, which is the
   * constant Kubernetes import uses where this pipeline measures.
   */
  fanout: number;
  /** A producer span with a consumer span as its child is a message, not a request. */
  mode: "sync" | "async";
}

export const toSpanById = (spans: readonly OtelSpan[]): ReadonlyMap<string, OtelSpan> =>
  new Map(spans.map((span) => [span.spanId, span]));

/**
 * Whether `span`'s parent is in the same service — an internal call, not a
 * boundary. Callers use the NEGATION: was this span entered from outside its
 * own service, which a missing or unresolvable parent also answers yes to.
 */
export const hasSameServiceParent = (
  span: OtelSpan,
  spanById: ReadonlyMap<string, OtelSpan>,
): boolean => {
  if (span.parentSpanId === undefined) return false;
  const parent = spanById.get(span.parentSpanId);
  return parent !== undefined && parent.serviceName === span.serviceName;
};

/**
 * The parent a cross-service edge is attributed to, present only when it
 * resolves within this batch AND belongs to another service. A `parentSpanId`
 * naming a span outside the batch is a call this pipeline did not capture both
 * ends of, not one to invent an edge for.
 */
const toCrossServiceParent = (
  span: OtelSpan,
  spanById: ReadonlyMap<string, OtelSpan>,
): OtelSpan | undefined => {
  if (span.parentSpanId === undefined) return undefined;
  const parent = spanById.get(span.parentSpanId);
  return parent && parent.serviceName !== span.serviceName ? parent : undefined;
};

const namesKnownBroker = (span: OtelSpan): boolean => {
  const mapping = getDependencyMapping(span.attributes);
  return mapping?.kind === "messaging" && mapping.componentId !== undefined;
};

/**
 * A call or a message that the service starts with no request above it: a
 * timer, a poll, a flag lookup at startup.
 */
const startsOwnCall = (span: OtelSpan): boolean =>
  span.parentSpanId === undefined && (span.kind === "client" || span.kind === "producer");

/**
 * How many times each service was entered from outside itself. A root span
 * counts the same as one whose parent is in another service, since both mean
 * the call arrived from outside. An internal span is a sub-operation rather
 * than a fresh call, and counts for neither an edge nor an invocation.
 *
 * A call that the service starts on its own is not an entry, so it does not
 * count. `cart` of the OpenTelemetry demo served four requests and made one
 * such call to `flagd`. The count was five, so its four calls to the cache
 * read as a fanout of 0.8, and the board gave the cache 0.1 rps against an
 * observed 0.125.
 *
 * A service that no request enters is the exception. Its own calls are all
 * that it does, so they are its count.
 */
export function buildInvocationsByService(spans: readonly OtelSpan[]): ReadonlyMap<string, number> {
  const spanById = toSpanById(spans);
  const entries = new Map<string, number>();
  const ownCalls = new Map<string, number>();

  spans.forEach((span) => {
    if (hasSameServiceParent(span, spanById)) return;

    const counts = startsOwnCall(span) ? ownCalls : entries;
    counts.set(span.serviceName, (counts.get(span.serviceName) ?? 0) + 1);
  });

  return new Map([...ownCalls, ...entries]);
}

/**
 * The service with the most spans entered with no captured parent — the
 * positive analogue of `kubernetes-import`'s `entryPointWorkloads`, which
 * infers by absence instead. `undefined` for an empty batch.
 *
 * Narrower than `buildInvocationsByService` on purpose: a CROSS-SERVICE parent means
 * the call came from a service this batch captured, which is a real edge rather
 * than evidence of being the entry point.
 */
export function findEntryServiceName(spans: readonly OtelSpan[]): string | undefined {
  const spanById = toSpanById(spans);
  const rootSpanCounts = new Map<string, number>();

  spans.forEach((span) => {
    const hasCapturedParent = span.parentSpanId !== undefined && spanById.has(span.parentSpanId);
    if (hasCapturedParent) return;
    rootSpanCounts.set(span.serviceName, (rootSpanCounts.get(span.serviceName) ?? 0) + 1);
  });

  const mostCalledFromOutside = [...rootSpanCounts.entries()].reduce<
    { serviceName: string; count: number } | undefined
  >(
    (best, [serviceName, count]) => (best && best.count >= count ? best : { serviceName, count }),
    undefined,
  );

  return mostCalledFromOutside?.serviceName;
}

/**
 * Every service-to-service edge this trace batch states, with a fanout ratio
 * per pair.
 *
 * The denominator is never zero for a pair this function actually returns,
 * and not by a guard: `callCounts` only gains a `from->to` entry when some
 * span's `toCrossServiceParent` resolves to a real span belonging to `from`.
 * That parent span is itself one of `spans`, so it was itself walked by
 * `buildInvocationsByService` — and any chain of same-service parents is finite and
 * can only end at a span with no parent, an unresolvable one, or a
 * cross-service one. Each of those is an entry into `from` or a call that
 * `from` starts on its own, and `buildInvocationsByService` gives a service with no
 * entry the count of its own calls. So `from` always has a count of at least
 * one by the time a pair naming it as caller exists at all.
 *
 * A producer span with a consumer span as its child is a message. When one of
 * the two names a broker that the import knows, `inferDependencies` makes the
 * two edges through that broker, and a direct edge here would count the
 * message twice. With no such broker, the direct edge stays and is
 * asynchronous.
 */
export function inferEdges(spans: readonly OtelSpan[]): InferredServiceEdge[] {
  const spanById = toSpanById(spans);
  const invocationCounts = buildInvocationsByService(spans);
  const callCounts = new Map<string, Omit<InferredServiceEdge, "fanout"> & { count: number }>();

  spans.forEach((span) => {
    const parent = toCrossServiceParent(span, spanById);
    if (!parent) return;

    const isMessage = parent.kind === "producer" && span.kind === "consumer";
    if (isMessage && (namesKnownBroker(parent) || namesKnownBroker(span))) return;

    const mode = isMessage ? "async" : "sync";
    const key = `${parent.serviceName}->${span.serviceName}->${mode}`;
    const counted = callCounts.get(key);
    callCounts.set(key, {
      from: parent.serviceName,
      to: span.serviceName,
      mode,
      count: (counted?.count ?? 0) + 1,
    });
  });

  return [...callCounts.values()].map(({ from, to, mode, count }) => {
    const callerInvocations = invocationCounts.get(from);
    if (callerInvocations === undefined) {
      // The house style forbids a non-null assertion, and this is better than
      // one anyway — the comment above proves this cannot happen, so a
      // silent fallback would hide a broken proof behind a plausible number
      // instead of a sentence pointing at it.
      throw new Error(`inferEdges: "${from}" has a call count but no counted invocation of it`);
    }

    return { from, to, fanout: count / callerInvocations, mode };
  });
}
