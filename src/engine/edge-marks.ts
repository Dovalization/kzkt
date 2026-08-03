import type { Edge, EdgeState } from "./schema";

/**
 * WHICH marks an edge carries, in the order they are drawn.
 *
 * Separate from `edge-geometry`, which answers where they go. That split is what
 * lets the row be indexed: geometry takes a slot number and knows nothing about
 * findings or traffic classes, and this takes the document and knows nothing
 * about curves.
 *
 * In `engine/` rather than `render/` because every one of these is a fact about
 * the design, and three layers need the same answer — the discs, the glyphs
 * knocked out of them, and the hit test. `flowKindsOf` moved here with it: it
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
export type EdgeMarkKind = "finding" | "async";

/**
 * Which kinds of traffic are actually MOVING on an edge.
 *
 * `Edge.carries` is a declaration and this is the consequence of it: a class the
 * edge does not carry contributes no rate, so reading the solver's per-class
 * breakdown answers the same question and answers it about the traffic rather
 * than about the field. It also gets two cases right that set membership does
 * not — `carries` omitted means "all of them", and a class carried at zero rps
 * is not flowing.
 *
 * `writeClasses` rather than the workload, because that is the whole of what
 * this needs. It is keyed on `TrafficClass.kind`, so it survives a workload
 * calling its class `writes` or `mutations` — the same reason
 * `cache.on-write-path` is keyed on kind and not on a name.
 */
export interface FlowKinds {
  reads: boolean;
  writes: boolean;
}

export const flowKindsOf = (state: EdgeState, writeClasses: ReadonlySet<string>): FlowKinds => {
  // No breakdown is the single-class case, which is a read unless told otherwise
  // — the same default `TrafficClass.kind` itself takes.
  if (!state.byClass) return { reads: true, writes: false };

  return Object.entries(state.byClass).reduce<FlowKinds>(
    (kinds, [classId, rates]) =>
      rates.attemptedRps <= 0
        ? kinds
        : writeClasses.has(classId)
          ? { ...kinds, writes: true }
          : { ...kinds, reads: true },
    { reads: false, writes: false },
  );
};

/**
 * Every mark one edge is carrying, packed.
 *
 * Each is the NOTABLE half of a question whose ordinary answer is drawn as
 * nothing at all: a rule fired, the call is asynchronous, the traffic includes
 * writes. Sync and read-only get no mark, because a mark on every edge marks
 * none of them — the argument `statusBadgesFor` already makes for a healthy
 * node's empty badge row. Absence is half the encoding.
 *
 * PACKED rather than slotted, matching the node badge row: an absent mark must
 * not leave a hole where it would have been. The cost is the one that row
 * already accepts — an edge that gains a finding shifts its other marks along by
 * one — and the anchor is what keeps it small, since slot 0 sits exactly where a
 * lone mark sits and only the marks after it move.
 */
export const edgeMarksFor = (edge: Edge, hasFinding: boolean): EdgeMarkKind[] => [
  ...(hasFinding ? (["finding"] as const) : []),
  ...(edge.mode === "async" ? (["async"] as const) : []),
];
