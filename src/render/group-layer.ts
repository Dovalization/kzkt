import { type Container, type Graphics, Text } from "pixi.js";

import {
  getGroupOutline,
  GROUP_KIND_LOOK,
  type GroupGlyph,
  type GroupKind,
} from "@/board/group-kinds";
import { getGroupBounds } from "@/board/layout";
import { type Projector } from "@/board/projection";

import { strokeFlowDashes } from "./flow-dashes";
import { getThemeFont, PALETTE, TEXT_SIZE } from "./theme";
import { getGroupGlyphIcon, type IconPlacement, type PooledIcon, renderIcons } from "./type-icons";

import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";

/**
 * A group's flat panel, behind its member nodes.
 *
 * Rounded, unlike a node's card, which is traced with square corners
 * (`traceRect` in `graph-layer.ts`) — the one deliberate shape difference on
 * the board, so a group's panel never reads as an oversized node.
 */

const GROUP_CORNER_RADIUS = 18;

/** How far a group's name sits in from the panel's top-left corner, in world units. */
const LABEL_INSET = { x: 14, y: 12 };

/** Screen pixels, so that the pattern reads the same at every zoom tier. */
const BOUNDARY_DASH = { length: 10, gap: 6 };

const CORNER_SEGMENT_COUNT = 6;

/** The solid outline's 0.7, a step up. The same hue, so that no new colour means anything. */
const BOUNDARY_ALPHA = 1;

/** Clear space between the edges of the two lines of a doubled outline, in screen pixels. */
const DOUBLE_OUTLINE_GAP_PX = 3.5;

/** A glyph's diameter against the name's type size, and the gap after it, in type sizes. */
const GLYPH_DIAMETER_RATIO = 1.15;
const GLYPH_GAP_RATIO = 0.4;

/**
 * The outline of a rounded rectangle as a closed polyline, for the dash walker, which follows
 * points and has no idea what an arc is.
 */
const traceRoundedRectangle = (box: {
  left: number;
  top: number;
  width: number;
  height: number;
  requestedRadius: number;
}): Point[] => {
  const { left, top, width, height, requestedRadius } = box;
  const radius = Math.min(requestedRadius, width / 2, height / 2);
  const right = left + width;
  const bottom = top + height;
  const corners = [
    { centre: { x: left + radius, y: top + radius }, startAngle: Math.PI },
    { centre: { x: right - radius, y: top + radius }, startAngle: Math.PI * 1.5 },
    { centre: { x: right - radius, y: bottom - radius }, startAngle: 0 },
    { centre: { x: left + radius, y: bottom - radius }, startAngle: Math.PI / 2 },
  ];

  const outline = corners.flatMap(({ centre, startAngle }) =>
    Array.from({ length: CORNER_SEGMENT_COUNT + 1 }, (_, step) => {
      const angle = startAngle + ((Math.PI / 2) * step) / CORNER_SEGMENT_COUNT;
      return { x: centre.x + radius * Math.cos(angle), y: centre.y + radius * Math.sin(angle) };
    }),
  );

  const [first] = outline;
  return first ? [...outline, first] : outline;
};

const getGlyphs = (kinds: readonly GroupKind[] | undefined): GroupGlyph[] =>
  (kinds ?? []).flatMap((kind) => GROUP_KIND_LOOK[kind].glyph ?? []);

/** How far outside the panel the ring of a linked group stands, in screen pixels. */
const LINKED_RING_GAP_PX = 6;

export const renderGroups = (
  graphics: Graphics,
  projector: Projector,
  design: Pick<Design, "nodes" | "layout" | "groups">,
  selectedGroupIds: ReadonlySet<string>,
  groupKindsById: ReadonlyMap<string, readonly GroupKind[]>,
  linkedGroupId: string | undefined,
): void => {
  graphics.clear();

  const panels = (design.groups ?? []).flatMap((group) => {
    const bounds = getGroupBounds(design, group);
    return bounds ? [{ group, bounds }] : [];
  });

  // Largest first, so a group nested inside another draws on top of it
  // instead of being buried under its parent's own fill — nesting is read
  // from the geometry here, not from `parentId`, since containment can arise
  // either way `Group.childIds` is allowed to express it.
  const ordered = [...panels].sort(
    (left, right) =>
      (right.bounds.maxX - right.bounds.minX) * (right.bounds.maxY - right.bounds.minY) -
      (left.bounds.maxX - left.bounds.minX) * (left.bounds.maxY - left.bounds.minY),
  );

  ordered.forEach(({ group, bounds }) => {
    const topLeft = projector.project({ x: bounds.minX, y: bounds.maxY });
    const bottomRight = projector.project({ x: bounds.maxX, y: bounds.minY });
    const scale = projector.getScaleAt({
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    });
    const selected = selectedGroupIds.has(group.id);
    const outline = getGroupOutline(groupKindsById.get(group.id));
    const cornerRadius = Math.max(4, GROUP_CORNER_RADIUS * scale);
    const width = bottomRight.x - topLeft.x;
    const height = bottomRight.y - topLeft.y;
    const stroke = {
      color: selected ? PALETTE.nodeSelected : PALETTE.groupStroke,
      width: Math.max(1, (selected ? 2.2 : 1.2) * scale),
      alpha: selected ? 0.9 : 0.7,
    };

    // The ring of a linked group, in the canvas cyan over a soft glow, as a linked node's.
    if (group.id === linkedGroupId) {
      const gap = LINKED_RING_GAP_PX;
      const ring = [
        topLeft.x - gap,
        topLeft.y - gap,
        width + gap * 2,
        height + gap * 2,
        cornerRadius + gap,
      ] as const;
      graphics.roundRect(...ring).stroke({ color: PALETTE.nodeSelected, width: 8, alpha: 0.18 });
      graphics.roundRect(...ring).stroke({ color: PALETTE.nodeSelected, width: 2 });
    }

    graphics
      .roundRect(topLeft.x, topLeft.y, width, height, cornerRadius)
      .fill({ color: PALETTE.groupFill, alpha: 0.55 });

    if (outline === "dashed") {
      strokeFlowDashes(
        graphics,
        traceRoundedRectangle({
          left: topLeft.x,
          top: topLeft.y,
          width,
          height,
          requestedRadius: cornerRadius,
        }),
        {
          dashOffsetPx: 0,
          colour: stroke.color,
          widthPx: stroke.width,
          pattern: BOUNDARY_DASH,
          opacityShare: selected ? stroke.alpha : BOUNDARY_ALPHA,
          cap: "butt",
          isClosed: true,
        },
      );
      return;
    }

    graphics.roundRect(topLeft.x, topLeft.y, width, height, cornerRadius).stroke(stroke);

    if (outline === "double") {
      const inset = Math.min(DOUBLE_OUTLINE_GAP_PX + stroke.width, width / 4, height / 4);
      graphics
        .roundRect(
          topLeft.x + inset,
          topLeft.y + inset,
          width - inset * 2,
          height - inset * 2,
          Math.max(2, cornerRadius - inset),
        )
        .stroke(stroke);
    }
  });
};

/** Each group's name, in the top-left corner of its panel, where no card's crest reaches. */
export const renderGroupLabels = (
  container: Container,
  pool: Map<string, Text>,
  glyphPool: Map<string, PooledIcon>,
  projector: Projector,
  design: Pick<Design, "nodes" | "layout" | "groups">,
  groupKindsById: ReadonlyMap<string, readonly GroupKind[]>,
): void => {
  const drawn = new Map(
    (design.groups ?? []).flatMap((group) => {
      const bounds = getGroupBounds(design, group);
      return bounds ? [[group.id, { label: group.label, bounds }] as const] : [];
    }),
  );

  [...pool.entries()].forEach(([groupId, text]) => {
    if (drawn.has(groupId)) return;

    text.destroy();
    pool.delete(groupId);
  });

  drawn.forEach(({ label, bounds }, groupId) => {
    const existing = pool.get(groupId);
    const text =
      existing ??
      new Text({
        text: "",
        style: {
          fill: PALETTE.labelDim,
          fontFamily: getThemeFont(),
          fontSize: TEXT_SIZE.nodeLabel,
        },
      });

    if (!existing) {
      container.addChild(text);
      pool.set(groupId, text);
    }

    const corner = { x: bounds.minX + LABEL_INSET.x, y: bounds.maxY - LABEL_INSET.y };
    const screen = projector.project(corner);
    const labelScale = Math.max(0.35, projector.getScaleAt(corner));
    const glyphCount = getGlyphs(groupKindsById.get(groupId)).length;
    const glyphsShiftPx =
      TEXT_SIZE.nodeLabel * labelScale * (GLYPH_DIAMETER_RATIO + GLYPH_GAP_RATIO) * glyphCount;

    if (text.text !== label) text.text = label;
    text.position.set(screen.x + glyphsShiftPx, screen.y);
    text.scale.set(labelScale);
  });

  const glyphed = [...drawn.entries()].flatMap(([groupId, { bounds }]) => {
    const glyphs = getGlyphs(groupKindsById.get(groupId));
    if (glyphs.length === 0) return [];

    const corner = { x: bounds.minX + LABEL_INSET.x, y: bounds.maxY - LABEL_INSET.y };
    const screen = projector.project(corner);
    const diameterPx =
      TEXT_SIZE.nodeLabel * Math.max(0.35, projector.getScaleAt(corner)) * GLYPH_DIAMETER_RATIO;
    const stepPx = diameterPx * (1 + GLYPH_GAP_RATIO / GLYPH_DIAMETER_RATIO);
    const placements: IconPlacement[] = glyphs.map((glyph, index) => ({
      slot: glyph,
      icon: getGroupGlyphIcon(glyph),
      centre: { x: screen.x + diameterPx / 2 + stepPx * index, y: screen.y + diameterPx / 2 },
      radiusPx: diameterPx / 2,
    }));
    return [{ id: groupId, placements }];
  });

  renderIcons(
    () => container,
    glyphPool,
    glyphed,
    (group) => group.placements,
  );
};
