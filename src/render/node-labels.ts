import { CanvasTextMetrics, Text, TextStyle, type TextStyleOptions } from "pixi.js";

import { type DetailTier, showsFigures } from "@/board/detail-tier";
import { buildBodyRows, getMeterReading, ROWS } from "@/board/node-figures";
import { getLabelPoint, LABEL_WIDTH, NAME_LINE_HEIGHT } from "@/board/node-geometry";
import {
  buildCardBodyLayout,
  buildStepperLayout,
  getMeterReadingPoint,
} from "@/board/node-geometry";
import { buildNodeLabelLines } from "@/board/node-label-fit";
import { type Point, type Projector } from "@/board/projection";
import { capitaliseLabel } from "@/shared/lib/format";

import { getRowStatusColour, getThemeFont, IDLE_ALPHA, PALETTE, TEXT_SIZE } from "./theme";

import type { RenderableNode } from "./graph-layer";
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

export interface NodeLabels {
  /**
   * ── The plate is gone ────────────────────────────────────────
   *
   * A translucent rounded rect sat behind the name so that an edge passing under it
   * stayed readable, "the one piece of a node drawn OUTSIDE its card, on bare board".
   * The crest took the band above the card at Phase 50 and the name moved inside it, so
   * there is no bare board behind it any more — the card's own fill is what separates it
   * from anything crossing, and a second surface over that read as a bar.
   */
  label: Text;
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

const createText = (fill: number, size: number) =>
  new Text({ text: "", style: { fill, fontFamily: getThemeFont(), fontSize: size } });

/** Padding around the name, in screen pixels, before the plate is drawn. */

/**
 * The plate behind a node's name, sized from the name AFTER it is placed.
 *
 * Only then is the text measured and scaled, so this cannot be folded into
 * `buildLabels`. `anchor` is left-middle, so the plate runs right from the
 * name's x and is centred on its y.
 *
 * Drawn on BOTH paths, including `shape`, where the name is the one thing a
 * card keeps — an edge leaving a node's top at that zoom runs behind exactly
 * the label that is still there.
 */

const buildNameStyle = (): TextStyleOptions => ({
  fill: PALETTE.label,
  fontFamily: getThemeFont(),
  fontSize: TEXT_SIZE.nodeLabel,
  fontWeight: "700",
  align: "center",
});

/** Measures a name as the visible one is laid out. Made on first use, as it needs the font. */
const nameMeasureStyle: { style: TextStyle | undefined } = { style: undefined };

const getNameWidth = (text: string): number => {
  const style = nameMeasureStyle.style ?? new TextStyle(buildNameStyle());
  nameMeasureStyle.style = style;

  return CanvasTextMetrics.measureText(text, style).width;
};

const MAXIMUM_BROKEN_NAMES = 500;
const brokenNames = new Map<string, string[]>();

const getNameLines = (name: string): string[] => {
  const lines = brokenNames.get(name) ?? buildNodeLabelLines(name, getNameWidth, LABEL_WIDTH);
  if (brokenNames.size >= MAXIMUM_BROKEN_NAMES) brokenNames.clear();
  brokenNames.set(name, lines);

  return lines;
};

const buildLabels = (): NodeLabels => {
  const labels: NodeLabels = {
    label: new Text({ text: "", style: buildNameStyle() }),
    replicas: new Text({
      text: "",
      style: { fill: PALETTE.labelDim, fontFamily: getThemeFont(), fontSize: TEXT_SIZE.nodeLabel },
    }),
    meter: createText(PALETTE.label, TEXT_SIZE.nodeMeter),
    /*
     * Row zero's label is BOLD and full-strength, because that row is different in kind
     * from the four below it: `replicas` is the one value on the card you can change,
     * where every other row is a reading. The pill around its count says the same thing
     * visually; this says it in the label column, where the eye goes first.
     *
     * Row zero is always the replicas row, the fixed slot `buildStepperLayout` picks in. On a
     * loud card whose status no figure shows, its label is the status word, in the status
     * colour, and the pill still gives the count.
     */
    rows: Array.from({ length: ROWS }, (_, index) => ({
      label:
        index === 0
          ? new Text({
              text: "",
              style: {
                fill: PALETTE.label,
                fontFamily: getThemeFont(),
                fontSize: TEXT_SIZE.nodeRow,
                fontWeight: "700",
              },
            })
          : createText(PALETTE.labelDim, TEXT_SIZE.nodeRow),
      value: createText(PALETTE.label, TEXT_SIZE.nodeRow),
    })),
  };

  labels.label.anchor.set(0.5, 0.5);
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
 * leaves the design.
 *
 * Drawn into the NODE's own container rather than one shared with every other
 * node's text, which is what `containerFor` resolves. A single text layer over a
 * single card layer put the back node's name on top of the front node's card
 * wherever two of them overlapped — `NodeStage` has the reasoning.
 */
export const renderLabels = (
  containerFor: (nodeId: string) => Container | undefined,
  pool: Map<string, NodeLabels>,
  projector: Projector,
  renderables: RenderableNode[],
  /** How much this zoom lets a card say. Nothing here is drawn at `shape`. */
  tier: DetailTier,
): void => {
  const live = new Set(renderables.map((renderable) => renderable.id));

  [...pool.entries()].forEach(([id, labels]) => {
    if (live.has(id)) return;
    // No `removeChild` beside it: `destroy` detaches from the parent itself, and
    // the parent here is a stage that this node leaving has very likely already
    // taken with it.
    getTexts(labels).forEach((text) => {
      text.destroy();
    });
    pool.delete(id);
  });

  renderables.forEach((renderable) => {
    // Looked up before anything is built, so a node with no stage yet costs no
    // eleven orphaned `Text` objects. It cannot happen — `renderNodes` runs first
    // and stages every renderable — which is exactly why it is cheap to honour.
    const container = containerFor(renderable.id);
    if (!container) return;

    const existing = pool.get(renderable.id);
    const labels = existing ?? buildLabels();

    if (!existing) {
      container.addChild(...getTexts(labels));
      pool.set(renderable.id, labels);
    }

    const { position } = renderable;
    // Floored, so text on a node at the far end of a zoomed-out board stays legible
    // rather than collapsing into a smear.
    const scale = Math.max(0.35, projector.getScaleAt(position));

    const place = (text: Text, point: Point, content?: string) => {
      if (content !== undefined && text.text !== content) text.text = content;
      // A figure with nothing to say is hidden rather than blanked: an empty `Text`
      // still costs a draw call, and a client suppresses two of them.
      text.visible = text.text !== "";
      const screen = projector.project(point);
      text.position.set(screen.x, screen.y);
      text.scale.set(scale);
    };

    // The name breaks onto a second line rather than grow the title strip. One line keeps the
    // font's own line height, so a name that fits sits where it always did.
    const placeName = () => {
      const lines = getNameLines(getNodeLabel(renderable));
      labels.label.style.lineHeight = lines.length > 1 ? NAME_LINE_HEIGHT : 0;
      place(labels.label, getLabelPoint(position), lines.join("\n"));
    };

    /*
     * At `shape`, the name and nothing else.
     *
     * The name survives because identity is the reason to zoom out at all: a
     * board of anonymous cards can be counted and traced but not READ, and the
     * type icon says which KIND a node is, never which one. It stays legible
     * across the whole band — `scale` is floored, so 13 units of name is nine
     * pixels at the top of it and never collapses below that.
     *
     * The figures go, and go before they are computed. This is the pass that
     * runs over the most nodes, since `shape` is the tier a whole design is
     * framed at, and each figure below costs a format call and a projection
     * before `place` could decide it was invisible. The pool is left intact so
     * zooming back in re-shows text already built and already correct.
     */
    if (!showsFigures(tier)) {
      getTexts(labels).forEach((text) => {
        text.visible = false;
      });
      placeName();
      return;
    }

    placeName();

    // Between the plates, in row zero. Centred on a FIXED-width slot rather than fitted
    // to its text, so `×9` becoming `×10` does not shift the plate beside it.
    place(
      labels.replicas,
      buildStepperLayout(position).count,
      `×${renderable.replicas.toString()}`,
    );

    const { state } = renderable;
    const layout = buildCardBodyLayout(position);

    const { nominalRps } = renderable;
    place(
      labels.meter,
      getMeterReadingPoint(position),
      state ? getMeterReading(state, nominalRps) : "",
    );

    /*
     * One row per figure, packed from the top — the status when it is worth saying,
     * then whatever this archetype shows, then whatever is wrong.
     *
     * Packed rather than slotted, because the set is not fixed: a client has two rows
     * and a saturated store has five, and a figure absent from the middle of the list
     * must not leave a gap where it would have been. Two earlier layouts slotted by
     * index and both left holes — a client's suppressed `utilisation` stranded `p99` in
     * the right-hand column with nothing beside it.
     */
    const rows = buildBodyRows(
      state,
      renderable.component?.archetype,
      renderable.component?.baseline.shedAbove,
      renderable.waitedOn && getNodeLabel(renderable.waitedOn),
    );

    /*
     * A node nothing reaches shows what a request WOULD cost, dimmed to say so.
     *
     * The figures are not wrong at zero — a p99 is a per-request cost, and it is
     * the reading somebody wants while a design is half-wired and no client has
     * been attached yet, so blanking the rows would take the useful answer away
     * along with the misleading one. What is wrong is presenting them at the
     * same strength as a live board's, beside a meter reading `0 / 15k rps`:
     * that reads as "this node is taking 415ms", which is a claim about now that
     * the model never made.
     *
     * The rows only. The name, the count and the meter are true whatever the
     * traffic, and the same `IDLE_ALPHA` an idle EDGE recedes to — one rule across both:
     * nothing flows here.
     */
    const readingAlpha = state && state.offeredRps <= 0 ? IDLE_ALPHA : 1;

    labels.rows.forEach(({ label, value }, index) => {
      const slot = layout.rows[index];
      const row = rows[index];

      label.alpha = readingAlpha;
      value.alpha = readingAlpha;

      // Blanked rather than left holding whatever it last showed, which is what a node
      // recovering from saturation would otherwise do with its vacated fault rows.
      place(label, slot?.label ?? position, row ? capitaliseLabel(row.label) : "");
      place(value, slot?.value ?? position, row?.value ?? "");

      /*
       * A row the status has TAKEN wears the status colour; every other row stays
       * neutral.
       *
       * Keyed on `row.status` rather than on `row.label === "utilisation"`, which is what it
       * was. That predicate was the pairing rule written a second time and in one place
       * only — it coloured a saturated node's usage and said nothing about a queueing
       * node's backlog, which is the other half of the same idea. `buildBodyRows` decides
       * which row the status took; this draws that decision rather than re-deriving it.
       */
      const statusColour = row && getRowStatusColour(row);
      value.style.fill = statusColour ?? PALETTE.label;
      // The label of a taken row is the status word, and it wears the colour with the figure.
      label.style.fill = statusColour ?? (index === 0 ? PALETTE.label : PALETTE.labelDim);
    });
  });
};

/**
 * The node's own name, else its component's, else its id. Its own name wins: without it a
 * board with a mobile and a web client reads "Client" twice. The id is the last resort,
 * for a node naming a component the registry does not have.
 */
export const getNodeLabel = (node: Pick<RenderableNode, "id" | "label" | "component">): string =>
  node.label ?? node.component?.title ?? node.id;

/** Every pooled `Text`, for adding and destroying them as one set. */
const getTexts = (labels: NodeLabels): Text[] => [
  labels.label,
  labels.replicas,
  labels.meter,
  ...labels.rows.flatMap(({ label, value }) => [label, value]),
];
