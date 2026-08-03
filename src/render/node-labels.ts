import { Text } from "pixi.js";

import { nameAnchor, nameWidthBudget, replicaAnchor } from "@/engine/node-geometry";
import { type Point, type Projector } from "@/engine/projection";

import { PALETTE } from "./palette";

import type { DrawableNode } from "./graph-layer";
import type { Container } from "pixi.js";

/**
 * The text on a node face, pooled by node id.
 *
 * Two pieces now: the name and the replica count. Every FIGURE moved to the
 * hover reveal when the face became a strip — see `node-geometry`, which carries
 * the arithmetic for why nothing else fits.
 *
 * Pooled because a `Text` rebuilt per frame costs a font-atlas entry sixty times
 * a second. Created once, moved and rescaled per frame, destroyed with the node.
 */

export interface NodeLabels {
  name: Text;
  replicas: Text;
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
    fittedFor: "",
  };

  labels.name.anchor.set(0, 0.5);
  labels.replicas.anchor.set(1, 0.5);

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
    [labels.name, labels.replicas].forEach((text) => {
      container.removeChild(text);
      text.destroy();
    });
    pool.delete(id);
  });

  drawables.forEach((drawable) => {
    const existing = pool.get(drawable.id);
    const labels = existing ?? buildLabels();

    if (!existing) {
      container.addChild(labels.name, labels.replicas);
      pool.set(drawable.id, labels);
    }

    const { position } = drawable;
    const scale = Math.max(0.35, projector.scaleAt(position));

    const raw = drawable.component?.name ?? drawable.id;
    const budget = nameWidthBudget(position);
    const fittedFor = `${raw}@${budget.toString()}`;
    if (labels.fittedFor !== fittedFor) {
      fitName(labels.name, raw, budget);
      labels.fittedFor = fittedFor;
    }

    const count = `×${drawable.replicas.toString()}`;
    if (labels.replicas.text !== count) labels.replicas.text = count;

    const place = (text: Text, anchor: Point) => {
      const screen = projector.project(anchor);
      text.position.set(screen.x, screen.y);
      text.scale.set(scale);
    };

    place(labels.name, nameAnchor(position));
    place(labels.replicas, replicaAnchor(position));
  });
};
