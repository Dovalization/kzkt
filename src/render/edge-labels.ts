import { Graphics, Text } from "pixi.js";

import { type DetailTier, drawsFigures } from "@/board/detail-tier";
import { resolveEdgeAnchors } from "@/board/edge-anchors";
import { edgeLabelAnchor } from "@/board/edge-geometry";
import { type Projector } from "@/board/projection";

import { PALETTE, TEXT_SIZE, themeFont } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { EdgeEndpoint } from "@/board/edge-geometry";
import type { Design } from "kzkt/design/design";
import type { Container } from "pixi.js";

/**
 * The name an edge was given, drawn beside it.
 *
 * **The one thing on an edge that is authored rather than derived**, which is
 * what earns it a place the edge chip could not. `docs/MILESTONE-44.md` built
 * that chip — a pill naming `fanout`, `retry` and a missing timeout — and
 * dropped it on four counts, the sharpest being that 25 of the corpus's 29
 * `fanout` declarations are `1`: a mark that says nothing on 86% of edges. The
 * rule it leaves behind is that **anything worth seeing on an edge already
 * raises a rule**, and a name is the exception that proves it rather than a
 * counterexample. `fetch line items` is not a verdict, no rule will ever say
 * it, and it appears only where somebody cared enough to type it.
 *
 * That last part is the density control a derived annotation cannot have. The
 * chip drew on every edge because it could; this draws on the few that are
 * named, and the corpus names four.
 */
export interface EdgeLabel {
  /**
   * A plate behind the name, for the same reason a node's has one: this is text
   * on bare board, with a grid under it and its own line beside it.
   */
  plate: Graphics;
  text: Text;
}

/** Padding around the name, in screen pixels, before the plate is drawn. */
const PLATE_PADDING = { x: 5, y: 2 };

const build = (): EdgeLabel => ({
  plate: new Graphics(),
  text: new Text({
    text: "",
    style: {
      fill: PALETTE.labelDim,
      fontFamily: themeFont(),
      fontSize: TEXT_SIZE.nodeName,
    },
  }),
});

const discard = (label: EdgeLabel): void => {
  // `destroy` detaches from the parent itself, so no `removeChild` beside it.
  label.text.destroy();
  label.plate.destroy();
};

/**
 * Every named edge's name, pooled by edge id.
 *
 * Pooled for the reason `renderLabels` is: a `Text` rebuilt per frame costs a
 * font-atlas entry sixty times a second. Nothing is built for an edge with no
 * name, which is most of them — the pool is as sparse as the field.
 *
 * Nothing is drawn at `shape` either. A name here is not a card's, which keeps
 * its own at every distance because identity is the reason to zoom out; this
 * one annotates a line that is itself barely more than a stroke at that tier.
 */
export const renderEdgeLabels = (
  container: Container,
  pool: Map<string, EdgeLabel>,
  projector: Projector,
  design: Design,
  byId: Map<string, RenderableNode>,
  tier: DetailTier,
): void => {
  const named = new Map(
    design.edges.flatMap((edge) => (edge.label ? [[edge.id, edge.label] as const] : [])),
  );

  [...pool.entries()].forEach(([id, label]) => {
    if (named.has(id)) return;

    discard(label);
    pool.delete(id);
  });

  if (!drawsFigures(tier)) {
    pool.forEach((label) => {
      label.text.visible = false;
      label.plate.clear();
    });
    return;
  }

  const lookup = (nodeId: string): EdgeEndpoint | undefined => {
    const renderable = byId.get(nodeId);
    return renderable
      ? { position: renderable.position, component: renderable.component }
      : undefined;
  };

  const attachments = resolveEdgeAnchors(design, lookup);

  design.edges.forEach((edge) => {
    const name = named.get(edge.id);
    const attachment = attachments.get(edge.id);
    // No attachment means an end is off screen and the line itself draws
    // nothing, so its name has nowhere to be either.
    if (!name || !attachment) return;

    const existing = pool.get(edge.id);
    const label = existing ?? build();

    if (!existing) {
      container.addChild(label.plate, label.text);
      pool.set(edge.id, label);
    }

    const anchor = edgeLabelAnchor(attachment.from, attachment.to, attachment);
    const screen = projector.project(anchor);

    if (label.text.text !== name) label.text.text = name;
    label.text.visible = true;
    label.text.anchor.set(0.5);
    label.text.position.set(screen.x, screen.y);
    // Floored like a node's name, so a label on a far edge of a zoomed-out board
    // stays legible rather than collapsing into a smear.
    label.text.scale.set(Math.max(0.35, projector.scaleAt(anchor)));

    label.plate
      .clear()
      .roundRect(
        label.text.x - label.text.width / 2 - PLATE_PADDING.x,
        label.text.y - label.text.height / 2 - PLATE_PADDING.y,
        label.text.width + PLATE_PADDING.x * 2,
        label.text.height + PLATE_PADDING.y * 2,
        3,
      )
      .fill({ color: PALETTE.field, alpha: 0.85 });
  });
};
