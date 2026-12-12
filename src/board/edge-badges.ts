import { roundedLatencyMs } from "@/shared/lib/format";

import type { Edge } from "kzkt/design/design";
import type { EdgeState } from "kzkt/simulation/output";

/**
 * WHICH marks an edge carries, in the order they are drawn.
 *
 * Separate from `edge-geometry`, which answers where they go. That split is what
 * lets the row be indexed: geometry takes a slot number and knows nothing about
 * findings or traffic segments, and this takes the document and knows nothing
 * about curves.
 *
 * In `board/` rather than `render/` because every one of these is a fact about
 * the design, and three layers need the same answer — the discs, the glyphs
 * knocked out of them, and the hit test. `getFlowKinds` moved here with it: it
 * reads an `EdgeState` and returns booleans, and there was never anything
 * renderer-specific about that.
 */

/**
 * The order is the drawing order, and it is fixed rather than sorted.
 *
 * Findings first because a rule that fired outranks a property of the design,
 * and slot 0 is the one that never moves.
 *
 * There is no `write` here on purpose. A "carries writes" disc was designed and
 * dropped in favour of giving write traffic its own dash track, which says the
 * same thing by showing the writes MOVING — and can then colour that track by
 * how the writes themselves are faring, which no point mark can do.
 */
export type EdgeBadgeKind = "finding" | "async" | "awaited";

/**
 * Which kinds of traffic are actually MOVING on an edge.
 *
 * `Edge.carries` is a declaration and this is the consequence of it: a segment
 * the edge does not carry contributes no rate, so reading the solver's
 * per-segment breakdown answers the same question and answers it about the
 * traffic rather than about the field. It also gets two cases right that set
 * membership does not — `carries` omitted means "all of them", and a segment
 * carried at zero rps is not flowing.
 *
 * `writeRequestClassIds` rather than the workload, because that is the whole of
 * what this needs. It is keyed on `RequestClass.kind`, so it survives a
 * workload calling its segment `writes` or `mutations` — the same reason
 * `cache.on-write-path` is keyed on kind and not on a name.
 */
export interface FlowKinds {
  hasReads: boolean;
  hasWrites: boolean;
}

export const getFlowKinds = (
  state: EdgeState,
  writeRequestClassIds: ReadonlySet<string>,
): FlowKinds => {
  // No breakdown is the single-segment case, which is a read unless told
  // otherwise — the same default `RequestClass.kind` itself takes.
  if (!state.byRequestClass) return { hasReads: true, hasWrites: false };

  return Object.entries(state.byRequestClass).reduce<FlowKinds>(
    (kinds, [requestClassId, rates]) =>
      rates.attemptedRps <= 0
        ? kinds
        : writeRequestClassIds.has(requestClassId)
          ? { ...kinds, hasWrites: true }
          : { ...kinds, hasReads: true },
    { hasReads: false, hasWrites: false },
  );
};

/**
 * One dash track: which kind of traffic it is, and how that traffic is faring.
 *
 * The health is the track's OWN, aggregated over the segments of that kind,
 * which is the whole point of drawing two. An edge has one headline
 * `timeoutRate` and one `amplification`, and both average across every
 * segment it carries — so a cache edge whose writes are timing out while its
 * reads sail through reports a single blended number and cannot say which
 * half is which.
 *
 * `timeoutRate` is attempt-weighted within the kind, the same weighting the
 * headline uses across all of them. `amplification` is the ratio the segment
 * breakdown already carries; no solver change was needed for it.
 *
 * `attemptedRps` is the same story: `getFlowTracks` already sums it per kind to
 * test `amplification`'s denominator, and it used to end there — computed and
 * discarded, the way `callerWaitMs` was before `setsCallerWait`. Kept instead,
 * for the hover panel that names each track's own rate rather than the edge's
 * blended one.
 */
export interface FlowTrack {
  kind: "read" | "write";
  /** Fraction of this kind's attempts that time out, 0 to 1. */
  timeoutRate: number;
  /** Attempted over base for this kind. 1 is a call tried once. */
  amplification: number;
  /** This kind's own attempted rate, retries included — matches `timeoutRate`'s weighting. */
  attemptedRps: number;
}

/**
 * The tracks an edge draws, in the order they are drawn.
 *
 * Reads first, because reads run ON the curve and writes on the offset track —
 * so a read-only edge looks exactly as it did before there were tracks, and a
 * write track is a thing that APPEARS. Absence is half the encoding here as it
 * is on the badges.
 *
 * A kind with nothing moving gets no track. That is what makes unticking a
 * segment in the edge panel visible on the board: `carries` is a declaration,
 * and this follows the rates, so routing writes around a cache removes the
 * write track.
 */
export const getFlowTracks = (
  state: EdgeState,
  writeRequestClassIds: ReadonlySet<string>,
): FlowTrack[] => {
  // The single-segment case carries no breakdown, so the edge's own headline
  // IS the one track's health — there is nothing to average over.
  if (!state.byRequestClass) {
    return [
      {
        kind: "read",
        timeoutRate: state.timeoutRate,
        amplification: state.amplification,
        attemptedRps: state.attemptedRps,
      },
    ];
  }

  const entries = Object.entries(state.byRequestClass);

  return (["read", "write"] as const).flatMap((kind) => {
    const ofKind = entries.filter(
      ([requestClassId, rates]) =>
        rates.attemptedRps > 0 && writeRequestClassIds.has(requestClassId) === (kind === "write"),
    );
    const attempted = ofKind.reduce((sum, [, rates]) => sum + rates.attemptedRps, 0);
    if (attempted <= 0) return [];

    const base = ofKind.reduce((sum, [, rates]) => sum + rates.baseRps, 0);

    return [
      {
        kind,
        timeoutRate:
          ofKind.reduce((sum, [, rates]) => sum + rates.timeoutRate * rates.attemptedRps, 0) /
          attempted,
        amplification: base > 0 ? attempted / base : 1,
        attemptedRps: attempted,
      },
    ];
  });
};

/**
 * Every mark one edge is carrying, packed.
 *
 * Each is the NOTABLE half of a question whose ordinary answer is drawn as
 * nothing at all: a rule fired, the call is asynchronous, the traffic includes
 * writes. Sync and read-only get no mark, because a mark on every edge marks
 * none of them — the argument `buildStatusBadges` already makes for a healthy
 * node's empty badge row. Absence is half the encoding.
 *
 * PACKED rather than slotted, matching the node badge row: an absent mark must
 * not leave a hole where it would have been. The cost is the one that row
 * already accepts — an edge that gains a finding shifts its other marks along by
 * one — and the anchor is what keeps it small, since slot 0 sits exactly where a
 * lone mark sits and only the marks after it move.
 */
export const buildEdgeBadgeKinds = (edge: Edge, hasFinding: boolean): EdgeBadgeKind[] => [
  ...(hasFinding ? (["finding"] as const) : []),
  ...(edge.mode !== "async" ? [] : edge.awaited ? (["awaited"] as const) : (["async"] as const)),
];

/*
 * `awaited` is its own mark because the async one was a LIE about it.
 *
 * An async edge the caller genuinely waits on — request/reply over a queue —
 * widens `DesignIndex.awaitedEdges` and is treated by the latency walk
 * exactly as if it were synchronous. It can sit on the critical path. The async
 * disc says "the caller hands this off and does not wait", which was the one
 * place the board and the solver actively contradicted each other rather than
 * merely omitting something.
 */

/**
 * What an edge says about ITSELF, in the order it is drawn beside the line.
 *
 * Here rather than in `render/` for the reason the marks above are: every one
 * of these is a fact about the design, and the renderer's job is to place text
 * it is handed rather than to decide what text there is.
 *
 * **Both are authored rather than derived**, which is what earns them a place
 * the edge chip could not. Phase 44 built that chip — a pill
 * naming `fanout`, `retry` and a missing timeout — and dropped it on four
 * counts, the sharpest being that 25 of the corpus's 29 `fanout` declarations
 * are `1`: a mark that says nothing on 86% of edges. The rule it leaves behind
 * is that **anything worth seeing on an edge already raises a rule**.
 *
 * These two are the exception that proves it, and they pass the same test
 * twice. `fetch line items` is not a verdict and no rule will ever say it.
 * Neither is `+70ms`: a cross-region hop is a legitimate design rather than a
 * defect, so nothing should fire on the number itself — what fires is a timeout
 * that cannot fit inside it, which is a different claim and belongs to
 * `network.timeout-inside-the-round-trip`.
 *
 * And both appear only where somebody typed one, which is the density control a
 * derived annotation cannot have. The chip drew on every edge because it could.
 */
export interface EdgeAnnotation {
  /** Stable across renders, so a pooled `Text` follows its own annotation. */
  key: "label" | "network";
  text: string;
}

export const buildEdgeAnnotations = (edge: Edge): EdgeAnnotation[] => [
  ...(edge.label === undefined ? [] : [{ key: "label" as const, text: edge.label }]),
  /*
   * `+`, because it is a cost ON TOP of whatever the far end takes — the one
   * thing a bare `70ms` beside a line would not say.
   *
   * Zero is not drawn, and not because it is falsy: a hop declared at zero says
   * exactly what an undeclared one says, so drawing it would put a mark on the
   * board for a statement with no content.
   */
  ...(edge.networkMs
    ? [{ key: "network" as const, text: `+${roundedLatencyMs(edge.networkMs)}ms` }]
    : []),
];
