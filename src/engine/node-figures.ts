import {
  ERROR_FLOOR,
  formatErrorRate,
  formatHeadroom,
  formatLatency,
  formatRps,
  formatUtilisation,
  isFailing,
  shedFractionOf,
} from "./format";

import type { Archetype, Finding, NodeState, NodeStatus, Severity } from "./schema";

/**
 * WHAT a node card says — which figures, in which order, and when to stay quiet.
 *
 * Split out of `node-labels` when that file passed its line budget, and the seam is a real
 * one: this decides what there is to say and `render/node-labels` decides how to typeset
 * it. One has no idea `Text` exists; the other has no opinion about archetypes.
 *
 * In `engine/` rather than `render/`, for the same reason `node-geometry` is: it imports
 * nothing but `format` and the schema types, so it is pure and testable without a renderer
 * — and `interaction/` needs it to keep `pickAt` agreeing with what is drawn, which it
 * cannot do through `@/render` (Pixi touches `window` at import, and BD001 exists to stop
 * that reaching a server component).
 *
 * It carries the card's COPY — labels, and a line of description per mark. That is the one
 * thing here arguably presentation, and it stays because the alternative is a second table
 * keyed by the same strings, in another layer, that has to agree with this one.
 *
 * Everything here is a pure function of `NodeState` plus the archetype, which is what lets
 * `tests/node-figures.test.ts` cover the selection without a renderer.
 */

interface Figure {
  label: string;
  of: (state: NodeState) => string | undefined;
}

/**
 * A figure, or nothing when it has nothing to say.
 *
 * Each brings its own floor rather than sharing one, because a rate and a count are
 * not comparable. `ERROR_FLOOR` for the rates specifically: it is the threshold
 * `isFailing` already uses, so a card cannot read `errors 0.4%` beside a status of
 * `healthy` — two surfaces disagreeing about one number.
 */
const above = (
  value: number,
  floor: number,
  format: (value: number) => string,
): string | undefined => (value >= floor ? format(value) : undefined);

const HEADROOM: Figure = {
  /**
   * How much more this node can take. It replaced `util`, which was not a trade: the
   * meter above reads `2.0k / 18k rps` and `utilisation = offered / (replicas ×
   * rpsPerReplica)` is that same division, so the card stated one fact twice.
   */
  label: "headroom",
  of: (state) => formatHeadroom(state.utilisation, state.utilisation > 0),
};

const P99: Figure = { label: "p99", of: (state) => formatLatency(state.latencyMs) };

/**
 * Time this node spent waiting on what it calls.
 *
 * The structural half of the `p99` above it: the same `79.7ms` appears at every hop of
 * a chain for entirely different reasons, and this is the term that says the delay is
 * somewhere else. Suppressed at zero, so a leaf simply does not show it — which is
 * itself the reading that a leaf calls nothing.
 *
 * Its complement, own work, is `p99 − waiting` and is not given a row. `waiting` is
 * the actionable one, because it points at a different node.
 */
const WAITING: Figure = {
  label: "waiting",
  of: (state) => above(state.latencyBreakdownMs?.downstreamMs ?? 0, 0.05, formatLatency),
};

/**
 * The marks under the card: what is wrong here, one mark each.
 *
 * These were ROWS in the body and they came out. `errors 84%` sat two rows under a
 * status of `failing` and one row above a badge already saying the same thing — one
 * fact stated three ways on a card 192 units wide. A mark says it once, and hovering
 * gives the name, the figure and what it means.
 *
 * Every one is silent on a healthy design — `shed` by construction, since shedding only
 * starts past `shedAbove` — so the band is empty until something is wrong, and a card
 * that grows marks is legible at a zoom where no digit is.
 *
 * Ordered by what you would act on first. The status leads because it says WHY, where a
 * rate only says how much.
 */
const FAULT_MARKS: readonly (Figure & { description: string })[] = [
  {
    label: "errors",
    of: (state) => above(state.errorRate, ERROR_FLOOR, formatErrorRate),
    description:
      "Requests that did not get an answer — this node's own failures plus whatever it inherited from what it calls.",
  },
  {
    label: "shed",
    of: (state) => above(shedFractionOf(state), ERROR_FLOOR, formatErrorRate),
    description:
      "Requests refused at the door rather than queued. Shedding starts past the component's own shedAbove, and is how it protects itself.",
  },
  {
    // A count, so its floor is one request rather than a rate.
    label: "queued",
    of: (state) => above(state.queueDepth, 1, formatRps),
    description:
      "Requests waiting for a worker — in-flight work beyond this node's concurrency, bounded by its declared queue depth.",
  },
];

/**
 * Which figures a node shows, by what KIND of thing it is.
 *
 * Every archetype used to get the same five, and it showed. Three were meaningless on
 * a client — `client.yaml` says in its own words that it has no capacity ceiling and
 * does not appear in the latency budget as a hop, and the card still printed it a
 * headroom and a queue depth. Meanwhile the one figure a cache exists for was on no
 * surface at all: a cache was a service with a different name and a different icon.
 *
 * `NodeState` already worked this way before the card did — `skewPenalty` and
 * `evenlyDistributedUtilisation` are present only for sharded stores — so this follows
 * a precedent rather than inventing one, and it is invariant 9's reasoning applied to
 * presentation instead of behaviour.
 *
 * Ordered by what you would act on first, because the card holds five rows and a busy
 * node has more than five things to say. What falls off the end is the least urgent
 * thing that was true, never an arbitrary one.
 */
const FIGURES: Record<Archetype, readonly Figure[]> = {
  /**
   * A source. No ceiling, so no headroom; no work of its own, so its `p99` IS the
   * chain below it and a `waiting` row would repeat the same number.
   *
   * `queued` is deliberately absent, and dropping it fixes a wart rather than hiding
   * one: `queueDepthOf` is `inFlight − concurrencyLimit`, and a component declaring
   * `capacity: {}` has no concurrency to subtract — so the 48 a client used to report
   * was its in-flight count wearing the word "queued".
   */
  client: [P99],
  service: [HEADROOM, P99, WAITING],
  proxy: [HEADROOM, P99, WAITING],
  /**
   * `skew` leads when it is there at all, ahead of `headroom`.
   *
   * Because the two say opposite things about what to do. Headroom invites you to add
   * replicas; a hot partition is precisely the failure adding replicas cannot fix, and
   * the store's own `doesNot` summary says so — "Does NOT get faster by adding replicas
   * when one partition is hot". Putting the invitation above the contradiction would
   * have the card recommend the wrong fix first.
   *
   * Usually absent, since an even key gives `skewPenalty` of 1 and `×1.0` is not a
   * finding — so a store normally leads with `headroom` anyway, and this ordering only
   * bites when it matters.
   */
  datastore: [
    {
      label: "skew",
      of: (state) => above(state.skewPenalty ?? 0, 1.05, (v) => `×${v.toFixed(1)}`),
    },
    HEADROOM,
    P99,
  ],
  /**
   * Hit rate leads, because it is the number a cache is FOR — and the one that makes
   * every other figure on the board move. Shown even at zero, which is why `hitRate`
   * is keyed on the archetype rather than on being non-zero: a cache missing
   * everything is the most interesting reading it has.
   */
  cache: [
    { label: "hit rate", of: (state) => formatUtilisation(state.hitRate ?? 0) },
    HEADROOM,
    P99,
  ],
  queue: [
    HEADROOM,
    { label: "backlog", of: (state) => above(state.queueDepth, 1, formatRps) },
    P99,
  ],
  stream: [
    HEADROOM,
    { label: "backlog", of: (state) => above(state.queueDepth, 1, formatRps) },
    P99,
  ],
};

export interface CardRow {
  label: string;
  /** Absent on the status row, whose label spans the width. */
  value?: string;
  /** Set on the status row only; every other row resolves its mark from `label`. */
  status?: NodeStatus;
  /**
   * Whether the node is failing, which `status` cannot say.
   *
   * A node can be `healthy` and failing at once — `status` comes from capacity and
   * in-flight work, and neither moves when a hard-down dependency starts rejecting
   * everything. `BY_STATUS` has no mark for `healthy`, so without this the status row
   * of a failing client had no glyph while the badge below the same card had one.
   */
  failing?: boolean;
}

/**
 * How many rows a card's body has. Must match `BODY.rows`.
 *
 * Four, because the status row left for the status badge row: `replicas` plus the three
 * figures any archetype has to show. It was five when the status was a row, and the card
 * was 144 to hold it.
 */
export const ROWS = 4;

/**
 * What a node's body says, top to bottom, already packed.
 *
 * The status leads when it is worth saying, which is when it is not `healthy`. A word
 * that appears on every working node is the same noise the zero-valued figures were —
 * it is the outline's colour and the absence of a badge that carry "fine", and this row
 * is better spent on a figure.
 */
/**
 * What a node's body says, and the ONE place that decides it.
 *
 * Exported because the glyph column is drawn by `board-view` from a separate pool, and
 * a second opinion about which rows a node has would put a mark beside the wrong word.
 * The text and the badges are two renderings of this list.
 */
export const bodyRowsFor = (
  state: NodeState | undefined,
  archetype: Archetype | undefined,
): CardRow[] => {
  // `replicas` leads, always, and whether or not there is a solve result — it is a
  // property of the document rather than of a run, and `stepperLayout` is pinned to row
  // zero so the plates can be hit before the solver has said anything.
  const replicas: CardRow = { label: "replicas" };
  if (!state) return [replicas];

  const figures = (archetype ? FIGURES[archetype] : FIGURES.service).flatMap<CardRow>((figure) => {
    const value = figure.of(state);
    return value === undefined ? [] : [{ label: figure.label, value }];
  });

  return [replicas, ...figures].slice(0, ROWS);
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
const statusRowFor = (state: NodeState, isNodeFailing: boolean): CardRow[] => {
  if (state.status === "healthy" && !isNodeFailing) return [];

  /*
   * `failing` marks the case where the STATUS would otherwise lie, and only that case.
   *
   * It was set whenever `isFailing`, on any status, and that mis-coloured the badge: a node
   * with no replicas is `down` AND failing, so it took the failure's red instead of the
   * violet `down` is deliberately given — and violet is off the severity ramp precisely
   * because "not there at all" is a different kind of thing from "past capacity".
   *
   * The condition matches `statusWordFor`'s for the same reason: both exist to stop a
   * healthy-looking status describing a node whose dependency is rejecting everything.
   */
  const isStatusMisleading = state.status === "idle" || state.status === "healthy";

  return [
    {
      label: statusWordFor(state),
      status: state.status,
      ...(isNodeFailing && isStatusMisleading ? { failing: true } : {}),
    },
  ];
};

/**
 * The marks under the card, in the order they sit in.
 *
 * The status leads because it says WHY, where a rate only says how much.
 */
export const statusBadgesFor = (
  state: NodeState | undefined,
  archetype?: Archetype,
  /** The worst finding naming this node, if a rule fired on it. */
  finding?: Finding,
): StatusBadge[] => {
  if (!state) return [];

  const status: StatusBadge[] = statusRowFor(state, isFailing(state)).map((row) => ({
    ...row,
    /*
     * Keyed on `row.failing`, not on `isFailing(state)`.
     *
     * The same slip as the colour, one line further on: a node with no replicas is `down`
     * AND failing, so keying on the raw predicate gave it the failure's description —
     * "its own capacity may be fine" — for a node whose capacity is exactly the problem.
     * `statusRowFor` already resolved when the status would mislead; this reads its answer
     * rather than recomputing a different one.
     */
    description: row.failing
      ? "Requests through this node are not getting an answer. Its own capacity may be fine; a dependency's is not."
      : STATUS_MEANING[state.status],
  }));

  /*
   * A SOURCE has no queue, so it gets no `queued` mark.
   *
   * Excluding it from the body figures was not enough — the fault moved to the band and
   * brought the wart with it. `queueDepthOf` is `inFlight − concurrencyLimit`, and a
   * component declaring `capacity: {}` has no concurrency to subtract, so a client's
   * figure is its in-flight count wearing the word "queued". `client.yaml` says as much:
   * no capacity ceiling, and not a hop in the latency budget.
   *
   * Gated here rather than in the solver because the number itself is not wrong — it is
   * in-flight work, which is real — it is only wrong to CALL it a queue. Changing what
   * the solver emits needs sign-off; declining to show it does not.
   */
  const faults = FAULT_MARKS.flatMap<StatusBadge>((fault) => {
    if (fault.label === "queued" && archetype === "client") return [];

    const value = fault.of(state);
    return value === undefined
      ? []
      : [{ label: fault.label, value, description: fault.description }];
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

export interface StatusBadge extends CardRow {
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

const STATUS_MEANING: Record<NodeStatus, string> = {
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
 * recoverable from the meter and from `headroom`.
 */
const statusWordFor = (state: NodeState): string =>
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
 * number twice, and `saturated — past capacity` above `headroom ×0.7`.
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
