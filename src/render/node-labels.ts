import { Text } from "pixi.js";

import {
  formatErrorRate,
  formatLatency,
  formatRps,
  formatUtilisation,
  shedFractionOf,
} from "@/engine/format";
import {
  cardBodyLayout,
  cardScale,
  nameAnchor,
  nameWidthBudget,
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
  /** The status, in words — what the strip's glyph abbreviates. */
  status: Text;
  /** Label and value per stat, pooled whether the card is open or not. */
  stats: { label: Text; value: Text }[];
  /**
   * The last name this label was asked to fit, and the budget it fitted against.
   *
   * Measuring is the expensive part, so it happens when the input changes rather
   * than every frame. Both parts have to match for the cached result to be
   * reusable, because the budget moves if the footprint ever does.
   */
  fittedFor: string;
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
    status: body(PALETTE.label, 13),
    stats: STATS.map(() => ({ label: body(PALETTE.labelDim, 13), value: body(PALETTE.label, 13) })),
    fittedFor: "",
  };

  labels.name.anchor.set(0, 0.5);
  labels.replicas.anchor.set(1, 0.5);
  labels.status.anchor.set(0, 0.5);
  labels.stats.forEach(({ label, value }) => {
    label.anchor.set(0, 0.5);
    value.anchor.set(1, 0.5);
  });

  return labels;
};

/**
 * A name, trimmed to fit, with an ellipsis if it had to be.
 *
 * Names are user-authored and used to overflow silently — straight off the end of
 * the face, across whatever was behind it, at any length. That was survivable
 * with a centred caption and is not on a strip, where the name's neighbour is the
 * replica count.
 *
 * Measured rather than cut at a character count, because `NoSQL Store` and
 * `IIIIIIIIIII` are the same length and nothing like the same width. Pixi reports
 * `Text.width` in unscaled pixels and the budget is in world units, which are the
 * same thing at zoom 1 — and the label's own `scale` handles zoom, so the
 * comparison is zoom-independent and needs no redoing on a pan.
 *
 * Longest-first rather than a binary search: names are short, this runs only when
 * the name or the budget changes, and a wrong midpoint would be harder to read
 * than a walk.
 */
const widthOf = (text: Text, candidate: string): number => {
  // Pixi measures by laying out, so the only way to ask "how wide would this be"
  // is to assign it. The caller assigns the winner afterwards regardless.
  text.text = candidate;
  return text.width;
};

const fitName = (text: Text, raw: string, budget: number): void => {
  if (widthOf(text, raw) <= budget) return;

  const fitted = Array.from({ length: raw.length }, (_, index) => raw.length - 1 - index)
    .map((length) => `${raw.slice(0, length).trimEnd()}…`)
    .find((candidate) => widthOf(text, candidate) <= budget);

  text.text = fitted ?? "…";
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

    const raw = drawable.component?.name ?? drawable.id;
    const budget = nameWidthBudget(position);
    const fittedFor = `${raw}@${budget.toString()}`;
    if (labels.fittedFor !== fittedFor) {
      fitName(labels.name, raw, budget);
      labels.fittedFor = fittedFor;
    }

    const count = `×${drawable.replicas.toString()}`;
    if (labels.replicas.text !== count) labels.replicas.text = count;

    const place = (text: Text, anchor: Point, content?: string) => {
      if (content !== undefined && text.text !== content) text.text = content;
      // Hidden rather than transparent: a `Text` at alpha 0 still costs a draw
      // call, and a closed card has eleven of them.
      text.visible = text.alpha > 0.01 && text.text !== "";
      const screen = projector.project(anchor);
      text.position.set(screen.x, screen.y);
      text.scale.set(scale);
    };

    place(labels.name, nameAnchor(position, grown));

    /*
     * The count moves when the card opens: on the strip it is text at the row's
     * end, and in an open card it sits between the plates that change it. Same
     * `Text`, two homes — which is why it is centre-anchored, so neither reading
     * is off-centre.
     */
    const { state } = drawable;
    const layout = cardBodyLayout(position, grown);
    const isOpen = open > 0.9;
    // Right-anchored on the strip so it stops short of the toggle; centred once
    // it is between the plates, so neither reading sits off its own axis.
    labels.replicas.anchor.set(isOpen ? 0.5 : 1, 0.5);
    place(labels.replicas, isOpen ? layout.stepper.count : replicaAnchor(position, grown));

    // The body appears over the last tenth of the growth. Pixi has no cheap clip
    // here, so anything faded in earlier would show outside a card still growing.
    const alpha = isOpen ? (open - 0.9) / 0.1 : 0;
    const hasCeiling = (drawable.component?.capacity.rpsPerReplica ?? 0) > 0;

    labels.status.alpha = alpha;
    place(labels.status, layout.status, state ? STATUS_WORD[state.status] : "not solved yet");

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
  labels.status,
  ...labels.stats.flatMap(({ label, value }) => [label, value]),
];

/** What the status means, since the strip only carries a shape. */
const STATUS_WORD: Record<NodeStatus, string> = {
  idle: "no traffic reaches this",
  healthy: "healthy",
  queueing: "queueing — work is waiting",
  shedding: "shedding — dropping requests",
  saturated: "saturated — past capacity",
  down: "down",
};
