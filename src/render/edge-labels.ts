import { Graphics, Text } from "pixi.js";

import { type DetailTier, showsFigures } from "@/board/detail-tier";
import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgeAnnotations } from "@/board/edge-badges";
import { getEdgeApexPoint } from "@/board/edge-geometry";
import { type Projector } from "@/board/projection";

import { getThemeFont, PALETTE, TEXT_SIZE } from "./theme";

import type { RenderableNode } from "./graph-layer";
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
export interface EdgeAnnotationView {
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
const ROW_HEIGHT_PX = TEXT_SIZE.nodeLabel + PLATE_PADDING_PX.y * 2 + 2;

const build = (): EdgeAnnotationView => ({
  plate: new Graphics(),
  text: new Text({
    text: "",
    style: {
      fill: PALETTE.labelDim,
      fontFamily: getThemeFont(),
      fontSize: TEXT_SIZE.nodeLabel,
    },
  }),
});

const destroyEdgeAnnotationView = (annotation: EdgeAnnotationView): void => {
  // `destroy` detaches from the parent itself, so no `removeChild` beside it.
  annotation.text.destroy();
  annotation.plate.destroy();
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
export const renderEdgeAnnotations = (
  container: Container,
  pool: Map<string, EdgeAnnotationView>,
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

  [...pool.entries()].forEach(([id, annotation]) => {
    if (drawn.has(id)) return;

    destroyEdgeAnnotationView(annotation);
    pool.delete(id);
  });

  if (!showsFigures(tier)) {
    pool.forEach((annotation) => {
      annotation.text.visible = false;
      annotation.plate.clear();
    });
    return;
  }

  const getEndpoint = (nodeId: string) => byId.get(nodeId);

  const attachments = resolveEdgeAttachments(design, getEndpoint);

  drawn.forEach(({ text, row, rows, edgeId }, id) => {
    const attachment = attachments.get(edgeId);
    // No attachment means an end is off screen and the line itself draws
    // nothing, so what it says has nowhere to be either.
    if (!attachment) return;

    const existing = pool.get(id);
    const annotation = existing ?? build();

    if (!existing) {
      container.addChild(annotation.plate, annotation.text);
      pool.set(id, annotation);
    }

    const apexPoint = getEdgeApexPoint(attachment.from, attachment.to, attachment);
    const screen = projector.project(apexPoint);
    const scale = Math.max(0.35, projector.getScaleAt(apexPoint));

    if (annotation.text.text !== text) annotation.text.text = text;
    annotation.text.visible = true;
    annotation.text.anchor.set(0.5);
    // Floored like a node's name, so a label on a far edge of a zoomed-out board
    // stays legible rather than collapsing into a smear. Set before the position
    // below, which measures the text it has just sized.
    annotation.text.scale.set(scale);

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

    annotation.text.position.set(screen.x, screen.y + stack);

    annotation.plate
      .clear()
      .roundRect(
        annotation.text.x - annotation.text.width / 2 - PLATE_PADDING_PX.x,
        annotation.text.y - annotation.text.height / 2 - PLATE_PADDING_PX.y,
        annotation.text.width + PLATE_PADDING_PX.x * 2,
        annotation.text.height + PLATE_PADDING_PX.y * 2,
        3,
      )
      .fill({ color: PALETTE.field, alpha: 0.85 });
  });
};
