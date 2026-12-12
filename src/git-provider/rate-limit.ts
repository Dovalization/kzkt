/**
 * What is left of the budget, read off a response.
 *
 * **A client that already counts**, built now rather than when it hurts. This
 * phase reads and reading is cheap; Phase 31 writes, and GitHub's *secondary*
 * limit caps content-generating requests at roughly 80 a minute and 500 an
 * hour — every commit and every ref update counts. The commit policy that has
 * to live inside that budget is Phase 31's to design, and what this phase owes
 * it is a client that can already say how much is left.
 *
 * Pure: it parses headers and decides nothing. Whether to wait is the caller's,
 * because the right answer differs between a page render that should degrade
 * and a background write that should back off.
 */

/** A minimal header bag, so this is testable without a `Response`. */
export interface HeaderLike {
  get(name: string): string | null;
}

export interface RateBudget {
  requestLimit: number;
  requestsRemaining: number;
  /** Epoch milliseconds. GitHub sends seconds; the conversion happens here. */
  resetAtMs: number;
}

const toNumber = (headers: HeaderLike, name: string): number | undefined => {
  const raw = headers.get(name);
  if (raw === null) return undefined;

  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
};

/**
 * The primary budget, or nothing when the response did not carry one.
 *
 * All three or none: a partial budget is one somebody would do arithmetic on.
 */
export const toBudget = (headers: HeaderLike): RateBudget | undefined => {
  const requestLimit = toNumber(headers, "x-ratelimit-limit");
  const requestsRemaining = toNumber(headers, "x-ratelimit-remaining");
  const reset = toNumber(headers, "x-ratelimit-reset");

  if (requestLimit === undefined || requestsRemaining === undefined || reset === undefined)
    return undefined;
  return { requestLimit, requestsRemaining, resetAtMs: reset * 1000 };
};

/**
 * How long to wait before trying again, in milliseconds, or nothing.
 *
 * Two headers say it and they are not interchangeable. `retry-after` is the
 * SECONDARY limit — the one that catches a burst of writes — and is a duration
 * in seconds. `x-ratelimit-reset` is the primary window and is a timestamp;
 * it only means "wait" when `requestsRemaining` has actually reached zero, which is why
 * a bare reset time is not enough to act on.
 *
 * Never negative: a clock that disagrees with the provider's should produce no
 * wait rather than a negative one that a caller might pass to `setTimeout`.
 */
export const getRetryAfterMs = (headers: HeaderLike, nowMs: number): number | undefined => {
  const retryAfter = toNumber(headers, "retry-after");
  if (retryAfter !== undefined) return Math.max(0, retryAfter * 1000);

  const budget = toBudget(headers);
  if (!budget || budget.requestsRemaining > 0) return undefined;

  return Math.max(0, budget.resetAtMs - nowMs);
};

/**
 * Whether a 403 is a rate limit rather than a permission problem.
 *
 * GitHub answers both with 403, which is the trap: treating an exhausted budget
 * as "you may not read this" tells the user to fix their installation when they
 * should wait ninety seconds. The two are told apart by whether the response
 * says anything about waiting.
 */
export const isRateLimited = (
  httpStatusCode: number,
  headers: HeaderLike,
  nowMs: number,
): boolean =>
  (httpStatusCode === 403 || httpStatusCode === 429) &&
  getRetryAfterMs(headers, nowMs) !== undefined;
