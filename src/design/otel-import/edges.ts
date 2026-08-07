import type { OtelSpan } from "./trace";

/**
 * Service-to-service edges, inferred from a structural fact a trace states
 * outright rather than implies: a span's parent, when that parent belongs to
 * a different service, is a call across the boundary. Kubernetes manifests
 * can say two workloads call each other; only a trace can say how often.
 *
 * `invocationCountsFor` is exported alongside `inferEdges` rather than kept
 * private to it — `dependencies.ts` needs the identical count (how many
 * times was a service entered from outside itself) for the same fanout
 * arithmetic, applied to service→dependency calls instead of
 * service→service ones. Computing the same fact once and sharing it is not
 * the pattern Rule of Three warns about extracting early; it is the same
 * number, asked for twice.
 */

export interface InferredEdge {
  from: string;
  to: string;
  /**
   * Downstream calls to `to` per inbound call to `from` — a single ratio
   * across the whole batch, not a per-trace average (`docs/MILESTONE-10.md`'s
   * gate table). `1` is pass-through, matching the constant Kubernetes import
   * has always used where this pipeline instead measures.
   */
  fanout: number;
}

const spanByIdOf = (spans: readonly OtelSpan[]): ReadonlyMap<string, OtelSpan> =>
  new Map(spans.map((span) => [span.spanId, span]));

/**
 * Whether `span`'s parent is in the same service — an internal call, not a
 * boundary this pipeline reports an edge for. `inferEdges` below uses the
 * negation of this as its actual question: did this span get entered from
 * outside its own service, which a missing or unresolvable parent also
 * answers yes to.
 */
const hasSameServiceParent = (span: OtelSpan, spanById: ReadonlyMap<string, OtelSpan>): boolean => {
  if (span.parentSpanId === undefined) return false;
  const parent = spanById.get(span.parentSpanId);
  return parent !== undefined && parent.serviceName === span.serviceName;
};

/**
 * The parent span a cross-service edge should be attributed to — present only
 * when the parent both resolves within this batch and belongs to a different
 * service. A `parentSpanId` naming a span outside the batch is a real call
 * this pipeline simply didn't capture both ends of, not a plausible one to
 * invent an edge for (invariant 6 needs two real nodes, not a guessed one).
 */
const crossServiceParentOf = (
  span: OtelSpan,
  spanById: ReadonlyMap<string, OtelSpan>,
): OtelSpan | undefined => {
  if (span.parentSpanId === undefined) return undefined;
  const parent = spanById.get(span.parentSpanId);
  return parent && parent.serviceName !== span.serviceName ? parent : undefined;
};

/**
 * How many times each service was entered from outside itself — a root span
 * (no parent at all, or a parent this batch didn't capture) counts exactly
 * the same as a span whose parent belongs to another service, because both
 * mean this call reached the service from somewhere this pipeline cannot see
 * inside of. An internal span — same-service parent — counts for neither an
 * edge nor an invocation; it is a sub-operation, not a fresh call.
 */
export function invocationCountsFor(spans: readonly OtelSpan[]): ReadonlyMap<string, number> {
  const spanById = spanByIdOf(spans);
  const counts = new Map<string, number>();

  spans.forEach((span) => {
    if (hasSameServiceParent(span, spanById)) return;
    counts.set(span.serviceName, (counts.get(span.serviceName) ?? 0) + 1);
  });

  return counts;
}

/**
 * The service with the most spans entered with no parent at all — the
 * trace-derived analogue of `kubernetes-import/edges.ts`'s
 * `entryPointWorkloads`, except positive (most called from outside the
 * batch entirely) rather than negative (nothing in the set calls it).
 * `undefined` for an empty batch — there is nothing to be the entry point of.
 *
 * Deliberately narrower than `invocationCountsFor`: a span with a
 * *cross-service* parent was still entered from outside itself, but it was
 * entered from a service THIS batch already captured, which is a real edge,
 * not evidence of being the entry point. Only "no parent, or a parent this
 * batch never captured at all" counts here.
 */
export function entryServiceFor(spans: readonly OtelSpan[]): string | undefined {
  const spanById = spanByIdOf(spans);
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
 * span's `crossServiceParentOf` resolves to a real span belonging to `from`.
 * That parent span is itself one of `spans`, so it was itself walked by
 * `invocationCountsFor` — and any chain of same-service parents is finite and
 * can only end at a span with no parent, an unresolvable one, or a
 * cross-service one, every one of which counts as an invocation of `from`.
 * So `from` always has at least one counted invocation by the time a pair
 * naming it as caller exists at all.
 */
export function inferEdges(spans: readonly OtelSpan[]): InferredEdge[] {
  const spanById = spanByIdOf(spans);
  const invocationCounts = invocationCountsFor(spans);
  const callCounts = new Map<string, number>();

  spans.forEach((span) => {
    const parent = crossServiceParentOf(span, spanById);
    if (!parent) return;

    const key = `${parent.serviceName}->${span.serviceName}`;
    callCounts.set(key, (callCounts.get(key) ?? 0) + 1);
  });

  return [...callCounts.entries()].map(([key, count]) => {
    const [from = "", to = ""] = key.split("->");

    const callerInvocations = invocationCounts.get(from);
    if (callerInvocations === undefined) {
      // The house style forbids a non-null assertion, and this is better than
      // one anyway — the comment above proves this cannot happen, so a
      // silent fallback would hide a broken proof behind a plausible number
      // instead of a sentence pointing at it.
      throw new Error(`inferEdges: "${from}" has a call count but no counted invocation of it`);
    }

    return { from, to, fanout: count / callerInvocations };
  });
}
