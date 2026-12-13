import { GRID_STEP } from "./grid";
import { getExtentBounds } from "./node-frame";
import { getCardBounds } from "./node-geometry";

import type { Point, WorldRect } from "./projection";
import type { Design, Group, NodeInstance } from "kzkt/design/design";

/**
 * A position for every node, because `design.layout` is sparse and drawing is
 * not.
 *
 * Sparseness is right for storage — a design with no layout at all is still a
 * valid, simulable design, which is the property that lets a second renderer
 * keep its own hints. It is wrong for a renderer, which needs a total function
 * or it silently drops nodes. Both the renderer and hit-testing go through
 * here, so they cannot disagree about where something is; a picker and a
 * painter with different fallbacks is a bug you chase with a mouse.
 */

const FALLBACK_PITCH = 240;

/**
 * Where an unpositioned node goes. A safety net rather than a layout engine:
 * commands that add nodes carry a position, and the one that does not — the
 * seed design — sets its own. Index-based, so adding a node ahead of another
 * unpositioned one shifts it; acceptable for a case that should stay rare, and
 * visible enough to notice if it stops being rare.
 */
const getFallbackPosition = (index: number): Point => ({ x: index * FALLBACK_PITCH, y: 0 });

/** A node paired with where it sits. Every node has one; that is the point. */
export interface PlacedNode {
  node: NodeInstance;
  position: Point;
}

/**
 * Every node, placed — the form to reach for when walking the design.
 *
 * `resolvePositions` below answers the other question, "where is THIS id", and
 * its `Map.get` returns `Point | undefined` because that is what maps do. Three
 * callers were iterating `design.nodes` and then looking each one up, so each
 * carried a guard against an absence this function's own construction rules
 * out. Pairing them up front deletes the lookup and the guard together.
 */
export function buildPlacedNodes(design: Pick<Design, "nodes" | "layout">): PlacedNode[] {
  const getLayer = (nodeId: string): number => design.layout?.[nodeId]?.layer ?? 0;

  return (
    design.nodes
      .map((node, index) => ({
        node,
        position: design.layout?.[node.id] ?? getFallbackPosition(index),
      }))
      /*
       * Back to front, and the ONE place that order is decided.
       *
       * Both the painter and the picker walk this list — `buildRenderableNodes` maps it
       * straight through, and `pickAt` reduces over it taking the last on a tie — so
       * "which of these two stacked nodes is in front" has a single answer rather
       * than two implementations that have to be kept in step by comment.
       *
       * Stable, which is load-bearing: nodes sharing a layer keep document order,
       * so `layer: 0` everywhere means exactly what the board did before layers
       * existed.
       */
      .sort((left, right) => getLayer(left.node.id) - getLayer(right.node.id))
  );
}

/**
 * Positions by node id, for looking up something that may not be there — an
 * edge endpoint, a node named by a gesture that has since been deleted.
 */
export function resolvePositions(design: Design): Map<string, Point> {
  return new Map(buildPlacedNodes(design).map(({ node, position }) => [node.id, position]));
}

/**
 * Everything the design occupies, name and marks included.
 *
 * For framing a design that arrives already built — a scenario's starter, a
 * share link, a design opened from an account — where the default camera is a
 * guess about content nobody has seen yet. A board authored in the app never
 * needs this: it grows a node at a time under a camera the user put where they
 * wanted it, and refitting on every insertion would take that away.
 *
 * **`getExtentBounds`, because what gets clipped is what is drawn.** A private
 * `labelledBounds` stood here and had the label on the wrong side: world y grows
 * upward and the name sits at `maxY`, so subtracting from `minY` reserved room
 * under the card, where the badges are, and none above, where the label it was
 * named for actually is. It also used `LABEL_HEIGHT` where the label STACK is
 * that plus its gap. Nothing tested it and it fed the one camera the user
 * never chose.
 */
export function getDesignExtentBounds(design: Pick<Design, "nodes" | "layout">): WorldRect | null {
  const [first, ...rest] = buildPlacedNodes(design);
  if (!first) return null;

  return rest.reduce<WorldRect>((bounds, { position }) => {
    const node = getExtentBounds(position);

    return {
      minX: Math.min(bounds.minX, node.minX),
      maxX: Math.max(bounds.maxX, node.maxX),
      minY: Math.min(bounds.minY, node.minY),
      maxY: Math.max(bounds.maxY, node.maxY),
    };
  }, getExtentBounds(first.position));
}

export const getBoundsUnion = (bounds: readonly WorldRect[]): WorldRect | null => {
  const [first, ...rest] = bounds;
  if (!first) return null;

  return rest.reduce<WorldRect>(
    (accumulated, each) => ({
      minX: Math.min(accumulated.minX, each.minX),
      maxX: Math.max(accumulated.maxX, each.maxX),
      minY: Math.min(accumulated.minY, each.minY),
      maxY: Math.max(accumulated.maxY, each.maxY),
    }),
    first,
  );
};

/**
 * Two grid cells of breathing room around a group's contents.
 *
 * It used to be the literal `48`, "kept in step by eye rather than a shared
 * import" because `board/` cannot import from `render/`, where the grid lived.
 * The grid lives in `board/grid.ts` now and `render/` reads it from there —
 * that was always the allowed direction.
 *
 * **A multiple of the step rather than the step itself**, which the first pass
 * got wrong by making it exactly `GRID_STEP`. That held only while the grid was
 * 48 and this was 48: two values that happened to agree. Halving the grid to 24
 * would have halved a group's padding as a side effect of a snapping decision,
 * and collapsed the deliberate gap between this and `SELECTION_BOUNDS_PADDING` below.
 */
const GROUP_PADDING = GRID_STEP * 2;

/**
 * A group has no `x`/`y`/`width`/`height` of its own — its region is always
 * derived from where its members currently sit, recursing into any child that
 * is itself a group (`setGroup` permits a group id in `childIds`, not only
 * node ids).
 *
 * `visited` guards a cycle nothing at the command layer rejects: `setGroup`
 * checks that a named `parentId` exists, never that `childIds` is acyclic, so a
 * hand-crafted or corrupted design can have A contain B contain A. Every
 * design must stay renderable regardless (invariant 6), so this returns
 * `null` for the group that would re-enter itself rather than recursing
 * forever.
 */
export function getGroupBounds(
  design: Pick<Design, "nodes" | "layout" | "groups">,
  group: Group,
  visited: ReadonlySet<string> = new Set(),
): WorldRect | null {
  if (visited.has(group.id)) return null;
  const seen = new Set(visited).add(group.id);

  const positions = new Map(
    buildPlacedNodes(design).map(({ node, position }) => [node.id, position]),
  );
  const groupsById = new Map((design.groups ?? []).map((each) => [each.id, each]));

  const childBounds = group.childIds.flatMap((childId) => {
    const position = positions.get(childId);
    if (position) return [getCardBounds(position)];

    const childGroup = groupsById.get(childId);
    const nested = childGroup ? getGroupBounds(design, childGroup, seen) : null;
    return nested ? [nested] : [];
  });

  const bounds = getBoundsUnion(childBounds);
  if (!bounds) return null;

  return {
    minX: bounds.minX - GROUP_PADDING,
    maxX: bounds.maxX + GROUP_PADDING,
    minY: bounds.minY - GROUP_PADDING,
    maxY: bounds.maxY + GROUP_PADDING,
  };
}

/**
 * One grid cell around a multi-selection. Half of `GROUP_PADDING` on purpose: a
 * group is a thing in the document with room of its own, and a selection is a
 * bracket drawn round what you happen to be holding.
 *
 * The literal `24` it used to be described itself as "half a grid cell" and was
 * only that by coincidence. Both paddings are stated in cells now, so the
 * relationship survives a change to the grid instead of being re-derived by
 * whoever notices.
 */
const SELECTION_BOUNDS_PADDING = GRID_STEP;

/**
 * The region a multi-node selection occupies, or nothing when it names fewer
 * than two nodes that exist.
 *
 * **Two or more**, because a box around one node is a second outline on a card
 * that already has one. That threshold is the whole reason this is not just
 * `getBoundsUnion` at the call site.
 *
 * Labels are excluded, unlike `getDesignExtentBounds` — that one frames a design nobody
 * has seen and clipping a name reads as a bug, where this is drawn live around
 * cards whose names are already on screen above it.
 *
 * Also what the pointer tests against, so a right-click in the GAP between two
 * selected nodes is still about the selection rather than about the board
 * behind it. Painter and pointer read the one function, the same way they read
 * one `buildPlacedNodes`.
 */
export function getSelectionBounds(
  design: Pick<Design, "nodes" | "layout">,
  nodeIds: ReadonlySet<string>,
): WorldRect | null {
  const selected = buildPlacedNodes(design).filter(({ node }) => nodeIds.has(node.id));
  if (selected.length < 2) return null;

  const bounds = getBoundsUnion(selected.map(({ position }) => getCardBounds(position)));
  if (!bounds) return null;

  return {
    minX: bounds.minX - SELECTION_BOUNDS_PADDING,
    maxX: bounds.maxX + SELECTION_BOUNDS_PADDING,
    minY: bounds.minY - SELECTION_BOUNDS_PADDING,
    maxY: bounds.maxY + SELECTION_BOUNDS_PADDING,
  };
}

/**
 * Every node id under a group, recursing into any child that is itself a
 * group — the same reasoning `getGroupBounds` recurses for, and the same cycle
 * guard for the same reason: `setGroup` validates a named `parentId` exists,
 * never that `childIds` is acyclic.
 *
 * What dragging a group's own region moves: `viewport-controls` resolves this
 * once at the start of the gesture and feeds it straight into the same
 * multi-node `move` gesture a marquee selection already drives, so a group
 * needs no dragging logic of its own.
 */
export function collectGroupMemberNodeIds(
  design: Pick<Design, "nodes" | "groups">,
  group: Group,
  visited: ReadonlySet<string> = new Set(),
): string[] {
  if (visited.has(group.id)) return [];
  const seen = new Set(visited).add(group.id);

  const nodeIds = new Set(design.nodes.map((node) => node.id));
  const groupsById = new Map((design.groups ?? []).map((each) => [each.id, each]));

  return group.childIds.flatMap((childId) => {
    if (nodeIds.has(childId)) return [childId];
    const childGroup = groupsById.get(childId);
    return childGroup ? collectGroupMemberNodeIds(design, childGroup, seen) : [];
  });
}

/**
 * Node ids the board paints as selected, and the pointer addresses: the node selection
 * itself, plus every member of a selected group. A group's panel alone says which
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
