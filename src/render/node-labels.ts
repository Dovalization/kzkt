import { Text } from "pixi.js";

import {
  ERROR_FLOOR,
  formatErrorRate,
  formatHeadroom,
  formatLatency,
  formatRps,
  formatUtilisation,
  isFailing,
  shedFractionOf,
} from "@/engine/format";
import {
  cardBodyLayout,
  meterReadingAnchor,
  nameAnchor,
  replicaAnchor,
} from "@/engine/node-geometry";
import { type Point, type Projector } from "@/engine/projection";

import { PALETTE } from "./palette";

import type { DrawableNode } from "./graph-layer";
import type { Archetype, NodeState, NodeStatus } from "@/engine/schema";
import type { Container } from "pixi.js";

/**
 * The text on a node face, pooled by node id.
 *
 * Eleven per node: the name, the replica count, the meter's reading, the status
 * line, and five label/value pairs.
 *
 * Pooled because a `Text` rebuilt per frame costs a font-atlas entry sixty times
 * a second. Created once, moved and rescaled per frame, destroyed with the node.
 * That was worth doing when a card could open — eleven `Text` objects built at the
 * moment the eye landed on a card was a stutter — and it is worth more now that
 * every node on the board carries all eleven at once.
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
 * What is going wrong, and nothing when nothing is.
 *
 * Every one of these is zero on a healthy design — `shed` by construction, since
 * shedding only starts past `shedAbove` — so printing them unconditionally made the
 * card a table of zeroes. Six of fourteen figures on a three-node board read zero, and
 * worse, one going non-zero changed only its digits: nothing about the card's shape
 * said "look here". Now a card visibly GAINS rows when it has something to report,
 * which is legible at a zoom where the digits are not.
 */
const FAULTS: readonly Figure[] = [
  { label: "errors", of: (state) => above(state.errorRate, ERROR_FLOOR, formatErrorRate) },
  { label: "shed", of: (state) => above(shedFractionOf(state), ERROR_FLOOR, formatErrorRate) },
  // A count, so its floor is one request rather than a rate.
  { label: "queued", of: (state) => above(state.queueDepth, 1, formatRps) },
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
  client: [P99, ...FAULTS.filter((fault) => fault.label === "errors")],
  service: [HEADROOM, P99, WAITING, ...FAULTS],
  proxy: [HEADROOM, P99, WAITING, ...FAULTS],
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
    ...FAULTS,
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
    ...FAULTS,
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

/** How many rows a card's body has. Must match `BODY.rows`. */
const ROWS = 4;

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
 * The text and the marks are two renderings of this list.
 */
export const bodyRowsFor = (
  state: NodeState | undefined,
  archetype: Archetype | undefined,
): CardRow[] => {
  if (!state) return [];

  const isNodeFailing = isFailing(state);
  const status: CardRow[] =
    state.status === "healthy" && !isNodeFailing
      ? []
      : [
          {
            label: statusWordFor(state),
            status: state.status,
            ...(isNodeFailing ? { failing: true } : {}),
          },
        ];

  const figures = (archetype ? FIGURES[archetype] : FIGURES.service).flatMap<CardRow>((figure) => {
    const value = figure.of(state);
    return value === undefined ? [] : [{ label: figure.label, value }];
  });

  return [...status, ...figures].slice(0, ROWS);
};

export interface NodeLabels {
  name: Text;
  replicas: Text;
  /** `used / total`, on the meter. What a percentage never said it was OF. */
  meter: Text;
  /**
   * One label/value pair per body row, pooled whether the row is used or not.
   *
   * Fixed at `ROWS` rather than sized to what a node currently shows, because the set
   * changes as traffic rises — a healthy node grows a status row and two fault rows
   * on the way to saturation — and building `Text` objects at that moment is a stutter
   * exactly when the eye is on the card.
   */
  rows: { label: Text; value: Text }[];
}

const FONT = "ui-sans-serif, system-ui";

const body = (fill: number, size: number) =>
  new Text({ text: "", style: { fill, fontFamily: FONT, fontSize: size } });

const buildLabels = (): NodeLabels => {
  const labels: NodeLabels = {
    name: new Text({
      text: "",
      style: { fill: PALETTE.label, fontFamily: FONT, fontSize: 15, fontWeight: "600" },
    }),
    replicas: new Text({
      text: "",
      style: { fill: PALETTE.labelDim, fontFamily: FONT, fontSize: 15 },
    }),
    meter: body(PALETTE.label, 12),
    rows: Array.from({ length: ROWS }, () => ({
      label: body(PALETTE.labelDim, 13),
      value: body(PALETTE.label, 13),
    })),
  };

  labels.name.anchor.set(0, 0.5);
  labels.replicas.anchor.set(0.5, 0.5);
  labels.meter.anchor.set(0.5, 0.5);
  labels.rows.forEach(({ label, value }) => {
    label.anchor.set(0, 0.5);
    // Right-anchored, so a column of values lines up on its last digit — down a card
    // and across every card on the board, since the inset is the same for all of them.
    value.anchor.set(1, 0.5);
  });

  return labels;
};

/**
 * Labels, pooled by node id.
 *
 * A `Text` per frame would rebuild a font atlas entry on every pan. These are
 * created once, moved and rescaled per frame, and destroyed only when their node
 * leaves the scene.
 */
export const drawLabels = (
  container: Container,
  pool: Map<string, NodeLabels>,
  projector: Projector,
  drawables: DrawableNode[],
): void => {
  const live = new Set(drawables.map((drawable) => drawable.id));

  [...pool.entries()].forEach(([id, labels]) => {
    if (live.has(id)) return;
    everyText(labels).forEach((text) => {
      container.removeChild(text);
      text.destroy();
    });
    pool.delete(id);
  });

  drawables.forEach((drawable) => {
    const existing = pool.get(drawable.id);
    const labels = existing ?? buildLabels();

    if (!existing) {
      container.addChild(...everyText(labels));
      pool.set(drawable.id, labels);
    }

    const { position } = drawable;
    // Floored, so text on a node at the far end of a zoomed-out board stays legible
    // rather than collapsing into a smear.
    const scale = Math.max(0.35, projector.scaleAt(position));

    const place = (text: Text, anchor: Point, content?: string) => {
      if (content !== undefined && text.text !== content) text.text = content;
      // A figure with nothing to say is hidden rather than blanked: an empty `Text`
      // still costs a draw call, and a client suppresses two of them.
      text.visible = text.text !== "";
      const screen = projector.project(anchor);
      text.position.set(screen.x, screen.y);
      text.scale.set(scale);
    };

    // Outside the card, so it has no width budget and needs no measuring — the
    // ellipsis machinery this replaced was only ever there because the name had
    // to stop short of the count.
    place(labels.name, nameAnchor(position), drawable.component?.name ?? drawable.id);
    place(labels.replicas, replicaAnchor(position), `×${drawable.replicas.toString()}`);

    const { state } = drawable;
    const layout = cardBodyLayout(position);

    /*
     * `used / total` on the meter, where `total` is `replicas × rpsPerReplica`.
     * This is what a bare percentage could never say: it names what the fraction
     * is OF, so pressing `+` visibly raises the denominator rather than only
     * shrinking the fill.
     *
     * Suppressed for a node with no throughput ceiling — a client has no total, so
     * `2.0k / 0` would be a claim rather than a reading.
     */
    const capacity = (drawable.component?.capacity.rpsPerReplica ?? 0) * drawable.replicas;
    place(
      labels.meter,
      meterReadingAnchor(position),
      state
        ? capacity > 0
          ? `${formatRps(state.offeredRps)} / ${formatRps(capacity)} rps`
          : // No ceiling, so no denominator and no track — `drawUtilisationBar` returns
            // before drawing one. The rate alone rather than an empty band: a source's
            // throughput is a real fact with nowhere else to go, and it is the only
            // figure a client has that the body does not already carry.
            `${formatRps(state.offeredRps)} rps`
        : "",
    );

    /*
     * One row per figure, packed from the top — the status when it is worth saying,
     * then whatever this archetype shows, then whatever is wrong.
     *
     * Packed rather than slotted, because the set is not fixed: a client has two rows
     * and a saturated store has five, and a figure absent from the middle of the list
     * must not leave a gap where it would have been. Two earlier layouts slotted by
     * index and both left holes — a client's suppressed `headroom` stranded `p99` in
     * the right-hand column with nothing beside it.
     */
    const rows = bodyRowsFor(state, drawable.component?.archetype);

    labels.rows.forEach(({ label, value }, index) => {
      const slot = layout.rows[index];
      const row = rows[index];

      // Blanked rather than left holding whatever it last showed, which is what a node
      // recovering from saturation would otherwise do with its vacated fault rows.
      place(label, slot?.label ?? position, row?.label ?? "");
      place(value, slot?.value ?? position, row?.value ?? "");
    });
  });
};

/** Every pooled `Text`, for adding and destroying them as one set. */
const everyText = (labels: NodeLabels): Text[] => [
  labels.name,
  labels.replicas,
  labels.meter,
  ...labels.rows.flatMap(({ label, value }) => [label, value]),
];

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
