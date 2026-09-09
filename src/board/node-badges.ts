import {
  ERROR_FLOOR,
  formatErrorRate,
  formatRps,
  isFailing,
  shedFraction,
} from "@/shared/lib/format";

import { type CardRow, FAULT_MARKS, formatIfAbove } from "./node-figures";

import type { NodeStatus } from "kzkt/primitives";
import type { Severity } from "kzkt/registry/rule";
import type { Finding, NodeState } from "kzkt/simulation/output";

/**
 * The marks UNDER a card, and how bad each one is.
 *
 * Separate from `node-figures` along the seam the geometry already uses:
 * `node-geometry` is what is inside the card and `node-frame` is the bands that
 * frame it. Same division here — `node-figures` decides what the card's BODY
 * says, and this decides what the row below it says.
 *
 * Everything here is about severity and grouping, which the body rows know
 * nothing about, and the level vocabulary has one home rather than being a
 * thing the renderer inferred from a label.
 */

/**
 * The figure that used to be a separate `shed`/`queued` mark, now carried on the
 * status badge itself.
 *
 * Both were dropped as marks of their own because neither was a second fact: `shed` is
 * already folded into `errorRate` — `combineFailures(baseErrorRate, shedRate)` in
 * `solver/edge.ts` — and `queued` overlaps `queueing`'s own `inFlightRatio >= 1` trigger,
 * the exact point `queueDepth` turns positive. The number was real, just doubling a
 * word that already said it; putting it ON that word rather than beside it keeps the
 * number without the second badge.
 *
 * That pairing was broken between this being written and 2026-09-01, and nothing here
 * had to change to repair it. `toStatus` also fired `queueing` on `utilisation >= 0.7`,
 * a branch with no accept queue behind it, so the badge drew the word with no number
 * under it — and `STATUS_MEANING` had gone on saying "throughput still has room", which
 * is the opposite of what that branch fired on. The copy was right and the solver was
 * wrong; the branch is gone. scope-simulation-audit N6.
 *
 * A source never reaches either status — `toStatus` returns `healthy` for any node
 * with no capacity before it can check `queueing` or `shedding` — so this needs no
 * archetype guard against `toQueueDepth`'s in-flight-count wart; the status it would
 * attach to cannot occur.
 */
const statusReading = (state: NodeState): string | undefined => {
  if (state.status === "shedding")
    return formatIfAbove(shedFraction(state), ERROR_FLOOR, formatErrorRate);
  if (state.status === "queueing") return formatIfAbove(state.queueDepth, 1, formatRps);
  return undefined;
};

/**
 * The status, for the status badge row. It is no longer a body ROW.
 *
 * It was one, and it came out for the reason the fault figures did: the same word was
 * already a mark under the card, so a card read `failing` two lines above a disc saying
 * exactly that. Now that hovering the disc gives the word AND a line on what it means, a
 * row spent restating it was the third copy of one fact.
 *
 * Never emitted for a healthy node. A mark on every node in a working design marks none of
 * them, and "fine" is carried by the outline's colour and by the band being empty.
 */
const statusRows = (state: NodeState, isNodeFailing: boolean): StatusMark[] => {
  if (state.status === "healthy" && !isNodeFailing) return [];

  /*
   * `isFailing` marks the case where the STATUS would otherwise lie, and only that case.
   *
   * It was set whenever `isFailing`, on any status, and that mis-coloured the badge: a node
   * with no replicas is `down` AND failing, so it took the failure's red instead of the
   * violet `down` is deliberately given — and violet is off the severity ramp precisely
   * because "not there at all" is a different kind of thing from "past capacity".
   *
   * The condition matches `statusWord`'s for the same reason: both exist to stop a
   * healthy-looking status describing a node whose dependency is rejecting everything.
   */
  const isStatusMisleading = state.status === "idle" || state.status === "healthy";
  const value = statusReading(state);

  return [
    {
      label: statusWord(state),
      status: state.status,
      ...(value !== undefined ? { value } : {}),
      ...(isNodeFailing && isStatusMisleading ? { isFailing: true } : {}),
    },
  ];
};

/**
 * The marks under the card, in the order they sit in.
 *
 * The status leads because it says WHY, where a rate only says how much.
 */
export const statusBadges = (
  state: NodeState | undefined,
  /** The worst finding naming this node, if a rule fired on it. */
  finding?: Finding,
): StatusBadge[] => {
  if (!state) return [];

  const status: StatusBadge[] = statusRows(state, isFailing(state)).map((row) => ({
    ...row,
    /*
     * Keyed on `row.isFailing`, not on `isFailing(state)`.
     *
     * The same slip as the colour, one line further on: a node with no replicas is `down`
     * AND failing, so keying on the raw predicate gave it the failure's description —
     * "its own capacity may be fine" — for a node whose capacity is exactly the problem.
     * `statusRows` already resolved when the status would mislead; this reads its answer
     * rather than recomputing a different one.
     */
    description: row.isFailing
      ? "Requests through this node are not getting an answer. Its own capacity may be fine; a dependency's is not."
      : STATUS_MEANING[state.status],
  }));

  const faults = FAULT_MARKS.flatMap<StatusBadge>((fault) => {
    const value = fault.read(state);
    return value === undefined
      ? []
      : [{ label: fault.label, value, description: fault.description(state) }];
  });

  /*
   * The finding leads the row, and the reason is stability rather than rank.
   *
   * Everything after it comes and goes with the traffic slider — a node picks up
   * a status badge and three faults on the way to saturation — so a finding
   * anywhere else would slide sideways while you were reading it. At slot 0 it
   * holds still, and the marks that appear beside it append.
   *
   * It also happens to be the actionable one: the faults describe what is
   * happening, the finding says what to change.
   */
  const flagged: StatusBadge[] = finding
    ? [{ label: finding.title, description: finding.message, severity: finding.severity }]
    : [];

  return [...flagged, ...status, ...faults];
};

/**
 * How bad one mark is, named for what the palette says its colour MEANS.
 *
 * The board already encoded this — "Amber, requests are WAITING. Orange, some
 * are being REFUSED. Red, some are being LOST. Slate, nothing is happening here
 * at all." — but only as a colour, resolved in the renderer by sniffing a
 * label. Naming it in the engine is what lets the row group, the pointer target
 * a group, and the renderer stay the only thing that knows a hex value.
 *
 * `down` leads because it is the worst outcome rather than the far end of busy:
 * a node with no replicas serves nothing at all. It keeps its violet for the
 * reason `STATUS_COLOUR` gives — off the ramp deliberately, because "not there"
 * is a different KIND of thing from "past capacity".
 */
export type BadgeLevel = "down" | "lost" | "refused" | "waiting" | "quiet";

/** Worst first. The row is ordered by this and so are the groups. */
const LEVEL_ORDER: readonly BadgeLevel[] = ["down", "lost", "refused", "waiting", "quiet"];

const LEVEL_BY_STATUS: Record<NodeStatus, BadgeLevel> = {
  down: "down",
  saturated: "lost",
  shedding: "refused",
  queueing: "waiting",
  idle: "quiet",
  healthy: "quiet",
};

const LEVEL_BY_SEVERITY: Record<Severity, BadgeLevel> = {
  error: "lost",
  warn: "waiting",
  info: "quiet",
};

/** Faults, by the label each one is emitted under. */
const LEVEL_BY_FAULT: Record<string, BadgeLevel> = {
  errors: "lost",
};

/**
 * One mark's level, from whichever of the three things it is.
 *
 * A failing node reads `lost` whatever its status says, on the same grounds the
 * colour did: `status` is derived from capacity and stays `healthy` while a
 * dependency rejects everything, so trusting it would put a green-ish level on a
 * node losing every request.
 */
export const badgeLevel = (mark: StatusBadge): BadgeLevel => {
  if (mark.severity) return LEVEL_BY_SEVERITY[mark.severity];
  if (mark.status) return mark.isFailing ? "lost" : LEVEL_BY_STATUS[mark.status];

  return LEVEL_BY_FAULT[mark.label] ?? "lost";
};

/** A run of marks that are equally bad, and the level they share. */
export interface StatusBadgeGroup {
  level: BadgeLevel;
  badges: StatusBadge[];
}

/**
 * The badge row, grouped by level and ordered worst first.
 *
 * Three reds beside each other say one thing — "requests are being lost here" —
 * three times, and asking someone to hover each in turn to find out which three
 * is the cost of a row that treats every mark as its own target. Grouped, the
 * colour is read once and the hover answers for the whole run.
 *
 * A finding and a fault CAN share a group, which is the deliberate half of this.
 * They are different kinds of claim — one is graded, one is measured — but a
 * reader triaging a node wants everything at a level together, and the glyphs
 * still say which is which inside the group.
 *
 * Order within a group is emission order, so the finding still leads its own.
 */
export const statusBadgeGroups = (
  state: NodeState | undefined,
  finding?: Finding,
): StatusBadgeGroup[] => {
  const badges = statusBadges(state, finding);

  return LEVEL_ORDER.flatMap((level) => {
    const inLevel = badges.filter((badge) => badgeLevel(badge) === level);
    return inLevel.length > 0 ? [{ level, badges: inLevel }] : [];
  });
};

/**
 * A status as a mark, before it gains the line that explains it.
 *
 * `isFailing` lives HERE rather than on `CardRow` _(2026-09-09)_. It was on the shared
 * type while the card carried a status row of its own; the card's status shares a figure
 * row now, and `failing` is one of the four statuses that pairs with no figure — so the
 * body never sets it and a field on the body's own type that the body never writes is
 * scaffolding for a row that no longer exists.
 */
interface StatusMark extends CardRow {
  /**
   * Whether the node is failing, which `status` cannot say.
   *
   * A node can be `healthy` and failing at once — `status` comes from capacity and
   * in-flight work, and neither moves when a hard-down dependency starts rejecting
   * everything. `BY_STATUS` has no mark for `healthy`, so without this a failing client's
   * badge had no glyph.
   */
  isFailing?: boolean;
}

export interface StatusBadge extends StatusMark {
  /** One line on what it means, shown under the heading on hover. */
  description: string;
  /**
   * Set on a FINDING badge only, and it is what separates the two kinds of mark
   * this row now carries.
   *
   * A fault is a reading about this instant — requests are being lost, right
   * now. A finding is a claim about the DESIGN, and it is graded rather than
   * measured. Colour and glyph both branch on this rather than on the label, so
   * a rule whose title happens to read like a fault cannot borrow its mark.
   */
  severity?: Severity;
}

/**
 * One sentence per status, in the reader's own terms — a component's
 * `shedAbove`, its concurrency, its replica count — rather than a paraphrase.
 *
 * Exported for `LegendPopover`, which needs the same answer `statusWord`
 * already has for the card: writing a second, looser explanation for the
 * legend would drift from this one the first time either changed, and this
 * one is the authoritative reading of `NodeStatus` — the ramp it is drawn
 * from originates here, and a track's or a finding's borrowing of the same
 * colour does not get its own meaning.
 */
export const STATUS_MEANING: Record<NodeStatus, string> = {
  idle: "No traffic reaches this node, so nothing here is being exercised.",
  healthy: "Inside every limit it declares.",
  queueing:
    "Work is waiting. In-flight requests exceed this node's concurrency, so latency grows even though throughput still has room.",
  shedding: "Past its shedAbove threshold, so it is refusing some requests to protect the rest.",
  saturated: "Offered more than it can serve. Latency has plateaued and what grows now is loss.",
  down: "No replicas, so nothing here can serve at all.",
};

/**
 * What the status row says, which is not always what `status` is called.
 *
 * A node can be `healthy` and FAILING at the same time — `status` is derived from
 * capacity and in-flight work, and neither moves when a hard-down dependency starts
 * rejecting everything. The failure wins the row, because it is the more urgent fact
 * and because the card must not contradict itself. The capacity status is still
 * recoverable from the meter and from `usage`.
 */
const statusWord = (state: NodeState): string =>
  (state.status === "idle" || state.status === "healthy") && isFailing(state)
    ? "failing"
    : STATUS_WORD[state.status];

/**
 * One word each, and they used to carry an explanatory clause — `saturated — past
 * capacity`, `failing — 84% of requests`.
 *
 * Both reasons for dropping the clauses are concrete. MEASURED: at 13px every one of
 * the four overflowed the row, which is 150 units after the glyph and its gap —
 * `shedding — dropping requests` needs 185. And every clause now DUPLICATES the figure
 * directly beneath it: `failing — 84% of requests` sat above `errors 84%`, the same
 * number twice, and `saturated — past capacity` above `usage 143%`.
 *
 * The clauses earned their place when the card had no other explanation. It has four
 * rows of figures now, so the word is a heading and the rows are the detail.
 */
const STATUS_WORD: Record<NodeStatus, string> = {
  idle: "no traffic",
  healthy: "healthy",
  queueing: "queueing",
  shedding: "shedding",
  saturated: "saturated",
  down: "down",
};
