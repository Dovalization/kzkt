import { listDeclaredValues } from "kzkt/simulation/solver";

import { hasWaypoints } from "@/board/edge-attachments";

import type { Edge, EdgeRoute, RetryPolicy } from "kzkt/design/design";

/**
 * What an edge was told to do, as label and value.
 *
 * **Panel content, not board content, and that distinction was expensive.** An
 * earlier build drew these on the board as a per-edge chip, on
 * ADR-021's argument that "a reader who cannot see the fan-out
 * cannot see why the design fails". It was built, measured against the corpus
 * and dropped: 25 of 29 declared fan-outs are `1`, the rule that fires on a
 * fan-out already states the fact with its repair attached, and the effect is
 * drawn downstream anyway. Phase 44 has the full accounting.
 *
 * What survived is the reading itself, in the one place it was always useful —
 * the panel that opens on the edge you are pointing at.
 */

export interface EdgeDeclarationRow {
  label: string;
  value: string;
  /**
   * Whether the edge actually SETS this, as opposed to falling back.
   *
   * The panel dims what is unset, which is the rule the marks already follow —
   * absence is half the encoding. Without it a column of bright `none`s reads
   * as five equally weighted facts, and the one or two the author chose stop
   * standing out at all.
   */
  isDeclared: boolean;
  /**
   * A retry with no timeout: a call that may be attempted N times with no bound
   * on any one of them. `retry.storm` and `sync.no-timeout-into-saturated`
   * are both about this pairing, so it is marked rather than left looking like
   * any other absence.
   */
  isHazard?: boolean;
}

/**
 * Trailing zeroes dropped, because a fan-out below one is how batching is
 * spelled — `0.01` means a hundred events per downstream job — and `×0.01`
 * padded to a fixed width would read as a precision the field does not have.
 */
const format = (value: number): string =>
  Number.isInteger(value) ? value.toString() : parseFloat(value.toFixed(2)).toString();

/**
 * A multiplier as it reads, collapsing the per-segment case to a range.
 *
 * A range rather than a representative value when segments disagree: picking
 * one would be picking a segment to be honest about, and `byRequestClass` exists
 * precisely because a timeline write fans out to every follower while the read
 * of the same data does not.
 */
const describeMultiplier = (values: readonly number[]): string => {
  const low = Math.min(...values);
  const high = Math.max(...values);

  return low === high ? `×${format(low)}` : `×${format(low)}–${format(high)}`;
};

/**
 * A share reads as a percentage, which is what the inspector calls it too — and
 * it is where the two coefficients are told apart in words rather than by which
 * row they happen to sit on. They are NOT one field: `edgeReach` reads `share`
 * and deliberately not `fanout`, so the same number in each produces the same
 * load and a different p99. Phase 44
 */
const describeShare = (values: readonly number[]): string => {
  const low = Math.min(...values) * 100;
  const high = Math.max(...values) * 100;

  return low === high ? `${format(low)}%` : `${format(low)}–${format(high)}%`;
};

/**
 * Every field this edge declares, one per row — including the ones it does not
 * set, which is the opposite of what the board does with the same facts.
 *
 * A user who opened this asked to be told everything. `timeout none` is the
 * line the corpus's headline rules fire on, so an absence is a row here where
 * on the board it would be silence.
 */
const describeBreaker = (breaker: NonNullable<Edge["circuitBreaker"]>): string => {
  if (breaker.openShare !== undefined) return `open share ${format(breaker.openShare * 100)}%`;
  if (breaker.errorRateThreshold !== undefined)
    return `opens at ${format(breaker.errorRateThreshold * 100)}%`;
  return "declared";
};

export const buildEdgeDeclarationRows = (
  edge: Edge,
  route: EdgeRoute | undefined,
): EdgeDeclarationRow[] => {
  const fanout = listDeclaredValues<number>(edge.fanout);
  const share = listDeclaredValues<number>(edge.trafficShare);
  const attempts = listDeclaredValues<RetryPolicy>(edge.retry).map((policy) => policy.attempts);
  const timeouts = listDeclaredValues<number>(edge.timeoutMs);
  const breaker = edge.circuitBreaker;
  const hasRetries = attempts.some((value) => value > 1);
  const hasFanOut = fanout.some((value) => value !== 1);
  const networkMs = edge.networkMs ?? 0;
  const bendCount = route?.waypoints?.length ?? 0;
  /*
   * A budget at or inside the round trip is a call that cannot succeed — the
   * far end never gets a chance to answer, so every request on this edge times
   * out. It is the ordinary failure of a timeout measured in one region and
   * then deployed across an ocean, which is why it is a hazard here rather than
   * something only the solver's error rate would reveal.
   */
  const isBudgetInsideTheWire = timeouts.some((value) => value <= networkMs);

  return [
    {
      label: "call",
      value: edge.mode === "async" && edge.awaited ? "async, awaited" : edge.mode,
      isDeclared: true,
    },
    {
      label: "fan-out",
      value: hasFanOut ? describeMultiplier(fanout) : "×1",
      isDeclared: hasFanOut,
    },
    {
      label: "share",
      value: share.length > 0 ? describeShare(share) : "all",
      isDeclared: share.length > 0,
    },
    {
      label: "attempts",
      value: hasRetries ? describeMultiplier(attempts) : "none",
      isDeclared: hasRetries,
    },
    {
      label: "network",
      value: edge.networkMs === undefined ? "same rack" : `${format(edge.networkMs)}ms`,
      isDeclared: edge.networkMs !== undefined,
    },
    {
      label: "timeout",
      value: timeouts.length > 0 ? timeouts.map((value) => `${format(value)}ms`).join("–") : "none",
      isDeclared: timeouts.length > 0,
      ...((timeouts.length === 0 && hasRetries) || isBudgetInsideTheWire ? { isHazard: true } : {}),
    },
    ...(breaker === undefined
      ? []
      : [
          {
            label: "breaker",
            value: describeBreaker(breaker),
            isDeclared: true,
          },
        ]),
    ...(edge.fallback === undefined
      ? []
      : [{ label: "fallback", value: edge.fallback, isDeclared: true }]),
    ...(edge.carries === undefined
      ? []
      : [{ label: "carries", value: edge.carries.join(", "), isDeclared: true }]),
    /*
     * Who shaped this line, which is the one thing about an edge the board
     * cannot otherwise be asked.
     *
     * **A row rather than a mark, and that is the third placement tried.** At
     * the ends the two sides are not symmetrical — a `from` end has a port disc
     * to restate and a `to` end has an arrowhead that must not be touched. In
     * the middle it lost the hit test to the line beneath it, so pointing at the
     * mark opened the edge's own panel instead of the mark's, and it interrupted
     * the line it was describing. Here it costs no board pixels, cannot compete
     * with anything for a hover, and sits in the panel a user already opens to
     * ask what an edge is doing.
     *
     * **Two rows, because two things can be the user's.** ADR-039: an end with a
     * chosen port is yours, and a bend is a bend whoever wrote it — the user by a
     * segment drag, or an arrange, which writes a route for an edge it subdivided.
     * The row said `yours` for any bend until 2026-09-10, on the claim that the router
     * never writes one; the layout does, so a re-laid board read as hand-shaped.
     */
    {
      label: "ports",
      value:
        route?.from?.slot !== undefined || route?.to?.slot !== undefined ? "yours" : "automatic",
      isDeclared: route?.from?.slot !== undefined || route?.to?.slot !== undefined,
    },
    {
      label: "waypoints",
      value: bendCount > 0 ? String(bendCount) : "none",
      isDeclared: hasWaypoints(route),
    },
  ];
};
