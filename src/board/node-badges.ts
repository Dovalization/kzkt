import { ERROR_FLOOR, formatErrorRate, getShedShare, isFailing } from "@/shared/lib/format";

import { type CardRow, FAULT_BADGES, formatIfAbove } from "./node-figures";
import { type BadgeRowShape, getStatusWordWidth } from "./node-frame";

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

/** A full pool refuses what does not fit, as a shedding node does, so both show the share refused. */
const formatStatusReading = (state: NodeState): string | undefined =>
  state.status === "shedding" || state.status === "queueing"
    ? formatIfAbove(getShedShare(state), ERROR_FLOOR, formatErrorRate)
    : undefined;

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
const buildStatusRows = (state: NodeState, isNodeFailing: boolean): StatusBadgeRow[] => {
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
  const value = formatStatusReading(state);

  return [
    {
      label: formatStatusWord(state),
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
export const buildStatusBadges = (
  state: NodeState | undefined,
  /** The worst finding naming this node, if a rule fired on it. */
  finding?: Finding,
): StatusBadge[] => {
  if (!state) return [];

  const status: StatusBadge[] = buildStatusRows(state, isFailing(state)).map((row) => ({
    ...row,
    /*
     * Keyed on `row.isFailing`, not on `isFailing(state)`.
     *
     * The same slip as the colour, one line further on: a node with no replicas is `down`
     * AND failing, so keying on the raw predicate gave it the failure's description —
     * "its own capacity may be fine" — for a node whose capacity is exactly the problem.
     * `buildStatusRows` already resolved when the status would mislead; this reads its answer
     * rather than recomputing a different one.
     */
    description: row.isFailing
      ? "Requests through this node are not getting an answer. Its own capacity may be fine; a dependency's is not."
      : STATUS_MEANING[state.status],
  }));

  const faults = FAULT_BADGES.flatMap<StatusBadge>((fault) => {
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
  queueing: "refused",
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
export const getBadgeLevel = (badge: StatusBadge): BadgeLevel => {
  if (badge.severity) return LEVEL_BY_SEVERITY[badge.severity];
  if (badge.status) return badge.isFailing ? "lost" : LEVEL_BY_STATUS[badge.status];

  return LEVEL_BY_FAULT[badge.label] ?? "lost";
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
 * user triaging a node wants everything at a level together, and the glyphs
 * still say which is which inside the group.
 *
 * Order within a group is emission order, so the finding still leads its own.
 */
export const buildStatusBadgeGroups = (
  state: NodeState | undefined,
  finding?: Finding,
): StatusBadgeGroup[] => {
  const badges = buildStatusBadges(state, finding);

  return LEVEL_ORDER.flatMap((level) => {
    const inLevel = badges.filter((badge) => getBadgeLevel(badge) === level);
    return inLevel.length > 0 ? [{ level, badges: inLevel }] : [];
  });
};

/** The status mark: the one badge with a `status` and no `severity`. Its label is the status word. */
export const isStatusBadge = (badge: StatusBadge): boolean =>
  badge.status !== undefined && badge.severity === undefined;

/**
 * The row's shape, for the geometry: the size of each group, and the status mark with its word.
 *
 * No word when a body row already writes the status, as a saturated node's usage row does, so
 * the card says it one time. `bodyRows` is what `buildBodyRows` gives the same card.
 */
export const toBadgeRowShape = (
  groups: readonly StatusBadgeGroup[],
  bodyRows: readonly CardRow[],
): BadgeRowShape => {
  const isStatusInBody = bodyRows.some((row) => row.status !== undefined);
  const statusWord = groups.flatMap((group, groupIndex) =>
    group.badges.flatMap((badge, indexInGroup) =>
      isStatusBadge(badge)
        ? [{ groupIndex, memberIndex: indexInGroup, width: getStatusWordWidth(badge.label) }]
        : [],
    ),
  )[0];

  return {
    groupCounts: groups.map((group) => group.badges.length),
    ...(statusWord === undefined || isStatusInBody ? {} : { statusWord }),
  };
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
interface StatusBadgeRow extends CardRow {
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

export interface StatusBadge extends StatusBadgeRow {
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
 * One sentence per status, in the user's own terms — a component's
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
    "Every thread is busy or waiting on a call, so it refuses the requests that do not fit. The card names the node its threads wait on.",
  shedding: "Past its shed threshold, so it is refusing some requests to protect the rest.",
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
 * recoverable from the meter and from `utilisation`.
 */
const formatStatusWord = (state: NodeState): string =>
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
  queueing: "pool exhausted",
  shedding: "shedding",
  saturated: "saturated",
  down: "down",
};
