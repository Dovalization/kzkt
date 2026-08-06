import { declaredValues } from "./by-class";

import type { Edge, RetryPolicy } from "@/engine/schema";

/**
 * What the solver does not model about a given edge.
 *
 * These were findings once, ranked alongside real problems. They should not
 * have been: they fire on every design that has an async edge, forever, and no
 * edit clears them — a permanent entry in an advisory list is the nagging
 * `docs/DESIGN.md` rules out, and it inflates the one count the collapsed
 * surface shows. "3 findings" reads as three things wrong with your design, and
 * *we do not model backoff* is not one of them.
 *
 * Disclosing them is still required — CLAUDE.md is blunt that overclaiming
 * loses an engineering team permanently. So they moved rather than went: the
 * inspector prints them on the edge they are about, which is also where someone
 * would act on one.
 *
 * Copy lives here beside the predicate for the same reason `Finding.message`
 * does — what the model omits is the engine's claim to make, not the frame's.
 */
export interface ModelLimit {
  id: string;
  caption: string;
}

const MODELLED_BACKOFF: RetryPolicy["backoff"][] = ["none", undefined];

const declaresUnmodelledBackoff = (edge: Edge): boolean =>
  declaredValues<RetryPolicy>(edge.retry).some(
    (policy) => !MODELLED_BACKOFF.includes(policy.backoff) || policy.jitter === true,
  );

export const modelLimitsOf = (edge: Edge): ModelLimit[] => [
  ...(edge.circuitBreaker
    ? [
        {
          id: "circuit-breaker",
          caption:
            "A circuit breaker is declared here and none of it is modelled — not the tripping, not the fast failures while open, not the half-open probes. `openMs` is a duration, and this solver has no clock to run it against.",
        },
      ]
    : []),
  ...(edge.mode === "async"
    ? [
        {
          id: "async-latency",
          caption:
            "Async, so this is outside the caller's latency budget. What it does add — queue depth, consistency lag, load on the consumer — is real and is not modelled.",
        },
      ]
    : []),
  ...(declaresUnmodelledBackoff(edge)
    ? [
        {
          id: "retry-backoff",
          caption:
            "Backoff and jitter are declared but not modelled — there is no base delay in the schema to integrate. Backoff makes a storm slower to arrive, not smaller once it does.",
        },
      ]
    : []),
];
