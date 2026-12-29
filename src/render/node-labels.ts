import { formatErrorRateOf, formatRpsOf } from "kzkt/simulation/figure-format";
import { CanvasTextMetrics, Text, TextStyle, type TextStyleOptions } from "pixi.js";

import { ZOOM_RANGE } from "@/board/camera";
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
import { capitaliseLabel, formatUtilisation } from "@/shared/lib/format";

import { getRowStatusColour, getThemeFont, IDLE_ALPHA, PALETTE, TEXT_SIZE } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { Container } from "pixi.js";

/**
 * The text on a node face, pooled by node id.
 *
 * The name, the replica count, the meter's reading, and for each body row a label,
 * the limit of its state and a value.
 *
 * Pooled because a `Text` rebuilt per frame costs a font-atlas entry sixty times
 * a second. Created once, moved and rescaled per frame, destroyed with the node.
 */

export interface NodeLabels {
  label: Text;
  replicas: Text;
  /** `used / total`, on the meter. What a percentage never said it was OF. */
  meter: Text;
  /** One large figure at the tier that shows no rows, and the word that says what it counts. */
  headline: Text;
  headlineCaption: Text;
  /**
   * One label/value pair per body row, pooled whether the row is used or not.
   *
   * Fixed at `ROWS` rather than sized to what a node currently shows, because the set
   * changes as traffic rises — a healthy node grows a status row and two fault rows
   * on the way to saturation — and building `Text` objects at that moment is a stutter
   * exactly when the eye is on the card.
   */
  rows: { label: Text; limit: Text; value: Text }[];
}

const LIMIT_GAP = 4;

/** In world units, so the figure scales with the card it sits on. */
const HEADLINE_SIZE = { figure: 44, caption: 20 };
const HEADLINE_OFFSET = { figure: 4, caption: -34 };
/** Below this a client's errors round to nothing a glance can use, and its rate says more. */
const HEADLINE_ERROR_FLOOR = 0.005;

/**
 * What one figure on a card says: its utilisation, or for a client its errors when there are
 * enough to show and its rate when there are not.
 */
const buildHeadline = (renderable: RenderableNode): { figure: string; caption: string } => {
  const { state } = renderable;
  if (!state) return { figure: "", caption: "" };
  if (renderable.component?.archetype === "client") {
    return state.errorRate >= HEADLINE_ERROR_FLOOR
      ? { figure: formatErrorRateOf(state, state.errorRate), caption: "errors" }
      : { figure: formatRpsOf(state, state.offeredRps), caption: "rps" };
  }
  return {
    figure: formatUtilisation(state.utilisation, renderable.component?.baseline.shedAbove),
    caption: "utilisation",
  };
};
/** A 9-unit limit centred on the line sits above the baseline of the 11-unit word beside it. */
const LIMIT_BASELINE_OFFSET = 0.9;

const createText = (fill: number, size: number) =>
  new Text({ text: "", style: { fill, fontFamily: getThemeFont(), fontSize: size } });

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
    headline: createText(PALETTE.label, HEADLINE_SIZE.figure),
    headlineCaption: createText(PALETTE.labelDim, HEADLINE_SIZE.caption),
    /*
     * Row zero's label is BOLD and full-strength, because that row is different in kind
     * from the four below it: `replicas` is the one value on the card you can change,
     * where every other row is a reading. The pill around its count says the same thing
     * visually; this says it in the label column, where the eye goes first.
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
      limit: createText(PALETTE.labelDim, TEXT_SIZE.nodeRowLimit),
      value: createText(PALETTE.label, TEXT_SIZE.nodeRow),
    })),
  };

  labels.label.anchor.set(0.5, 0.5);
  labels.replicas.anchor.set(0.5, 0.5);
  labels.meter.anchor.set(0.5, 0.5);
  labels.headline.anchor.set(0.5, 0.5);
  labels.headlineCaption.anchor.set(0.5, 0.5);
  labels.rows.forEach(({ label, limit, value }) => {
    label.anchor.set(0, 0.5);
    limit.anchor.set(0, 0.5);
    // Right-anchored, so a column of values lines up on its last digit — down a card
    // and across every card on the board, since the inset is the same for all of them.
    value.anchor.set(1, 0.5);
  });

  return labels;
};

/**
 * Labels, pooled by node id.
 */
export const renderLabels = (
  containerFor: (nodeId: string) => Container | undefined,
  pool: Map<string, NodeLabels>,
  projector: Projector,
  renderables: RenderableNode[],
  /** How much this zoom lets a card say. Nothing here is drawn at `shape`. */
  tier: DetailTier,
  showsHeadline = false,
  /** How visible each card's words and figures are, 0 to 1. */
  getWordsLevel: (nodeId: string) => number = () => 1,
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
    const container = containerFor(renderable.id);
    if (!container) return;

    const existing = pool.get(renderable.id);
    const labels = existing ?? buildLabels();

    if (!existing) {
      container.addChild(...getTexts(labels));
      pool.set(renderable.id, labels);
    }

    const words = getWordsLevel(renderable.id);
    getTexts(labels).forEach((text) => {
      text.alpha = words;
    });

    const { position } = renderable;
    // Smaller than the board lets anyone zoom, which only a watched board draws, the floored text
    // would be wider than its card: the card keeps its shape and its icon and says nothing.
    if (projector.getScaleAt(position) < ZOOM_RANGE.min) {
      getTexts(labels).forEach((text) => {
        text.visible = false;
      });
      return;
    }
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
      if (showsHeadline) {
        const headline = buildHeadline(renderable);
        place(
          labels.headline,
          { x: position.x, y: position.y + HEADLINE_OFFSET.figure },
          headline.figure,
        );
        place(
          labels.headlineCaption,
          { x: position.x, y: position.y + HEADLINE_OFFSET.caption },
          headline.caption,
        );
      }
      return;
    }

    labels.headline.visible = false;
    labels.headlineCaption.visible = false;
    placeName();

    // Between the plates, in row zero. Centred on a FIXED-width slot rather than fitted
    // to its text, so `×9` becoming `×10` does not shift the plate beside it.
    const replicaCount =
      renderable.component?.fixedReplicas === true ? "" : `×${renderable.replicas.toString()}`;
    place(labels.replicas, buildStepperLayout(position).count, replicaCount);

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
     */
    const rows = buildBodyRows(state, renderable.component?.archetype, {
      shedAbove: renderable.component?.baseline.shedAbove,
      waitedOnLabel: renderable.waitedOn && getNodeLabel(renderable.waitedOn),
      hasFixedReplicas: renderable.component?.fixedReplicas,
      unsettled: renderable.unsettled,
    });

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

    const hasCountRow = renderable.component?.fixedReplicas !== true;

    labels.rows.forEach(({ label, limit, value }, index) => {
      const slot = layout.rows[index];
      const row = rows[index];
      // A card with no count starts its readings in row zero, and they read as readings.
      const isCountRow = index === 0 && hasCountRow;
      const fontWeight = isCountRow ? "700" : "400";
      if (label.style.fontWeight !== fontWeight) label.style.fontWeight = fontWeight;

      label.alpha = readingAlpha * words;
      limit.alpha = readingAlpha * words;
      value.alpha = readingAlpha * words;

      // Blanked rather than left holding whatever it last showed, which is what a node
      // recovering from saturation would otherwise do with its vacated fault rows.
      place(label, slot?.label ?? position, row ? capitaliseLabel(row.label) : "");
      place(value, slot?.value ?? position, row?.value ?? "");
      place(limit, slot?.label ?? position, row?.limit ?? "");
      // After the label, which is as wide as its word, and level with its baseline.
      limit.position.x = label.position.x + label.width + LIMIT_GAP * scale;
      limit.position.y += LIMIT_BASELINE_OFFSET * scale;

      /*
       * A row the status has TAKEN wears the status colour; every other row stays
       * neutral.
       */
      const statusColour = row && getRowStatusColour(row);
      const plainColour = row?.isMuted ? PALETTE.labelDim : PALETTE.label;
      value.style.fill = statusColour ?? plainColour;
      // The label of a taken row is the status word, and it wears the colour with the figure.
      label.style.fill = statusColour ?? (isCountRow ? PALETTE.label : PALETTE.labelDim);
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
  labels.headline,
  labels.headlineCaption,
  ...labels.rows.flatMap(({ label, limit, value }) => [label, limit, value]),
];
