import { Graphics, Text } from "pixi.js";

import { type DetailTier, drawsFigures } from "@/board/detail-tier";
import { resolveEdgeAttachments } from "@/board/edge-anchors";
import { buildEdgeAnnotations } from "@/board/edge-badges";
import { getEdgeApexPoint } from "@/board/edge-geometry";
import { type Projector } from "@/board/projection";

import { getThemeFont, PALETTE, TEXT_SIZE } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { EdgeEndpoint } from "@/board/edge-geometry";
import type { Design } from "kzkt/design/design";
import type { Container } from "pixi.js";

/**
 * What an edge was told about itself, drawn beside it: its name, and what
 * crossing it costs.
 *
 * **Both are authored rather than derived**, which is what earns them a place
 * the edge chip could not. Phase 44 built that chip — a pill
 * naming `fanout`, `retry` and a missing timeout — and dropped it on four
 * counts, the sharpest being that 25 of the corpus's 29 `fanout` declarations
 * are `1`: a mark that says nothing on 86% of edges. The rule it leaves behind
 * is that **anything worth seeing on an edge already raises a rule**.
 *
 * These two are the exception that proves it, and they pass the same test twice.
 * `fetch line items` is not a verdict and no rule will ever say it. Neither is
 * `+70ms`: a cross-region hop is a legitimate design rather than a defect, so
 * nothing should fire on the number itself — what fires is a timeout that
 * cannot fit inside it, which is a different claim and belongs to a rule.
 *
 * And both appear only where somebody typed one, which is the density control a
 * derived annotation cannot have. The chip drew on every edge because it could.
 */
export interface EdgeLabel {
  /**
   * A plate behind the text, for the same reason a node's has one: this is text
   * on bare board, with a grid under it and its own line beside it.
   */
  plate: Graphics;
  text: Text;
}

/** Padding around the text, in screen pixels, before the plate is drawn. */
const PLATE_PADDING_PX = { x: 5, y: 2 };

/** One annotation to the next, in unscaled screen pixels. Clears the plate. */
const ROW_HEIGHT_PX = TEXT_SIZE.nodeName + PLATE_PADDING_PX.y * 2 + 2;

const build = (): EdgeLabel => ({
  plate: new Graphics(),
  text: new Text({
    text: "",
    style: {
      fill: PALETTE.labelDim,
      fontFamily: getThemeFont(),
      fontSize: TEXT_SIZE.nodeName,
    },
  }),
});

const destroyEdgeLabel = (label: EdgeLabel): void => {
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
  /*
   * Stacked in SCREEN space rather than placed on opposite sides of the line.
   * Two sides was tried and breaks on a vertical edge, where left and right put
   * two pieces of horizontal text at the same height a few units apart. `row`
   * is the slot each takes, counted per edge so a cost-only edge sits where a
   * name would rather than leaving a gap for one it does not have.
   */
  const drawn = new Map<string, { text: string; row: number; rows: number; edgeId: string }>(
    design.edges.flatMap((edge) => {
      const stated = buildEdgeAnnotations(edge);

      return stated.map(
        ({ key, text }, row) =>
          [`${edge.id}:${key}`, { text, row, rows: stated.length, edgeId: edge.id }] as const,
      );
    }),
  );

  [...pool.entries()].forEach(([id, label]) => {
    if (drawn.has(id)) return;

    destroyEdgeLabel(label);
    pool.delete(id);
  });

  if (!drawsFigures(tier)) {
    pool.forEach((label) => {
      label.text.visible = false;
      label.plate.clear();
    });
    return;
  }

  const getEndpoint = (nodeId: string): EdgeEndpoint | undefined => {
    const renderable = byId.get(nodeId);
    return renderable
      ? { position: renderable.position, component: renderable.component }
      : undefined;
  };

  const attachments = resolveEdgeAttachments(design, getEndpoint);

  drawn.forEach(({ text, row, rows, edgeId }, id) => {
    const attachment = attachments.get(edgeId);
    // No attachment means an end is off screen and the line itself draws
    // nothing, so what it says has nowhere to be either.
    if (!attachment) return;

    const existing = pool.get(id);
    const label = existing ?? build();

    if (!existing) {
      container.addChild(label.plate, label.text);
      pool.set(id, label);
    }

    const anchor = getEdgeApexPoint(attachment.from, attachment.to, attachment);
    const screen = projector.project(anchor);
    const scale = Math.max(0.35, projector.getScaleAt(anchor));

    if (label.text.text !== text) label.text.text = text;
    label.text.visible = true;
    label.text.anchor.set(0.5);
    // Floored like a node's name, so a label on a far edge of a zoomed-out board
    // stays legible rather than collapsing into a smear. Set before the position
    // below, which measures the text it has just sized.
    label.text.scale.set(scale);

    /*
     * ON the line, not beside it, with the plate below knocking the line out
     * behind the text.
     *
     * Beside was tried twice and read as detached both times — a fixed offset
     * across the line leaves the text floating in the gap, and clearing the
     * text's full extent (which a vertical edge needs, since a name is many
     * times wider than it is tall) pushes it further still. The plate already
     * exists for text on bare board; letting it cut the line is what makes the
     * annotation read as belonging to the edge rather than near it.
     *
     * A stack of two is centred on the apex rather than hung below it, so one
     * annotation and two sit in the same place on the line.
     */
    const stack = (row - (rows - 1) / 2) * ROW_HEIGHT_PX * scale;

    label.text.position.set(screen.x, screen.y + stack);

    label.plate
      .clear()
      .roundRect(
        label.text.x - label.text.width / 2 - PLATE_PADDING_PX.x,
        label.text.y - label.text.height / 2 - PLATE_PADDING_PX.y,
        label.text.width + PLATE_PADDING_PX.x * 2,
        label.text.height + PLATE_PADDING_PX.y * 2,
        3,
      )
      .fill({ color: PALETTE.field, alpha: 0.85 });
  });
};
