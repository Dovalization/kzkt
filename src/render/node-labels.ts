import { Text } from "pixi.js";

import {
  formatErrorRate,
  formatLatency,
  formatRps,
  formatUtilisation,
  isFailing,
  shedFractionOf,
} from "@/engine/format";
import {
  cardBodyLayout,
  cardScale,
  meterReadingAnchor,
  nameAnchor,
  replicaAnchor,
} from "@/engine/node-geometry";
import { type Point, type Projector } from "@/engine/projection";

import { PALETTE } from "./palette";

import type { DrawableNode } from "./graph-layer";
import type { NodeState, NodeStatus } from "@/engine/schema";
import type { Container } from "pixi.js";

/**
 * The text on a node face, pooled by node id.
 *
 * The strip carries two: the name and the replica count. An open card carries
 * nine more — a status line and five label/value pairs — and they are pooled
 * whether it is open or not, because building eleven `Text` objects at the moment
 * a card opens is a stutter exactly when the eye is on it.
 *
 * Pooled because a `Text` rebuilt per frame costs a font-atlas entry sixty times
 * a second. Created once, moved and rescaled per frame, destroyed with the node.
 */

/**
 * What an open card lists, in the order it lists them.
 *
 * Two columns of three, which is what keeps an open card from being absurd: five
 * figures down one column is 90 units of body and paired they are 54. The pair
 * order matters — `util` opposite `p99` puts the two you compare on one line, and
 * `errors` opposite `shed` puts the two that usually move together on the next.
 *
 * `queued` is last and alone because it is the one figure with no other home on
 * any surface, and the sixth cell is left empty rather than filled for symmetry.
 */
const STATS: readonly {
  label: string;
  of: (state: NodeState, hasCeiling: boolean) => string | undefined;
}[] = [
  {
    label: "util",
    of: (state, hasCeiling) => (hasCeiling ? formatUtilisation(state.utilisation) : undefined),
  },
  { label: "p99", of: (state) => formatLatency(state.latencyMs) },
  { label: "errors", of: (state) => formatErrorRate(state.errorRate) },
  { label: "shed", of: (state) => formatErrorRate(shedFractionOf(state)) },
  { label: "queued", of: (state) => formatRps(state.queueDepth) },
];

export interface NodeLabels {
  name: Text;
  replicas: Text;
  /** `used / total`, on the meter. What a percentage never said it was OF. */
  meter: Text;
  /** The status, in words — what the strip's glyph abbreviates. */
  status: Text;
  /** Label and value per stat, pooled whether the card is open or not. */
  stats: { label: Text; value: Text }[];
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
    status: body(PALETTE.label, 13),
    stats: STATS.map(() => ({ label: body(PALETTE.labelDim, 13), value: body(PALETTE.label, 13) })),
  };

  labels.name.anchor.set(0, 0.5);
  labels.replicas.anchor.set(0.5, 0.5);
  labels.meter.anchor.set(0.5, 0.5);
  labels.status.anchor.set(0, 0.5);
  labels.stats.forEach(({ label, value }) => {
    label.anchor.set(0, 0.5);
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

    const { position, open } = drawable;
    const grown = cardScale(open);
    // The card's own scale multiplies the projector's, so text grows with the box.
    const scale = Math.max(0.35, projector.scaleAt(position)) * grown;

    const place = (text: Text, anchor: Point, content?: string) => {
      if (content !== undefined && text.text !== content) text.text = content;
      // Hidden rather than transparent: a `Text` at alpha 0 still costs a draw
      // call, and a closed card has eleven of them.
      text.visible = text.alpha > 0.01 && text.text !== "";
      const screen = projector.project(anchor);
      text.position.set(screen.x, screen.y);
      text.scale.set(scale);
    };

    // Outside the card, so it has no width budget and needs no measuring — the
    // ellipsis machinery this replaced was only ever there because the name had
    // to stop short of the count.
    place(labels.name, nameAnchor(position, grown), drawable.component?.name ?? drawable.id);
    place(labels.replicas, replicaAnchor(position, grown), `×${drawable.replicas.toString()}`);

    const { state } = drawable;
    const layout = cardBodyLayout(position, grown);
    const isOpen = open > 0.9;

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
      meterReadingAnchor(position, grown),
      state && capacity > 0 ? `${formatRps(state.offeredRps)} / ${formatRps(capacity)} rps` : "",
    );

    // The body appears over the last tenth of the growth. Pixi has no cheap clip
    // here, so anything faded in earlier would show outside a card still growing.
    const alpha = isOpen ? (open - 0.9) / 0.1 : 0;
    const hasCeiling = (drawable.component?.capacity.rpsPerReplica ?? 0) > 0;

    labels.status.alpha = alpha;
    place(labels.status, layout.status, statusWordFor(state));

    labels.stats.forEach(({ label, value }, index) => {
      const slot = layout.stats[index];
      const stat = STATS[index];
      const figure = state && stat ? stat.of(state, hasCeiling) : undefined;

      label.alpha = alpha;
      value.alpha = alpha;
      place(label, slot?.label ?? position, figure === undefined ? "" : (stat?.label ?? ""));
      place(value, slot?.value ?? position, figure ?? "");
    });
  });
};

/** Every pooled `Text`, for adding and destroying them as one set. */
const everyText = (labels: NodeLabels): Text[] => [
  labels.name,
  labels.replicas,
  labels.meter,
  labels.status,
  ...labels.stats.flatMap(({ label, value }) => [label, value]),
];

/** What the status means, since the strip only carries a shape. */
/**
 * What the status line says, which is not always what `status` is called.
 *
 * A node can be `healthy` and FAILING at the same time — `status` is derived from
 * capacity and in-flight work, and neither moves when a hard-down dependency
 * starts rejecting everything. So a card was reading `healthy` with a red badge
 * below it and `errors 59%` two lines down, which is three surfaces on one card
 * disagreeing.
 *
 * The failure wins the line when it happens, because it is the more urgent fact
 * and because the card should not contradict itself. The capacity status is still
 * recoverable from the meter and from `util`.
 */
const statusWordFor = (state: NodeState | undefined): string => {
  if (!state) return "not solved yet";
  if (state.status === "idle" || state.status === "healthy") {
    return isFailing(state)
      ? `failing — ${formatErrorRate(state.errorRate)} of requests`
      : STATUS_WORD[state.status];
  }

  return STATUS_WORD[state.status];
};

const STATUS_WORD: Record<NodeStatus, string> = {
  idle: "no traffic reaches this",
  healthy: "healthy",
  queueing: "queueing — work is waiting",
  shedding: "shedding — dropping requests",
  saturated: "saturated — past capacity",
  down: "down",
};
