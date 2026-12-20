import { fitCamera, moveFocusTo } from "./camera";
import { getDesignExtentBounds } from "./layout";

import type { Camera, ScreenSize } from "./projection";
import type { Design } from "kzkt/design/design";

/**
 * Breathing room around a framed design, in screen pixels.
 *
 * `fitCamera` already keeps a tenth back, which is a RATIO — so a wide board
 * gets a wide margin and a short one gets a thin one, and the outermost card's
 * label ends up nearly touching the top edge on a laptop. This is the fixed
 * part of the same idea, and it deliberately knows nothing about the inspector:
 * that panel is closed unless something is selected, so a camera that budgeted
 * for it would leave a gap on every board nobody had clicked.
 */
const FIT_PADDING = 24;

/** The parts of the board's edge that a panel covers, in screen pixels. */
export interface CoveredEdges {
  coveredTopPx: number;
  coveredBottomPx: number;
}

/**
 * The camera that frames a design in what the panels leave visible, or `null` to leave the one we
 * have.
 *
 * `null` for the single-node case deliberately, and it is the whole reason this is a predicate
 * rather than an unconditional fit: framing one 192-unit face in a 700-pixel viewport zooms hard
 * into a lone client, which is worse than the default and is what every new draft and every
 * starterless scenario opens as.
 */
export const buildFittedCamera = (
  camera: Camera,
  design: Pick<Design, "nodes" | "layout">,
  screen: ScreenSize,
  covered: CoveredEdges,
): Camera | null => {
  if (design.nodes.length < 2) return null;

  const bounds = getDesignExtentBounds(design);
  const visibleHeight = screen.height - covered.coveredTopPx - covered.coveredBottomPx;
  const width = screen.width - FIT_PADDING * 2;
  const height = visibleHeight - FIT_PADDING * 2;
  const hasNoRoom = !bounds || width <= 0 || height <= 0;
  if (hasNoRoom) return null;

  const fitted = fitCamera(camera, bounds, { width, height });
  const visibleMiddle = { x: screen.width / 2, y: covered.coveredTopPx + visibleHeight / 2 };

  return moveFocusTo(fitted, screen, visibleMiddle);
};
