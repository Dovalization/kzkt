import { type Container, type Graphics, Text } from "pixi.js";

import { collectGroupMemberNodeIds, getGroupBounds } from "@/board/layout";
import { type Projector } from "@/board/projection";

import { getThemeFont, PALETTE, TEXT_SIZE } from "./theme";

import type { Design } from "kzkt/design/design";

/**
 * A group's flat panel — behind its member nodes, on the same z = 0 plane
 * everything else draws on. The square-on camera leaves no side to extrude a
 * group into (see CLAUDE.md's "flat group panels"), so this is the whole of
 * a group's visual language: an outlined, filled region and nothing more.
 *
 * Rounded, unlike a node's card, which is traced with square corners
 * (`traceRect` in `graph-layer.ts`) — the one deliberate shape difference on
 * the board, so a group's panel never reads as an oversized node.
 *
 * A world-space rect projects to an axis-aligned screen rect without
 * rotation only because the camera is square-on (pan and zoom, never tilt) —
 * the same fact `renderStepper`'s pill relies on to call `roundRect` directly
 * off two projected corners instead of tracing a path.
 */

const GROUP_CORNER_RADIUS = 18;

/** How far a group's name sits in from the panel's top-left corner, in world units. */
const LABEL_INSET = { x: 14, y: 12 };

export const renderGroups = (
  graphics: Graphics,
  projector: Projector,
  design: Pick<Design, "nodes" | "layout" | "groups">,
  selectedGroupIds: ReadonlySet<string>,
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

    graphics
      .roundRect(
        topLeft.x,
        topLeft.y,
        bottomRight.x - topLeft.x,
        bottomRight.y - topLeft.y,
        Math.max(4, GROUP_CORNER_RADIUS * scale),
      )
      .fill({ color: PALETTE.groupFill, alpha: 0.55 })
      .stroke({
        color: selected ? PALETTE.nodeSelected : PALETTE.groupStroke,
        width: Math.max(1, (selected ? 2.2 : 1.2) * scale),
        alpha: selected ? 0.9 : 0.7,
      });
  });
};

/**
 * Node ids `renderNodes` should paint as selected: the node selection itself,
 * plus every member of a selected group. A group's panel alone says which
 * nodes sit inside its region; it does not say that selecting the group
 * addressed those nodes specifically, which is what the outline is for —
 * clicking a group and getting no visible reaction on its members reads as
 * the click having missed.
 */
export const collectHighlightedNodeIds = (
  design: Pick<Design, "nodes" | "groups">,
  selectedNodeIds: ReadonlySet<string>,
  selectedGroupIds: ReadonlySet<string>,
): ReadonlySet<string> => {
  if (selectedGroupIds.size === 0) return selectedNodeIds;

  const groupsById = new Map((design.groups ?? []).map((group) => [group.id, group]));
  const memberIds = [...selectedGroupIds].flatMap((groupId) => {
    const group = groupsById.get(groupId);
    return group ? collectGroupMemberNodeIds(design, group) : [];
  });

  return memberIds.length > 0 ? new Set([...selectedNodeIds, ...memberIds]) : selectedNodeIds;
};

/** Each group's name, in the top-left corner of its panel, where no card's crest reaches. */
export const renderGroupLabels = (
  container: Container,
  pool: Map<string, Text>,
  projector: Projector,
  design: Pick<Design, "nodes" | "layout" | "groups">,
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

    if (text.text !== label) text.text = label;
    text.position.set(screen.x, screen.y);
    text.scale.set(Math.max(0.35, projector.getScaleAt(corner)));
  });
};
