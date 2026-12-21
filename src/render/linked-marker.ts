import { type Graphics } from "pixi.js";

import { PALETTE } from "./theme";

import type { MarkerPlacement } from "@/board/subject-links";

const MARKER_RADIUS_PX = 11;
const CHEVRON_REACH_PX = 4;

/**
 * The disc at the edge of the board that points to a linked subject off screen, with a chevron
 * toward it. In screen space, so a zoom does not change its size.
 */
export const renderLinkedMarker = (
  graphics: Graphics,
  marker: MarkerPlacement | undefined,
): void => {
  graphics.clear();
  if (!marker) return;

  const { point, angle } = marker;
  graphics.circle(point.x, point.y, MARKER_RADIUS_PX + 4).fill({
    color: PALETTE.nodeSelected,
    alpha: 0.2,
  });
  graphics.circle(point.x, point.y, MARKER_RADIUS_PX).fill({ color: PALETTE.nodeSelected });

  const toward = { x: Math.cos(angle), y: Math.sin(angle) };
  const across = { x: -toward.y, y: toward.x };
  const tip = {
    x: point.x + toward.x * CHEVRON_REACH_PX,
    y: point.y + toward.y * CHEVRON_REACH_PX,
  };
  const back = {
    x: point.x - toward.x * CHEVRON_REACH_PX,
    y: point.y - toward.y * CHEVRON_REACH_PX,
  };
  graphics
    .moveTo(back.x + across.x * CHEVRON_REACH_PX, back.y + across.y * CHEVRON_REACH_PX)
    .lineTo(tip.x, tip.y)
    .lineTo(back.x - across.x * CHEVRON_REACH_PX, back.y - across.y * CHEVRON_REACH_PX)
    .stroke({ color: PALETTE.field, width: 2.4, cap: "round", join: "round" });
};
