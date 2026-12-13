import { Graphics, Text } from "pixi.js";

import { type DetailTier, showsFigures } from "@/board/detail-tier";
import { toDrawnAttachments } from "@/board/drawn-attachment";
import { type EdgeAttachment, resolveEdgeAttachments } from "@/board/edge-attachments";
import { buildEdgeAnnotations, type EdgeBadgeKind } from "@/board/edge-badges";
import {
  buildEdgePath,
  EDGE_BADGE_RADIUS,
  getEdgeBadgeBounds,
  getEdgeBadgeCentre,
} from "@/board/edge-geometry";
import {
  buildEdgeLabelPlacements,
  type EdgeLabelIconSpot,
  type EdgeLabelObstacles,
  type EdgeLabelRequest,
} from "@/board/edge-label-placement";
import { getDrawnCardBounds, getExtentBounds, getFooterBounds } from "@/board/node-frame";
import { BODY_INSET, getStackDepth } from "@/board/node-geometry";
import { type ScreenRect } from "@/board/picking";
import { type Point, type Projector, type ScreenSize, type WorldRect } from "@/board/projection";
import { MODE_COLOUR } from "@/shared/lib/colours";

import { renderEdgeBadge } from "./edge-layer";
import { getThemeColour, getThemeFont, PALETTE, TEXT_SIZE } from "./theme";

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

/** From the line to the near edge of a plate, in unscaled screen pixels. */
const LABEL_GAP_PX = 6;

/** From the rim of a mark on the line to the near edge of a plate, in unscaled screen pixels. */
const MARK_GAP_PX = 3;

/** From one plate to the next, in unscaled screen pixels. */
const ROW_GAP_PX = 2;

/** The widest a label shows when a hover or a selection brings it up from under a card. */
const RELAXED_WIDTH_PX = 200;

const buildText = (): Text =>
  new Text({
    text: "",
    style: {
      fill: PALETTE.labelDim,
      fontFamily: getThemeFont(),
      fontSize: TEXT_SIZE.nodeLabel,
      align: "center",
    },
  });

const build = (): EdgeAnnotationView => ({ plate: new Graphics(), text: buildText() });

const destroyEdgeAnnotationView = (annotation: EdgeAnnotationView): void => {
  // `destroy` detaches from the parent itself, so no `removeChild` beside it.
  annotation.text.destroy();
  annotation.plate.destroy();
};

/*
 * Measures text the way the visible one is laid out, with a text that is never on the stage.
 * Made on first use, because a module that builds a `Text` as it loads needs a font first.
 */
const probe: { text: Text | undefined } = { text: undefined };

const getProbeText = (text: string): Text => {
  const probeText = probe.text ?? buildText();
  probe.text = probeText;
  probeText.text = text;

  return probeText;
};

const getTextWidth = (text: string): number => getProbeText(text).width;

const toScreenBox = (bounds: WorldRect, projector: Projector): ScreenRect => {
  const first = projector.project({ x: bounds.minX, y: bounds.minY });
  const second = projector.project({ x: bounds.maxX, y: bounds.maxY });

  return {
    minX: Math.min(first.x, second.x),
    maxX: Math.max(first.x, second.x),
    minY: Math.min(first.y, second.y),
    maxY: Math.max(first.y, second.y),
  };
};

const getLineHeight = (): number => getProbeText("M").height;

export interface EdgeAnnotationObstaclesRequest {
  design: Design;
  attachments: ReadonlyMap<string, EdgeAttachment>;
  /**
   * Each card, how far its footer is drawn below it (`getOpenFooterDrop`), and how far its
   * replica stack reaches below it (`getStackDepth`).
   */
  cards: readonly { position: Point; footerDropUnits: number; stackUnits: number }[];
  edgeBadges: ReadonlyMap<string, readonly EdgeBadgeKind[]>;
  projector: Projector;
  screen: ScreenSize;
  coveredBottomPx: number;
}

/**
 * What a label keeps off, in screen space, with each edge's line. A card is kept clear as drawn:
 * with its footer while that is open, when the footer is a hard box, so no label covers a badge.
 */
export const buildEdgeAnnotationObstacles = ({
  design,
  attachments,
  cards,
  edgeBadges,
  projector,
  screen,
  coveredBottomPx,
}: EdgeAnnotationObstaclesRequest): {
  paths: Map<string, Point[]>;
  obstacles: EdgeLabelObstacles;
} => {
  /*
   * Placed in screen space, where the text has its size. The lines of EVERY edge and the box of
   * every card are what a label must keep off, so they are projected once, here.
   */
  const paths = new Map<string, Point[]>(
    design.edges.flatMap((edge) => {
      const attachment = attachments.get(edge.id);
      if (!attachment) return [];

      const path = buildEdgePath(attachment.from, attachment.to, attachment);
      return [[edge.id, path.map((point) => projector.project(point))] as const];
    }),
  );
  const cardBoxes = cards.map(({ position, footerDropUnits, stackUnits }) =>
    toScreenBox(
      {
        ...getExtentBounds(position),
        minY: getDrawnCardBounds(position, Math.max(footerDropUnits, stackUnits)).minY,
      },
      projector,
    ),
  );
  const footerBoxes = cards
    .filter(({ footerDropUnits }) => footerDropUnits > 0)
    .map(({ position }) => toScreenBox(getFooterBounds(position), projector));

  const badgeBoxes = design.edges.flatMap((edge) => {
    const attachment = attachments.get(edge.id);
    const kinds = edgeBadges.get(edge.id) ?? [];
    if (!attachment) return [];

    return kinds.map((_, index) =>
      toScreenBox(getEdgeBadgeBounds(attachment.from, attachment.to, index, attachment), projector),
    );
  });

  const coveredBoxes: ScreenRect[] =
    coveredBottomPx > 0
      ? [
          {
            minX: 0,
            maxX: screen.width,
            minY: screen.height - coveredBottomPx,
            maxY: screen.height,
          },
        ]
      : [];

  return {
    paths,
    obstacles: {
      lines: [...paths.values()],
      cards: cardBoxes,
      boxes: [...badgeBoxes, ...footerBoxes],
      hidden: coveredBoxes,
    },
  };
};

export interface EdgeAnnotationsRequest {
  /** The plates and words that sit beside their lines. Above the cards, so a plate can spill onto one. */
  container: Container;
  /** A label shown from under a card, above everything. */
  revealedContainer: Container;
  /** The discs of the labels that became icons. The glyph on each is drawn by the caller. */
  discs: Graphics;
  pool: Map<string, EdgeAnnotationView>;
  projector: Projector;
  design: Design;
  byId: Map<string, RenderableNode>;
  tier: DetailTier;
  selectedEdgeIds: ReadonlySet<string>;
  hoveredEdgeId: string | undefined;
  edgeBadges: ReadonlyMap<string, readonly EdgeBadgeKind[]>;
  screen: ScreenSize;
  /** The foot of the screen that the bottom panel covers, in pixels. A label under it cannot be read. */
  coveredBottomPx: number;
  /** How far each node's bottom port sits below its card — `getOpenFooterDrop`. */
  getFooterDrop: (nodeId: string) => number;
  /** The replica count each node ran — `BoardViewState.solvedReplicaCounts`. */
  solvedReplicaCounts: ReadonlyMap<string, number>;
}

/** Each named edge's rows and line, with the slot where its first badge goes. */
export const buildEdgeAnnotationRequests = ({
  design,
  attachments,
  paths,
  edgeBadges,
  projector,
}: {
  design: Design;
  /** As drawn (`toDrawnAttachments`), which is the line the badges are painted on. */
  attachments: ReadonlyMap<string, EdgeAttachment>;
  paths: ReadonlyMap<string, Point[]>;
  edgeBadges: ReadonlyMap<string, readonly EdgeBadgeKind[]>;
  projector: Projector;
}): EdgeLabelRequest[] =>
  design.edges.flatMap((edge) => {
    const path = paths.get(edge.id);
    const rows = buildEdgeAnnotations(edge);
    const attachment = attachments.get(edge.id);
    const hasBadge = (edgeBadges.get(edge.id)?.length ?? 0) > 0;
    const slotCentre =
      attachment &&
      projector.project(getEdgeBadgeCentre(attachment.from, attachment.to, 0, attachment));
    const slotBadge =
      attachment && hasBadge
        ? toScreenBox(getEdgeBadgeBounds(attachment.from, attachment.to, 0, attachment), projector)
        : undefined;
    const slot = slotCentre && { centre: slotCentre, ...(slotBadge ? { badge: slotBadge } : {}) };

    return path && rows.length > 0
      ? [{ edgeId: edge.id, rows, path, ...(slot ? { slot } : {}) }]
      : [];
  });

/**
 * Every named edge's name, pooled by edge id. Answers where each edge's label became an icon,
 * in world space, for the glyph that goes in the disc and for the pointer.
 *
 * Pooled for the reason `renderLabels` is: a `Text` rebuilt per frame costs a
 * font-atlas entry sixty times a second. Nothing is built for an edge with no
 * name, which is most of them — the pool is as sparse as the field.
 *
 * Nothing is drawn at `shape` either. A name here is not a card's, which keeps
 * its own at every distance because identity is the reason to zoom out; this
 * one annotates a line that is itself barely more than a stroke at that tier.
 */
export const renderEdgeAnnotations = ({
  container,
  revealedContainer,
  discs,
  pool,
  projector,
  design,
  byId,
  tier,
  selectedEdgeIds,
  hoveredEdgeId,
  edgeBadges,
  screen,
  coveredBottomPx,
  getFooterDrop,
  solvedReplicaCounts,
}: EdgeAnnotationsRequest): Map<string, EdgeLabelIconSpot> => {
  const drawn = new Map<string, { key: string; edgeId: string }>(
    design.edges.flatMap((edge) =>
      buildEdgeAnnotations(edge).map(
        ({ key }) => [`${edge.id}:${key}`, { key, edgeId: edge.id }] as const,
      ),
    ),
  );

  [...pool.entries()].forEach(([id, annotation]) => {
    if (drawn.has(id)) return;

    destroyEdgeAnnotationView(annotation);
    pool.delete(id);
  });

  discs.clear();

  if (!showsFigures(tier)) {
    pool.forEach((annotation) => {
      annotation.text.visible = false;
      annotation.plate.clear();
    });
    return new Map();
  }

  const getEndpoint = (nodeId: string) => byId.get(nodeId);

  const attachments = toDrawnAttachments(
    design,
    resolveEdgeAttachments(design, getEndpoint),
    getFooterDrop,
    solvedReplicaCounts,
  );
  const originScale = projector.getScaleAt({ x: 0, y: 0 });
  const scale = Math.max(0.35, originScale);

  const { paths, obstacles } = buildEdgeAnnotationObstacles({
    design,
    attachments,
    cards: [...byId.values()].map(({ id, position, replicas }) => ({
      position,
      footerDropUnits: getFooterDrop(id),
      stackUnits: getStackDepth(replicas),
    })),
    edgeBadges,
    projector,
    screen,
    coveredBottomPx,
  });

  const requests = buildEdgeAnnotationRequests({
    design,
    attachments,
    paths,
    edgeBadges,
    projector,
  });
  const lineHeight = getLineHeight() * scale;
  const iconRadius = Math.max(3.5, EDGE_BADGE_RADIUS * originScale);
  const placements = buildEdgeLabelPlacements(requests, obstacles, {
    getTextWidth: (text) => getTextWidth(text) * scale,
    lineHeight,
    padding: { x: PLATE_PADDING_PX.x * scale, y: PLATE_PADDING_PX.y * scale },
    gap: LABEL_GAP_PX * scale,
    markGap: MARK_GAP_PX * scale,
    rowGap: ROW_GAP_PX * scale,
    relaxedWidth: RELAXED_WIDTH_PX * scale,
    spillWidth: BODY_INSET * originScale,
    iconRadius,
  });

  const iconSpots = new Map<string, EdgeLabelIconSpot>();
  placements.forEach((placement, edgeId) => {
    if (!placement.icon) return;

    const world = projector.unproject(placement.icon.centre);
    if (!world) return;

    renderEdgeBadge(discs, placement.icon.centre, getThemeColour(MODE_COLOUR), originScale);
    iconSpots.set(edgeId, { centre: world, radius: placement.icon.radius / originScale });
  });

  drawn.forEach(({ key, edgeId }, id) => {
    const placement = placements.get(edgeId);
    // An icon is how an edge with a label that does not fit is hovered. The line itself shows
    // the words only once somebody selects it.
    const isRevealed =
      selectedEdgeIds.has(edgeId) || (edgeId === hoveredEdgeId && placement?.icon === undefined);
    const rows = placement?.clear ?? (isRevealed ? placement?.relaxed : undefined);
    const row = rows?.find((candidate) => candidate.key === key);
    const existing = pool.get(id);

    // No spot is clear, or an end is off screen and the line itself draws nothing.
    if (!row) {
      if (existing) {
        existing.text.visible = false;
        existing.plate.clear();
      }
      return;
    }

    const annotation = existing ?? build();
    if (!existing) pool.set(id, annotation);

    // A label that is shown over what it was kept off goes ABOVE the cards, which are what
    // would clip it.
    const parent = placement?.clear ? container : revealedContainer;
    if (annotation.text.parent !== parent) parent.addChild(annotation.plate, annotation.text);

    const wrapped = row.lines.join("\n");
    if (annotation.text.text !== wrapped) annotation.text.text = wrapped;
    annotation.text.visible = true;
    annotation.text.anchor.set(0.5);
    // Floored like a node's name, so a label on a far edge of a zoomed-out board
    // stays legible rather than collapsing into a smear.
    annotation.text.scale.set(scale);
    annotation.text.position.set(row.centre.x, row.centre.y);

    annotation.plate
      .clear()
      .roundRect(
        row.centre.x - row.width / 2,
        row.centre.y - row.height / 2,
        row.width,
        row.height,
        3,
      )
      .fill({ color: PALETTE.field, alpha: placement?.clear ? 0.85 : 1 });
  });

  return iconSpots;
};
