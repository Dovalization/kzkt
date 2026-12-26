import {
  formatErrorRate,
  formatErrorRateOf,
  formatLatencyOf,
  formatMeterPastBreakRps,
  formatRps,
  formatRpsOf,
} from "kzkt/simulation/figure-format";
import { FAILING_ERROR_SHARE } from "kzkt/simulation/node-status";
import { toMeterFigure } from "kzkt/simulation/past-the-break";
import { getRefusedShare } from "kzkt/simulation/refused-share";
import { resolveCapacity } from "kzkt/simulation/solver/node";
import { STATUS_LABEL } from "kzkt/simulation/status-label";

import { formatCount, formatUtilisation } from "@/shared/lib/format";

import { buildMiddleCut } from "./node-label-fit";

import type { NodeInstance } from "kzkt/design/design";
import type { NodeStatus } from "kzkt/primitives";
import type { Archetype, ComponentDefinition } from "kzkt/registry/component";
import type { NodeState } from "kzkt/simulation/output";
import type { Unsettled } from "kzkt/simulation/unsettled-nodes";

/**
 * WHAT a node card says — which figures, in which order, and when to stay quiet.
 *
 * In `board/` rather than `render/`, for the same reason `node-geometry` is: it imports
 * nothing but `format` and the schema types, so it is pure and testable without a renderer
 * — and `interaction/` needs it to keep `pickAt` agreeing with what is drawn, which it
 * cannot do through `@/render` (Pixi touches `window` at import, and BD001 exists to stop
 * that reaching a server component).
 */

/**
 * The rate that the meter reads a node against: its capacity per replica times the replicas that
 * run. Zero where the rate comes from a pool, which has no rate of its own to state.
 */
export const getNominalRps = (
  node: NodeInstance,
  component: ComponentDefinition,
  replicas: number,
): number => {
  const capacity = resolveCapacity(node, component);
  return capacity.isRateFromConcurrency ? 0 : capacity.replicaCapacityRps * replicas;
};

/**
 * The text on a card's meter: the rate that the node works on, against the rate it can take at
 * today's mix of requests. The first over the second is the utilisation, which is the fill, so the
 * two figures and the bar never disagree, past the break too. The capacity comes from that quotient, because skew and the
 * charge of a write both already sit in the utilisation: a skewed store takes less than
 * `replicas × rate`, and a store that charges its writes takes less again.
 *
 * A rate limit refuses the rest before the node works on it, so only what conforms counts.
 *
 * A node with nothing to work on has no mix, so it falls back to the capacity the skew leaves it.
 * A node with no capacity has no total, so the rate stands alone.
 */
export const getMeterReading = (state: NodeState, nominalRps: number): string => {
  const workedOnRps = state.rateLimit?.conformingRps ?? state.offeredRps;
  if (nominalRps <= 0) return `${formatRpsOf(state, workedOnRps)} rps`;

  const capacityAtThisMix =
    state.utilisation > 0 && workedOnRps > 0
      ? workedOnRps / state.utilisation
      : nominalRps / (state.skewPenalty ?? 1);
  const workedOnText = formatMeterRps(state, workedOnRps, capacityAtThisMix);
  return `${workedOnText} / ${formatRps(capacityAtThisMix)} rps`;
};

/**
 * The rate a meter works on. Past the break it has two digits, and it stays exact where even two
 * digits would move the quotient more than three points off the utilisation beside it.
 */
const formatMeterRps = (state: NodeState, workedOnRps: number, capacityRps: number): string => {
  if (!state.isRatePastBreak) return formatRps(workedOnRps);

  const quotientGap = Math.abs((toMeterFigure(workedOnRps) - workedOnRps) / capacityRps);
  return quotientGap <= 0.03 ? formatMeterPastBreakRps(workedOnRps) : formatRps(workedOnRps);
};

interface Figure {
  label: string;
  /**
   * `shedAbove` is the component's own threshold, and only `utilisation` reads it —
   * it is what stops a rounded percentage landing on a line the gauge draws
   * beside it. Passed rather than resolved here, because `node-figures` knows
   * nothing about the registry and should not start.
   */
  read: (state: NodeState, shedAbove?: number) => string | undefined;
}

/**
 * A figure, or nothing when it has nothing to say.
 *
 * Each brings its own floor rather than sharing one, because a rate and a count are
 * not comparable. `FAILING_ERROR_SHARE` for the rates specifically: it is the threshold
 * `isFailing` already uses, so a card cannot read `errors 0.4%` beside a status of
 * `healthy` — two surfaces disagreeing about one number.
 */
export const formatIfAbove = (
  value: number,
  floor: number,
  format: (value: number) => string,
): string | undefined => (value >= floor ? format(value) : undefined);

/** Below this a key is even, and `×1.0` is not a finding. */
export const MIN_SKEW_RATIO = 1.05;

const UTILISATION: Figure = {
  // The charged rate over the capacity, as a percentage: a write counts at its
  // write cost on a replicated store, and a hot shard lowers the capacity. `1`
  // is exactly at capacity, so this reads past 100% routinely.
  label: "utilisation",
  read: (state, shedAbove) =>
    state.utilisation > 0 ? formatUtilisation(state.utilisation, shedAbove) : undefined,
};

const P99: Figure = { label: "p99", read: (state) => formatLatencyOf(state, state.latencyP99Ms) };

/**
 * Whether the latency of a node is the life of a connection, and so says nothing to show.
 *
 * For a component whose ceiling is slots, it is fifteen minutes, sat one row above `waiting 4.0ms`,
 * in the slot every other card uses for responsiveness. It is not wrong; it is an input read back,
 * labelled as though it were a result, and next to `p99 172ms` on the app server beside it a user
 * compares two things that are not the same quantity. `in flight` speaks instead.
 *
 * Not on a store. Its p99 is a wait its caller pays even where its ceiling is slots: a Cold Storage
 * restore takes minutes, and a synchronous caller waits all of it (A17).
 */
export const isLatencyOfConnections = (
  state: NodeState,
  archetype: Archetype | undefined,
): boolean => state.inFlight !== undefined && archetype !== "datastore";

/**
 * Offered traffic, and none of it answered. A figure of the requests a node serves, such as
 * utilisation or a p99, then describes no request at all.
 */
export const hasNoAnswers = (state: NodeState): boolean =>
  state.offeredRps > 0 && state.throughputRps <= 0;

/** A client does no work, so with nothing below it there is no wait to state. */
const CLIENT_P99: Figure = {
  label: "p99",
  read: (state) => (state.latencyP99Ms > 0 ? formatLatencyOf(state, state.latencyP99Ms) : "—"),
};

/**
 * Slots filled against slots available — what actually fills up on a component
 * whose ceiling is connections rather than a rate.
 *
 * The figure `utilisation` was already the ratio of: by Little's Law
 * `offered / (replicas × derivedRate)` IS `inFlight / limit`, so the card was
 * showing the fraction while hiding both of its terms. This is the one a user
 * can act on, because "36k of 50k" is in units another replica visibly doubles.
 */
const IN_FLIGHT: Figure = {
  label: "in flight",
  read: (state) =>
    state.inFlight === undefined
      ? undefined
      : `${formatCount(state.inFlight.count)}/${formatCount(state.inFlight.limit)}`,
};

/** The rate limit the node states. A limit per request class has no one total to write. */
const LIMIT: Figure = {
  label: "limit",
  read: ({ rateLimit }) => {
    if (rateLimit === undefined) return undefined;
    return rateLimit.limitRps === undefined ? "per class" : `${formatRps(rateLimit.limitRps)} rps`;
  },
};

/** The share that the rate limit refused, which the caller receives as a 429. */
const REFUSED: Figure = {
  label: "refused",
  read: (state) =>
    formatIfAbove(
      getRefusedShare(state),
      FAILING_ERROR_SHARE,
      (share) => `${formatErrorRate(share)} (429)`,
    ),
};

/**
 * Time this node spent waiting on what it calls.
 *
 * The structural half of the `p99` above it: the same `79.7ms` appears at every hop of
 * a chain for entirely different reasons, and this is the term that says the delay is
 * somewhere else. Suppressed at zero, so a leaf simply does not show it — which is
 * itself the reading that a leaf calls nothing.
 *
 * Its complement, own work, is `p99 − call wait` and is not given a row. `call wait` is
 * the actionable one, because it points at a different node.
 */
const CALL_WAIT: Figure = {
  label: "call wait",
  read: (state) =>
    formatIfAbove(state.latencyP99BreakdownMs?.callWaitMs ?? 0, 0.05, (ms) =>
      formatLatencyOf(state, ms),
    ),
};

/** The figures of the requests a node serves, which a node that answers nothing shows as "—". */
const FIGURES_OF_ANSWERS: ReadonlySet<Figure> = new Set([UTILISATION, P99, CALL_WAIT]);

/** What fits beside "waits on" in a body row at the row's type size, measured on the board. */
const MAX_WAITED_ON_CHARACTER_COUNT = 10;

export const formatWaitedOnLabel = (label: string): string =>
  buildMiddleCut(label, (text) => text.length, MAX_WAITED_ON_CHARACTER_COUNT);

/**
 * The marks under the card: what is wrong here, one mark each.
 *
 * These were ROWS in the body and they came out. `errors 84%` sat two rows under a
 * status of `failing` and one row above a badge already saying the same thing — one
 * fact stated three ways on a card 192 units wide. A mark says it once, and hovering
 * gives the name, the figure and what it means.
 *
 * `shed` and `queued` used to be marks of their own and came out for the same reason:
 * `shed` was never a second fact, it is already folded into `errorRate` —
 * `combineErrorRates(baseErrorRate, shedRate)` in `solver/edge.ts` — so showing both was the
 * whole and a piece of the whole side by side, and the `shedding` status word already
 * says a rule is refusing early. `queued` overlapped the same way with `queueing`: one
 * of that status's two triggers, `inFlightRatio >= 1`, is the exact point `backlog`
 * turns positive, so the badge and the status were reading the same buildup twice.
 *
 * Silent on a healthy design, so the band is empty until something is wrong, and a card
 * that grows marks is legible at a zoom where no digit is.
 *
 * Ordered by what you would act on first. The status leads because it says WHY, where a
 * rate only says how much.
 */

/**
 * `errors`' own description, own failures against inherited ones.
 *
 * Silent about the split when there is nothing to say about it — a node with no
 * meaningful inherited share reads the same generic line it always did, so a
 * design with no downstream calls at all is not made to sound like one. Past
 * `FAILING_ERROR_SHARE`, the breakdown IS the actionable fact: an own rate near zero
 * beside a real inherited one says the fix is not on this node.
 *
 * Names fan-out unconditionally once the split is shown: `getFanoutErrorRate`
 * is `1 − (1 − r)^fanout`, the identity at `fanout: 1`, so the mention costs a
 * node with no fan-out nothing and is the whole reason an inherited share can
 * run past what the dependency itself reports.
 */
const describeErrors = (state: NodeState): string => {
  const breakdown = state.errorBreakdown;
  if (!breakdown || breakdown.inheritedErrorRate < FAILING_ERROR_SHARE) {
    return "Requests that did not get a response — failures from this node plus whatever it inherited from what it calls.";
  }

  return `Requests that did not get a response — ${formatErrorRate(breakdown.nodeErrorRate)} from this node, ${formatErrorRate(breakdown.inheritedErrorRate)} inherited from what it calls, amplified by fan-out.`;
};

export const FAULT_BADGES: readonly (Figure & { description: (state: NodeState) => string })[] = [
  {
    label: "errors",
    read: (state) =>
      formatIfAbove(state.errorRate, FAILING_ERROR_SHARE, (errorRate) =>
        formatErrorRateOf(state, errorRate),
      ),
    description: describeErrors,
  },
];

/**
 * Which figures a node shows, by what KIND of thing it is.
 * Ordered by what you would act on first, because the card holds five rows and a busy
 * node has more than five things to say. What falls off the end is the least urgent
 * thing that was true, never an arbitrary one.
 */
const FIGURES: Record<Archetype, readonly Figure[]> = {
  /**
   * A source. No ceiling, so no usage figure; no work of its own, so its `p99` IS the
   * chain below it and a `call wait` row would repeat the same number.
   *
   * `queued` is deliberately absent, and dropping it fixes a wart rather than hiding
   * one: `toQueueDepth` is `inFlight − concurrencyLimit`, and a component declaring
   * `baseline: {}` has no concurrency to subtract — so the 48 a client used to report
   * was its in-flight count wearing the word "queued".
   */
  client: [CLIENT_P99],
  // `IN_FLIGHT` and `P99` are alternatives rather than additions — each returns
  // `undefined` exactly where the other speaks, so the row count is the same
  // either way and an app server's card is untouched.
  service: [UTILISATION, LIMIT, REFUSED, IN_FLIGHT, P99, CALL_WAIT],
  proxy: [UTILISATION, LIMIT, REFUSED, P99, CALL_WAIT],
  /**
   * `skew penalty` leads when it is there at all, ahead of `utilisation`.
   *
   * Because the two say opposite things about what to do. Low usage invites you to add
   * replicas; a hot partition is the failure adding replicas does not fix until there are
   * more replicas than partitions, and the store's own `caveats` say so — "Does NOT gain
   * capacity for a hot shard until there are more replicas than shards". Putting the
   * invitation above the contradiction would have the card recommend the wrong fix first.
   *
   * Usually absent, since an even key gives `skewPenalty` of 1 and `×1.0` is not a
   * finding — so a store normally leads with `utilisation` anyway, and this ordering only
   * bites when it matters.
   */
  datastore: [
    {
      label: "skew penalty",
      read: (state) =>
        formatIfAbove(state.skewPenalty ?? 0, MIN_SKEW_RATIO, (v) => `×${v.toFixed(1)}`),
    },
    UTILISATION,
    IN_FLIGHT,
    P99,
  ],
  /**
   * Hit rate leads, because it is the number a cache is FOR — and the one that makes
   * every other figure on the board move. Shown even at zero, which is why `hitRate`
   * is keyed on the archetype rather than on being non-zero: a cache missing
   * everything is the most interesting reading it has.
   */
  cache: [
    { label: "hit rate", read: (state) => formatUtilisation(state.hitRate ?? 0) },
    UTILISATION,
    P99,
  ],
  queue: [
    UTILISATION,
    { label: "backlog", read: (state) => formatIfAbove(state.backlog, 1, formatCount) },
    P99,
  ],
  stream: [
    UTILISATION,
    { label: "backlog", read: (state) => formatIfAbove(state.backlog, 1, formatCount) },
    P99,
  ],
};

export interface CardRow {
  /**
   * What the row is called — or, on a row the status has taken, what the node IS.
   *
   * `saturated` in place of `utilisation`, which is a SWAP rather than an addition and is the
   * whole reason the status costs no figure. See `STATUS_ROWS`.
   */
  label: string;
  /**
   * Where the state on a status row starts: `≥100%` for saturated, `>90%` for shedding (A79).
   *
   * Its own field, because the card draws it a size down and dim after the label, and a string
   * the renderer had to split would make it parse what the board already knew.
   */
  limit?: string;
  /** Absent on `replicas`, whose value is the stepper's pill rather than text. */
  value?: string;
  /** A value with no basis, drawn as a dim "—" (UI.md §8.12). */
  isMuted?: boolean;
  /**
   * Set on a row the status has taken; every other row resolves its mark from `label`.
   *
   * It is what `getRowIcon` keys on to draw the status glyph instead of the figure's, and
   * what `node-labels` keys the value's colour on — so the word, the mark and the colour
   * are one decision rather than three predicates that have to agree.
   */
  status?: NodeStatus;
  /** Whether the row says the node fails, `failing` or `unconverged`, which draws the failure's mark. */
  isFailing?: boolean;
}

/**
 * How many rows a card's body has. Must match `BODY.rows`.
 */
export const ROWS = 4;

/**
 * The figure that shows each status, and the row that the status takes.
 *
 * A status takes the label of the row whose figure shows it, and the figure stays:
 * `saturated 105%` and `shedding 93%` are the usage. A loud status that no figure shows —
 * `failing`, `thread pool full`, `down` — takes the label of the replicas row instead, as the
 * word alone, so no figure gives way for it (`buildReplicasRow`).
 *
 * Total over `NodeStatus`, so a new status has to say which row it takes before it compiles.
 */
const STATUS_ROWS: Record<NodeStatus, string | undefined> = {
  saturated: "utilisation",
  shedding: "utilisation",
  queueing: undefined,
  limited: undefined,
  down: undefined,
  idle: undefined,
  healthy: undefined,
  failing: undefined,
  unconverged: undefined,
  "retry-storm": "utilisation",
};

/** The statuses the body writes. `idle` and `healthy` stay quiet: a word on every working node marks nothing. */
const LOUD_STATUSES: ReadonlySet<NodeStatus> = new Set([
  "saturated",
  "shedding",
  "queueing",
  "limited",
  "down",
  "failing",
  "unconverged",
]);

const FAILURE_STATUSES: ReadonlySet<NodeStatus> = new Set(["failing", "unconverged"]);

export const formatStatusWord = (state: NodeState): string =>
  STATUS_LABEL[state.status].toLowerCase();

/**
 * Where the state of a row that sits beside a load figure starts (A79): `≥100%`, `>90%`. The
 * signs are `node-state.ts`'s own comparisons. Saturation starts AT capacity and shedding strictly
 * above the component's `shedAbove`, so the limit and the figure beside it name the same quantity.
 */
const findStatusLimit = (state: NodeState, shedAbove: number | undefined): string | undefined => {
  const hasShedBand = shedAbove !== undefined && shedAbove > 0 && shedAbove < 1;

  if (state.status === "saturated") return `≥${formatUtilisation(1)}`;
  if (state.status === "shedding" && hasShedBand) return `>${formatUtilisation(shedAbove)}`;

  return undefined;
};

/**
 * The replicas row, which takes the status word when no figure on the card shows the status.
 * The pill keeps the count, so the row still says how many.
 */
const buildReplicasRow = (state: NodeState): CardRow => {
  if (!LOUD_STATUSES.has(state.status)) return { label: "replicas" };

  return {
    label: formatStatusWord(state),
    status: state.status,
    ...(FAILURE_STATUSES.has(state.status) ? { isFailing: true } : {}),
  };
};

/**
 * What a node's body says, and the ONE place that decides it.
 *
 * Exported because the glyph column is drawn by `board-view` from a separate pool, and
 * a second opinion about which rows a node has would put a mark beside the wrong word.
 * The text and the badges are two renderings of this list.
 */
/** The figures that have no end value where the load never settles. A client's wait is one. */
const FIGURES_OF_END_VALUES: ReadonlySet<Figure> = new Set([...FIGURES_OF_ANSWERS, CLIENT_P99]);

export interface BodyRowOptions {
  shedAbove?: number | undefined;
  /** The label of the node a full pool waits on, which takes the `call wait` row. */
  waitedOnLabel?: string | undefined;
  /** A component whose replicas nobody sets, such as a client, has no replicas row. */
  hasFixedReplicas?: boolean | undefined;
  /** On a loop whose load never settles, or waiting on one: its answers have no end value. */
  unsettled?: Unsettled | undefined;
}

export const buildBodyRows = (
  state: NodeState | undefined,
  archetype: Archetype | undefined,
  { shedAbove, waitedOnLabel, hasFixedReplicas = false, unsettled }: BodyRowOptions = {},
): CardRow[] => {
  // `replicas` leads, always, and whether or not there is a solve result — it is a
  // property of the document rather than of a run, and `buildStepperLayout` is pinned to row
  // zero so the plates can be hit before the solver has said anything.
  const replicas: CardRow = { label: "replicas" };
  const replicaRows = hasFixedReplicas ? [] : [replicas];
  if (!state) return replicaRows;

  const taken = STATUS_ROWS[state.status];
  const isAnsweringNothing = hasNoAnswers(state);

  const figures = (archetype ? FIGURES[archetype] : FIGURES.service).flatMap<CardRow>((figure) => {
    if (figure === CALL_WAIT && waitedOnLabel !== undefined)
      return [{ label: "waits on", value: formatWaitedOnLabel(waitedOnLabel) }];

    if (isAnsweringNothing && FIGURES_OF_ANSWERS.has(figure)) {
      return [{ label: figure.label, value: "—", isMuted: true }];
    }

    if (figure === P99 && isLatencyOfConnections(state, archetype)) return [];

    const value = figure.read(state, shedAbove);
    if (value === undefined) return [];
    if (unsettled !== undefined && FIGURES_OF_END_VALUES.has(figure)) {
      return [{ label: figure.label, value: "—", isMuted: true }];
    }

    if (figure.label !== taken) return [{ label: figure.label, value }];

    const limit = findStatusLimit(state, shedAbove);
    return [
      {
        label: formatStatusWord(state),
        ...(limit === undefined ? {} : { limit }),
        value,
        status: state.status,
      },
    ];
  });

  const isStatusWritten = figures.some((row) => row.status !== undefined);
  const lead = isStatusWritten ? replicas : buildReplicasRow(state);
  const leadRows = lead.label === "replicas" ? replicaRows : [lead];
  return [...leadRows, ...figures].slice(0, ROWS);
};

/** Which body row names the node this one waits on, if it has one. */
export const findWaitsOnRowIndex = (
  state: NodeState | undefined,
  archetype: Archetype | undefined,
  options: Omit<BodyRowOptions, "waitedOnLabel"> = {},
): number | undefined => {
  if (state?.waitedOnEdgeId === undefined) return undefined;

  const index = buildBodyRows(state, archetype, { ...options, waitedOnLabel: "" }).findIndex(
    (row) => row.label === "waits on",
  );
  return index < 0 ? undefined : index;
};
