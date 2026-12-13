import { panCamera } from "./camera";
import { buildEdgeAttachments } from "./edge-attachments";
import { buildEdgePath } from "./edge-geometry";
import { buildPlacedNodes, getBoundsUnion, getGroupBounds } from "./layout";
import { getCardBounds } from "./node-geometry";
import { buildProjector } from "./projection";

import type { Camera, ScreenSize, WorldRect } from "./projection";
import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

/** The gap kept between a subject and the inspector, and between a subject and the left edge. */
const CLEARANCE_PX = 24;

interface Subject {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
  groups: ReadonlySet<string>;
}

/** The world rectangle the selected cards, edges and groups cover, or nothing when they cover none. */
export const getSubjectBounds = (
  design: Design,
  components: ReadonlyMap<string, ComponentDefinition>,
  subject: Subject,
): WorldRect | null => {
  const cards = buildPlacedNodes(design)
    .filter(({ node }) => subject.nodes.has(node.id))
    .map(({ position }) => getCardBounds(position));
  const attachments = subject.edges.size > 0 ? buildEdgeAttachments(design, components) : undefined;
  const edges = [...subject.edges].flatMap((edgeId) => {
    const attachment = attachments?.get(edgeId);
    if (!attachment) return [];
    const path = buildEdgePath(attachment.from, attachment.to, attachment);
    return [
      {
        minX: Math.min(...path.map((point) => point.x)),
        maxX: Math.max(...path.map((point) => point.x)),
        minY: Math.min(...path.map((point) => point.y)),
        maxY: Math.max(...path.map((point) => point.y)),
      },
    ];
  });
  const groups = (design.groups ?? [])
    .filter((group) => subject.groups.has(group.id))
    .flatMap((group) => getGroupBounds(design, group) ?? []);

  return getBoundsUnion([...cards, ...edges, ...groups]);
};

/**
 * The camera moved left just enough that the subject clears an inspector of this width over the
 * right of the board, or the same camera where the subject already clears it. It moves no further
 * than keeps the subject's left side on the board, so a subject wider than the room left beside
 * the inspector keeps its left end in view.
 */
export const panClearOfInspector = (
  camera: Camera,
  screen: ScreenSize,
  subject: WorldRect,
  inspectorWidthPx: number,
): Camera => {
  const projector = buildProjector(camera, screen);
  const left = projector.project({ x: subject.minX, y: subject.minY }).x;
  const right = projector.project({ x: subject.maxX, y: subject.minY }).x;
  const coveredPx = right - (screen.width - inspectorWidthPx - CLEARANCE_PX);
  const shiftPx = Math.min(coveredPx, left - CLEARANCE_PX);
  if (coveredPx <= 0 || shiftPx <= 0) return camera;

  return panCamera(camera, projector, { x: shiftPx, y: 0 }, { x: 0, y: 0 });
};
