import { Text } from "pixi.js";

import { type DetailTier, showsFigures } from "@/board/detail-tier";
import {
  buildStatusBadgeGroups,
  getBadgeLevel,
  isStatusBadge,
  toBadgeRowShape,
} from "@/board/node-badges";
import { buildBodyRows, ROWS } from "@/board/node-figures";
import { getStatusWordPoint, STATUS_WORD } from "@/board/node-frame";
import { getLabelPoint } from "@/board/node-geometry";
import {
  buildCardBodyLayout,
  buildStepperLayout,
  getMeterReadingPoint,
} from "@/board/node-geometry";
import { type Point, type Projector } from "@/board/projection";
import { BADGE_LEVEL_COLOUR, STATUS_COLOUR } from "@/shared/lib/colours";
import { capitaliseLabel, formatRps } from "@/shared/lib/format";

import { getThemeColour, getThemeFont, IDLE_ALPHA, PALETTE, TEXT_SIZE } from "./theme";

import type { RenderableNode } from "./graph-layer";
import type { Finding } from "kzkt/simulation/output";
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
  /** The status word, beside the status badge under the card. */
  statusWord: Text;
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

const buildLabels = (): NodeLabels => {
  const labels: NodeLabels = {
    label: new Text({
      text: "",
      style: {
        fill: PALETTE.label,
        fontFamily: getThemeFont(),
        fontSize: TEXT_SIZE.nodeLabel,
        fontWeight: "700",
      },
    }),
    replicas: new Text({
      text: "",
      style: { fill: PALETTE.labelDim, fontFamily: getThemeFont(), fontSize: TEXT_SIZE.nodeLabel },
    }),
    meter: createText(PALETTE.label, TEXT_SIZE.nodeMeter),
    statusWord: createText(PALETTE.label, STATUS_WORD.fontSize),
    /*
     * Row zero's label is BOLD and full-strength, because that row is different in kind
     * from the four below it: `replicas` is the one value on the card you can change,
     * where every other row is a reading. The pill around its count says the same thing
     * visually; this says it in the label column, where the eye goes first.
     *
     * Set at BUILD time rather than per frame, which is only possible because row zero is
     * always `replicas` — the same fixed-slot guarantee `buildStepperLayout` depends on for
     * stable picking. If `buildBodyRows` ever packs something else into slot zero, this
     * bolds the wrong word and nothing will complain.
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
  labels.statusWord.anchor.set(0, 0.5);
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
  /** The worst finding on each node, which leads its badge row and so moves the word. */
  nodeFindings: ReadonlyMap<string, Finding>,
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
      place(labels.label, getLabelPoint(position), getNodeLabel(renderable));
      return;
    }

    // Outside the card, so it has no width budget and needs no measuring — the
    // ellipsise machinery this replaced existed only because the name had to stop short
    // of the count, and the count is not up here any more.
    place(labels.label, getLabelPoint(position), getNodeLabel(renderable));

    // Between the plates, in row zero. Centred on a FIXED-width slot rather than fitted
    // to its text, so `×9` becoming `×10` does not shift the plate beside it.
    place(
      labels.replicas,
      buildStepperLayout(position).count,
      `×${renderable.replicas.toString()}`,
    );

    const { state } = renderable;
    const layout = buildCardBodyLayout(position);

    /*
     * `used / total` on the meter, where `total` is the nominal capacity:
     * `replicas × replicaCapacityRps`, with the node's own setting for the rate.
     * This is what a bare percentage could never say: it names what the fraction
     * is OF, so pressing `+` visibly raises the denominator rather than only
     * shrinking the fill.
     *
     * Suppressed for a node with no capacity — a client has no total, so
     * `2.0k / 0` would be a claim rather than a reading.
     */
    const { nominalRps } = renderable;
    place(
      labels.meter,
      getMeterReadingPoint(position),
      state
        ? nominalRps > 0
          ? `${formatRps(state.offeredRps)} / ${formatRps(nominalRps)} rps`
          : // No ceiling, so no denominator and no track — `renderUtilisationBar` returns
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
     * index and both left holes — a client's suppressed `utilisation` stranded `p99` in
     * the right-hand column with nothing beside it.
     */
    const rows = buildBodyRows(
      state,
      renderable.component?.archetype,
      renderable.component?.baseline.shedAbove,
      renderable.waitedOn && getNodeLabel(renderable.waitedOn),
    );

    const badgeGroups = buildStatusBadgeGroups(state, nodeFindings.get(renderable.id));
    const statusBadge = badgeGroups.flatMap((group) => group.badges).find(isStatusBadge);
    const statusWordPoint = getStatusWordPoint(position, toBadgeRowShape(badgeGroups, rows));
    place(
      labels.statusWord,
      statusWordPoint ?? position,
      statusWordPoint && statusBadge ? statusBadge.label : "",
    );
    if (statusBadge) {
      labels.statusWord.style.fill = getThemeColour(BADGE_LEVEL_COLOUR[getBadgeLevel(statusBadge)]);
    }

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
      value.style.fill = row?.status ? getThemeColour(STATUS_COLOUR[row.status]) : PALETTE.label;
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
  labels.statusWord,
  ...labels.rows.flatMap(({ label, value }) => [label, value]),
];
