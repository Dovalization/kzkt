import { getNode } from "kzkt/design/lookup";

import { panCamera } from "@/board/camera";
import { isClearSpot } from "@/board/clearance";
import { toDetailTier } from "@/board/detail-tier";
import { buildEdgeAttachments } from "@/board/edge-attachments";
import { findCandidateNodeAt } from "@/board/edge-slots";
import { snapPoint } from "@/board/grid";
import { getHoveredNodeId, isSameHovered } from "@/board/hovered";
import { collectHighlightedNodeIds, resolvePositions } from "@/board/layout";
import { buildStatusBadgeGroups } from "@/board/node-badges";
import { findWaitsOnRowIndex } from "@/board/node-figures";
import {
  buildBoardShowing,
  findNodesInScreenRect,
  getHitNodeId,
  type Hit,
  pickAt,
  toScreenRect,
} from "@/board/picking";
import { buildProjector, type Point } from "@/board/projection";
import {
  buildEdgeSelection,
  EMPTY_SELECTION,
  getCandidateNode,
  type InteractionStore,
  type PlacementSource,
  withToggledEdge,
} from "@/board/store";
import { type DesignStore } from "@/design/store";

import { buildClickOutcome, MOVE_THRESHOLD_PX } from "./click-target";
import {
  findSelectionCentre,
  getRightClickSelection,
  isBoardMenuTarget,
  isContextMenuKey,
  isInsideSelectionBounds,
} from "./context-target";
import { createEdgeRelease } from "./edge-release";
import { buildHoverTarget, getBoardCursorName } from "./hover-target";
import { createMoveControls } from "./move-controls";
import { createSegmentDragging } from "./segment-drag";
import { buildCameraAfterWheel } from "./wheel-camera";

import type { ClickTarget } from "./click-target";
import type { EdgeBadgeKind } from "@/board/edge-badges";
import type { EdgeLabelIconSpot } from "@/board/edge-label-placement";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, SolveResult } from "kzkt/simulation/output";

/**
 * Pointer and wheel input, translated into camera moves, selection and
 * commands.
 */

export interface ViewportControlsOptions {
  host: HTMLElement;
  interaction: InteractionStore;
  design: DesignStore;
  components: ReadonlyMap<string, ComponentDefinition>;
  /**
   * The latest solve result, read lazily.
   *
   * A getter rather than a value, for the reason `isAnimating` is one: it changes on every
   * edit and every turn of the traffic slider, and the controls ask only when a pointer
   * event arrives — so a cached copy could be a frame behind exactly when it is consulted.
   *
   * Needed because two things on a card are drawn conditionally — the badges in the
   * status badge row, and the stepper plates — and the pointer has to agree with the eye
   * about what is there.
   */
  solution: () => SolveResult | undefined;
  /**
   * The marks each edge is drawing, read lazily for the same reason.
   *
   * Same job `solution` does for the badge row, and the same list the renderer
   * was handed: the row is packed, so the pointer needs the painter's ORDER, not
   * just its contents, or slot 2 means two different marks on the two sides.
   */
  edgeBadges: () => ReadonlyMap<string, readonly EdgeBadgeKind[]>;
  /**
   * The icons the renderer drew for labels that did not fit beside their edges, read lazily like
   * the marks: the pointer has to hit the disc the eye saw.
   */
  getEdgeAnnotationIcons?: () => ReadonlyMap<string, EdgeLabelIconSpot>;
  /**
   * The worst finding naming each node, read lazily for the same reason.
   *
   * The badge row is packed, and a finding leads it — so without this the
   * pointer counts one mark fewer than the eye sees and every badge on a flagged
   * node resolves to the one before it.
   */
  nodeFindings: () => ReadonlyMap<string, Finding>;
  /** The footers the board draws open, read lazily for the same reason — `createFooterHold`. */
  openFooterNodeIds: () => ReadonlySet<string>;
  /**
   * Called when an edge is let go over empty board, and wants a target. `at` is the snapped
   * point it was let go at, where the answer lands when there is room (ADR-044).
   */
  onEdgeReleased: (worldPoint: Point | undefined) => void;
  onBareBoardDoubleClicked: (worldPoint: Point) => void;
  /**
   * Called when a held component is put down, with the world point it landed
   * on. The document write is a `Command` and lives with the design store, so
   * the decision is handed up the way `onEdgeReleased` is.
   */
  /**
   * `onto` is the edge the click landed on, when it landed on one — which turns
   * a placement into a splice. Decided here rather than upstairs because this is
   * where the hit test is, and a second one in React could disagree about which
   * of two crossing lines was meant.
   */
  onPlaced: (
    componentId: string,
    worldPoint: Point,
    from: PlacementSource | undefined,
    onto: string | undefined,
  ) => void;
  /**
   * Why a landing was refused, said in one sentence.
   *
   * A callback rather than a toast raised here, for the reason `onPlaced` is
   * one: this module decides WHETHER a card may land, and how the board says so
   * belongs upstairs. It also keeps `board/` free of a React import.
   */
  onRefused: (reason: string) => void;
}

export function attachViewportControls({
  host,
  interaction,
  design,
  components,
  onRefused,
  solution,
  edgeBadges,
  getEdgeAnnotationIcons,
  nodeFindings,
  openFooterNodeIds,
  onEdgeReleased,
  onBareBoardDoubleClicked,
  onPlaced,
}: ViewportControlsOptions): () => void {
  const getScreenSize = () => ({ width: host.clientWidth, height: host.clientHeight });

  const buildCurrentProjector = () =>
    buildProjector(interaction.getState().camera, getScreenSize());

  /** What the board is drawing, which is what the pointer has to agree with. */
  const buildCurrentBoardShowing = () => {
    const { selection, hovered } = interaction.getState();
    // What `graph-layer` draws candidates on. A held END counts: the board paints
    // every card's four sides the moment a line is in the air, and a gesture
    // clears the hover, so this is the only thing left that can offer them.
    const { gesture } = interaction.getState();
    // All three hold something the document does not have — see `board.tsx`,
    // which computes the same thing for the renderer under the same name.
    const isHoldingSomething =
      gesture.kind === "newEdge" || gesture.kind === "edgeEnd" || gesture.kind === "placement";

    /*
     * The edge being HELD draws no handles, so it offers none either.
     *
     * `renderEdges` drops them because they would hang at a route that is no
     * longer on screen. Leaving them hittable is the same disagreement seen from
     * the other side, and it has a bite: a drop landing on the old handle
     * position takes the `edgeEnd` arm, which names no node, and the release
     * quietly does nothing.
     */
    const liftedEdgeId = gesture.kind === "edgeEnd" ? gesture.edgeId : undefined;
    const placing =
      liftedEdgeId === undefined
        ? selection.edges
        : new Set([...selection.edges].filter((edgeId) => edgeId !== liftedEdgeId));

    return buildBoardShowing(
      {
        ...selection,
        // A selected group's members are drawn selected, so they are addressed too.
        nodes: collectHighlightedNodeIds(
          design.getState().design,
          selection.nodes,
          selection.groups,
        ),
        edges: placing,
        isHoldingSomething,
        // The one node offering its ports, decided once rather than by each
        // node for itself — `findCandidateNodeAt`.
        ...(() => {
          const candidateNodeId = getCandidateNode(interaction.getState().gesture);
          return candidateNodeId === undefined ? {} : { candidateNodeId };
        })(),
        ...(liftedEdgeId === undefined ? {} : { heldEdgeId: liftedEdgeId }),
      },
      getHoveredNodeId(hovered),
      solution()?.nodes ?? {},
      nodeFindings(),
      openFooterNodeIds(),
      edgeBadges(),
      toDetailTier(interaction.getState().camera.zoom),
      buildWaitsOnRows(),
      getEdgeAnnotationIcons?.(),
    );
  };

  const buildWaitsOnRows = (): ReadonlyMap<string, number> => {
    const nodeStates = solution()?.nodes ?? {};
    const rows = design.getState().design.nodes.flatMap((node) => {
      const component = components.get(node.componentId);
      const index = findWaitsOnRowIndex(nodeStates[node.id], component?.archetype, {
        shedAbove: component?.baseline.shedAbove,
        hasFixedReplicas: component?.fixedReplicas,
      });
      return index === undefined ? [] : [[node.id, index] as const];
    });
    return new Map(rows);
  };

  const getLocalPoint = (event: MouseEvent): Point => {
    const bounds = host.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  /** The replica count, stepped by the plates an open card draws. */
  const dispatchReplicaStep = (nodeId: string, delta: -1 | 1) => {
    const node = getNode(design.getState().design, nodeId);
    if (!node) return;

    const replicas = Math.max(0, node.replicas + delta);
    if (replicas === node.replicas) return;

    design
      .getState()
      .dispatch({ op: "setReplicas", nodeId, replicas }, `scaled to ${String(replicas)}`);
  };

  /**
   * The board's own surface, as opposed to a DOM overlay sitting on it.
   *
   * An overlay is a child of the host so it can position against it, and
   * without this the board captured the pointer on `pointerdown` and the
   * overlay's own controls never received a `click` — they highlighted on hover
   * and did nothing.
   */
  const onBoardSurface = (event: Event) => event.target instanceof HTMLCanvasElement;

  /**
   * Where the pointer is on the board, on the grid.
   *
   * The one answer both halves of a placement take — the ghost follows it while
   * held, and the node lands on it when the click arrives — so a ghost that
   * looks right and a node that lands elsewhere is not expressible. Two
   * implementations of "unproject, then snap" is how they stop agreeing, the
   * same argument `planNodeMove` is shared for.
   */
  const getSnappedWorldPoint = (point: Point): Point | undefined => {
    const world = buildCurrentProjector().unproject(point);
    return world ? snapPoint(world, interaction.getState().snapStep) : undefined;
  };

  const getWorldPointUnder = (event: PointerEvent): Point | undefined =>
    getSnappedWorldPoint(getLocalPoint(event));

  const onPointerDown = (event: PointerEvent) => {
    if (!onBoardSurface(event)) return;

    /*
     * A held component lands here, and nothing else happens.
     *
     * Ahead of the blur and the hit test, because a click that places a node is
     * not also a click that selects whatever was under it. The node this creates
     * gets the selection instead, which `onPlaced` arranges.
     *
     * **It lands where the CLICK is, not where the ghost was.** Those are the
     * same point whenever a pointer has moved, and they are not when one has
     * not — arming puts the ghost at the camera focus deliberately, so somebody
     * who armed from the keyboard and then clicked once got a node at the
     * middle of the view rather than under their cursor. A click states a
     * position; the ghost is a preview of one.
     */
    const gesture = interaction.getState().gesture;

    /*
     * A click while a refused card is still in hand tries to land it again.
     *
     * Ahead of the hit test for the reason a held component is: this click is
     * about the cards already in hand, not about whatever they are hovering
     * over. A card in hand only reaches a pointer-down at all after a release refused
     * it, since the one that started it holds the button down.
     */
    // Only the primary button puts down what is in hand. The others still open the menu or pan
    // when nothing is held, and here they must not land the card on the way.
    const isCarrying = gesture.kind === "move" || gesture.kind === "placement";
    if (isCarrying && event.button !== 0) return;

    if (gesture.kind === "move") {
      event.preventDefault();
      releaseMove(gesture);
      return;
    }

    if (gesture.kind === "placement") {
      event.preventDefault();

      const worldPoint = getWorldPointUnder(event) ?? gesture.at;
      const landed = pickAt(
        design.getState().design,
        components,
        buildCurrentProjector(),
        getLocalPoint(event),
        buildCurrentBoardShowing(),
      );

      /*
       * Only a bare edge splices. A drop on an edge's MARK is a drop on the
       * disc, which is about the finding it carries — and one pulled from a
       * port already has an edge of its own to attach, so splicing would leave
       * it holding two.
       */
      const onto = landed?.kind === "edge" && !gesture.from ? landed.edgeId : undefined;

      /*
       * N4, on the gestures that already hold a card.
       *
       * A splice is exempt and is the only exception (N4d): fitting a third
       * drawn extent between two arranged cards needs one drawn extent and two
       * margins against one margin, so a splice can never obey the rule by
       * finding a gap — its two neighbours move apart instead, which is item 7.
       *
       * The card has no origin, so `isClearSpot` judges it absolutely. Refusing
       * does NOT end the gesture: the ghost stays under the cursor and the next
       * click can put it somewhere with room.
       */
      const isClear =
        onto !== undefined || isClearSpot(resolvePositions(design.getState().design), worldPoint);

      if (!isClear) {
        onRefused(
          "No room there — that node would sit on another. The node is still in your hand. Click a clear spot, or press Esc.",
        );
        return;
      }

      interaction.getState().setGesture({ kind: "idle" });
      onPlaced(gesture.component, worldPoint, gesture.from, onto);
      return;
    }

    /*
     * Touching the board takes focus off whatever field had it.
     *
     * The canvas cannot take focus itself — it has no `tabindex`, deliberately —
     * so this is a blur rather than a focus. Without it, editing a timeout and
     * then clicking a node leaves the number input focused, and `Delete` goes on
     * editing that field instead of removing the node you just selected.
     * `keyboard-controls` guards on the same condition from the other side.
     */
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused !== document.body) focused.blur();

    const point = getLocalPoint(event);

    /*
     * Captured only for the buttons that start something — which is why this
     * sits below the guard rather than above it, where it used to.
     *
     * A right-click captured too, and that broke the board's own context menu
     * outright. While a pointer is captured the compatibility mouse events
     * retarget to the capture element, so `contextmenu` arrived with the HOST
     * as its target instead of the canvas, and `onBoardSurface` turned the
     * board's own right-click away. The menu still opened — Base UI listens on
     * the same element — so it opened about whatever had been selected before,
     * which reads as the hit test picking the wrong thing rather than as
     * `onContextMenu` never running at all.
     */
    if (event.button !== 0 && event.button !== 1) return;
    host.setPointerCapture(event.pointerId);

    // Middle-drag pans. There is no middle button on a trackpad, which is why
    // two-finger scroll pans as well rather than instead.
    if (event.button === 1) {
      interaction.getState().setGesture({ kind: "pan", lastScreenPoint: point });
      return;
    }

    const hit = pickAt(
      design.getState().design,
      components,
      buildCurrentProjector(),
      point,
      buildCurrentBoardShowing(),
    );

    // A press on a mark keeps its panel open, and selects what the mark is on. It drags nothing.
    const isMark = (hit?.kind === "badgeGroup" || hit?.kind === "edgeBadge") && event.button === 0;
    if (isMark) keepPanel(hit, point, false);
    else interaction.getState().setKept(undefined);

    if (!hit) {
      interaction.getState().setGesture({
        kind: "marquee",
        startScreenPoint: point,
        currentScreenPoint: point,
        base: event.shiftKey ? interaction.getState().selection : EMPTY_SELECTION,
      });
      return;
    }

    // The disc belongs to its edge, so clicking it selects the edge — the same
    // reading a node's badge gets, where addressing a mark addresses the thing
    // the mark is about. It also puts the finding's own edge under the
    // inspector, which is where the numbers behind the claim are.
    /*
     * An end handle, picked up. Nothing is written until it lands somewhere —
     * the same rule a held component follows, and what lets a dismissal put
     * the edge back by doing nothing at all.
     */
    if (hit.kind === "edgeEnd") {
      const edge = design.getState().design.edges.find((each) => each.id === hit.edgeId);
      const pinnedEndNodeId = edge && (hit.end === "from" ? edge.to.nodeId : edge.from.nodeId);
      // The side the edge already leaves the OTHER end by, so the line being
      // dragged starts exactly where the drawn one did.
      const attachment = buildEdgeAttachments(design.getState().design, components).get(hit.edgeId);
      const pinnedEndSide = hit.end === "from" ? attachment?.toSide : attachment?.fromSide;
      if (!pinnedEndNodeId || !pinnedEndSide) return;

      interaction.getState().setGesture({
        kind: "edgeEnd",
        edgeId: hit.edgeId,
        end: hit.end,
        pinnedEndNodeId,
        pinnedEndSide,
        currentScreenPoint: point,
        candidateNodeId: undefined,
      });
      return;
    }

    /*
     * A bend, picked up. Unlike an end, this writes as it moves — see the
     * gesture's own note for why a route cannot be previewed any other way.
     */
    if (hit.kind === "edgeSegment") {
      interaction.getState().setGesture({
        kind: "edgeSegment",
        edgeId: hit.edgeId,
        segmentIndex: hit.segmentIndex,
        waypointIndices: undefined,
        isHorizontal: hit.isHorizontal,
        coalesceKey: crypto.randomUUID(),
      });
      return;
    }

    if (hit.kind === "edge" || hit.kind === "edgeBadge") {
      const { selection, setSelection } = interaction.getState();
      // Shift adds the edge or takes it out, as it does a node.
      setSelection(
        event.shiftKey ? withToggledEdge(selection, hit.edgeId) : buildEdgeSelection(hit.edgeId),
      );
      return;
    }

    if (hit.kind === "replicas") {
      dispatchReplicaStep(hit.nodeId, hit.delta);
      return;
    }

    // A dot starts a connection. Every dot a card draws at rest is a place an edge
    // can be pulled from; which port the edge records leaving by is the component's
    // own vocabulary, and a card that declares none still offers its dots.
    if (hit.kind === "port") {
      interaction.getState().setGesture({
        kind: "newEdge",
        fromNodeId: hit.nodeId,
        fromPortName: hit.portName,
        fromSide: hit.side,
        startScreenPoint: point,
        currentScreenPoint: point,
        candidateNodeId: undefined,
      });
      return;
    }

    // A node (or a badge/inward port, which address their node the same way
    // `getHitNodeId` already reads them) or a group: what either does to
    // selection and the drag that follows is worked out in `buildClickOutcome`,
    // since it is genuinely decision logic rather than a one-line dispatch
    // like every hit kind above it.
    const nodeId = getHitNodeId(hit);
    const target: ClickTarget | undefined =
      hit.kind === "group"
        ? { kind: "group", groupId: hit.groupId }
        : nodeId !== undefined
          ? { kind: "node", nodeId }
          : undefined;
    if (!target) return;

    const { selection, setSelection, setGesture } = interaction.getState();
    const outcome = buildClickOutcome(
      target,
      design.getState().design,
      selection,
      event.shiftKey,
      buildCurrentProjector().unproject(point),
    );
    setSelection(outcome.selection);
    if (outcome.gesture && !isMark) setGesture(outcome.gesture);
  };

  const keepPanel = (hit: Hit, point: Point, isFromKeyboard: boolean) => {
    const mark = buildHoverTarget(
      hit,
      design.getState().design,
      components,
      buildCurrentProjector(),
      point,
      buildCurrentBoardShowing(),
    );
    const isKeepable =
      mark?.kind === "badgeGroup" || mark?.kind === "edge" || mark?.kind === "edgeBadge";
    if (!isKeepable) return;

    const badge = mark.kind === "badgeGroup" ? findFirstBadge(mark.nodeId, mark.index) : undefined;
    interaction.getState().setHovered(undefined);
    interaction.getState().setKept({ mark, isFromKeyboard, ...(badge !== undefined && { badge }) });
  };

  const findFirstBadge = (nodeId: string, index: number): string | undefined => {
    const state = solution()?.nodes[nodeId];
    const groups = buildStatusBadgeGroups(state, nodeFindings().get(nodeId));
    return groups[index]?.badges[0]?.label;
  };

  /**
   * Enter on one selected node or edge keeps the panel of its worst mark open, with the focus in
   * it. A node with no mark keeps Enter for whatever else reads it.
   */
  const onPanelKey = (event: KeyboardEvent) => {
    const isPlainEnter = event.key === "Enter" && !event.metaKey && !event.ctrlKey;
    if (!isPlainEnter || event.target !== document.body) return;
    const { selection, gesture } = interaction.getState();
    const count = selection.nodes.size + selection.edges.size + selection.groups.size;
    if (gesture.kind !== "idle" || count !== 1) return;

    const [nodeId] = selection.nodes;
    const [edgeId] = selection.edges;
    const showing = buildCurrentBoardShowing();
    const hasNodeMark = nodeId !== undefined && showing.badgeGroupCounts?.has(nodeId) === true;
    // Enter on an edge with an issue opens the panel of its mark, which has the fix.
    const hasEdgeIssueMark =
      edgeId !== undefined && edgeBadges().get(edgeId)?.includes("finding") === true;
    const edgeHit: Hit | undefined =
      edgeId === undefined
        ? undefined
        : hasEdgeIssueMark
          ? { kind: "edgeBadge", edgeId, badge: "finding" }
          : { kind: "edge", edgeId };
    const hit: Hit | undefined = hasNodeMark ? { kind: "badgeGroup", nodeId, index: 0 } : edgeHit;
    if (!hit) return;

    event.preventDefault();
    const { width, height } = getScreenSize();
    keepPanel(hit, { x: width / 2, y: height / 2 }, true);
  };

  /** The events that `onMenuKey` sends, which address the selection and hit nothing. */
  const keyboardMenuEvents = new WeakSet<Event>();

  /** A right-click addresses what it lands on; `context-target` decides what that is. */
  const onContextMenu = (event: MouseEvent) => {
    // The keyboard asks about what is selected already, so there is nothing to hit: a card under
    // the menu changes nothing.
    if (keyboardMenuEvents.has(event)) {
      interaction.getState().setContextMenuAt(getSnappedWorldPoint(getLocalPoint(event)));
      return;
    }
    if (!onBoardSurface(event)) return;

    /*
     * While a card is in hand, a right-click abandons and the menu does not open.
     *
     * Clicking empty board MEANS something now, so the usual "click away to
     * cancel" is gone and Escape would be the only way out. This is the
     * convention every CAD tool has, and a context menu mid-gesture has nothing
     * to offer anyway.
     */
    const gestureKind = interaction.getState().gesture.kind;
    if (gestureKind === "placement" || gestureKind === "move") {
      event.preventDefault();
      interaction.getState().setGesture({ kind: "idle" });
      return;
    }

    const point = getLocalPoint(event);
    const currentDesign = design.getState().design;
    const hit = pickAt(
      currentDesign,
      components,
      buildCurrentProjector(),
      point,
      buildCurrentBoardShowing(),
    );
    const { selection, setSelection, setContextMenuAt } = interaction.getState();
    setContextMenuAt(getSnappedWorldPoint(point));

    // The bracket counts as a target, so a right-click in the GAP between two
    // selected nodes is still about the selection rather than about the board.
    const next = getRightClickSelection(
      hit,
      selection,
      isInsideSelectionBounds(
        currentDesign,
        selection.nodes,
        buildCurrentProjector().unproject(point),
      ),
    );
    if (next) setSelection(next);
  };

  /**
   * Shift+F10 and the menu key open the board's menu, by sending the board the event that a
   * right-click sends: at the middle of the selection, or of the board.
   */
  const onMenuKey = (event: KeyboardEvent) => {
    if (!isContextMenuKey(event) || !isBoardMenuTarget(event.target)) return;
    if (interaction.getState().gesture.kind !== "idle") return;

    event.preventDefault();
    const { width, height } = getScreenSize();
    const centre = findSelectionCentre(design.getState().design, interaction.getState().selection);
    const at = centre ? buildCurrentProjector().project(centre) : { x: width / 2, y: height / 2 };
    const bounds = host.getBoundingClientRect();
    const menuEvent = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      // Inside the board, or a selection out of sight would put the menu out of sight too.
      clientX: bounds.left + Math.min(Math.max(at.x, 0), width),
      clientY: bounds.top + Math.min(Math.max(at.y, 0), height),
    });
    keyboardMenuEvents.add(menuEvent);
    host.dispatchEvent(menuEvent);
  };

  /** Which node offers its ports with the pointer here, given the one that held them. */
  const holdCandidateNode = (
    point: Point,
    held: string | undefined,
    /** The card at the gesture's OTHER end, which the release cannot land on. */
    unreachable: string,
  ): string | undefined => {
    const world = buildCurrentProjector().unproject(point);
    return world
      ? findCandidateNodeAt(
          resolvePositions(design.getState().design),
          world,
          buildCurrentProjector(),
          held,
          unreachable,
        )
      : undefined;
  };

  const onPointerMove = (event: PointerEvent) => {
    const { gesture, setGesture, setCamera, camera, hovered, setHovered, linked, clearLinked } =
      interaction.getState();

    /*
     * The pointer takes the ghost, in WORLD coordinates and on the grid.
     *
     * Snapped to the same ladder a dragged node snaps to, so a node you place
     * and a node you move land on coordinates that can agree.
     */
    if (gesture.kind === "placement") {
      if (!onBoardSurface(event)) return;

      const worldPoint = getWorldPointUnder(event);
      if (!worldPoint) return;
      if (worldPoint.x !== gesture.at.x || worldPoint.y !== gesture.at.y)
        setGesture({ ...gesture, at: worldPoint });
      return;
    }

    if (gesture.kind === "idle") {
      // Hover only means anything at rest. Mid-gesture the pointer is already
      // committed to something, and a face swapping its controls in under a drag
      // would move the target out from under the hand holding it.
      const point = onBoardSurface(event) ? getLocalPoint(event) : undefined;
      /*
       * One pick, two readings. The panel and the cursor are the same question
       * asked twice — what is under the pointer — and picking again to ask the
       * second half would double the walk at pointer rate.
       */
      const hit = point
        ? pickAt(
            design.getState().design,
            components,
            buildCurrentProjector(),
            point,
            buildCurrentBoardShowing(),
          )
        : undefined;

      // Straight onto the element rather than through the store: it is not board
      // state, nothing else reads it, and routing it through React would put a
      // re-render on every pointer move to set a style the DOM can set itself.
      host.style.cursor = getBoardCursorName(hit);

      const next =
        point && hit
          ? buildHoverTarget(
              hit,
              design.getState().design,
              components,
              buildCurrentProjector(),
              point,
              buildCurrentBoardShowing(),
            )
          : undefined;
      // Compared rather than written every move: this fires at pointer rate, and
      // an unconditional `set` would re-render the React tree a hundred times a
      // second to store the value it already held.
      if (!isSameHovered(hovered, next)) setHovered(next);
      return;
    }

    // Mid-gesture, so nothing is hovered any more. Cleared rather than merely left
    // unread, because the mark tooltip is anchored to a SCREEN point captured when the
    // pointer entered — a pan would carry the board out from under a panel still naming
    // the mark that used to be there.
    if (hovered) setHovered(undefined);
    if (linked) clearLinked(linked);

    const point = getLocalPoint(event);

    if (gesture.kind === "pan") {
      setCamera(panCamera(camera, buildCurrentProjector(), gesture.lastScreenPoint, point));
      setGesture({ kind: "pan", lastScreenPoint: point });
      return;
    }

    if (gesture.kind === "move") {
      moveNodes(gesture, point);
      return;
    }

    // The gestures that track a screen point. `placing` tracks a WORLD one and
    // is written where the projector is, and `idle` has nothing to update.
    if (gesture.kind === "marquee") {
      setGesture({ ...gesture, currentScreenPoint: point });
      return;
    }

    if (gesture.kind === "newEdge") {
      const candidateNodeId = holdCandidateNode(point, gesture.candidateNodeId, gesture.fromNodeId);
      setGesture({ ...gesture, currentScreenPoint: point, candidateNodeId });
      return;
    }

    if (gesture.kind === "edgeEnd") {
      const candidateNodeId = holdCandidateNode(
        point,
        gesture.candidateNodeId,
        gesture.pinnedEndNodeId,
      );
      setGesture({ ...gesture, currentScreenPoint: point, candidateNodeId });
      return;
    }

    if (gesture.kind === "edgeSegment") dragSegment(gesture, point);
  };

  const onPointerUp = (event: PointerEvent) => {
    const { gesture, setGesture, setSelection } = interaction.getState();
    if (gesture.kind === "idle") return;

    if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);

    // `connect` decides for itself whether the gesture is over: released on a
    // node it is, and released on empty board it lives on while the palette
    // answers what the edge should reach.
    if (gesture.kind === "newEdge") {
      releaseNewEdge(gesture, getLocalPoint(event));
      return;
    }

    if (gesture.kind === "edgeEnd") {
      releaseEdgeEnd(gesture, getLocalPoint(event));
      return;
    }

    /*
     * A card being placed OUTLIVES the pointer, so a pointer-up is not its end.
     *
     * It is the one gesture with no button held: armed from the palette, held
     * across pans, committed by a click and abandoned by Escape. This branch was
     * unreachable while a click always committed — the commit set `idle` itself
     * on pointer-DOWN, so clearing it again here changed nothing. N4's refusal
     * made it reachable, and reachable meant a refused card was silently taken
     * out of the user's hand by the release of the very click that refused it.
     */
    if (gesture.kind === "placement") return;

    /*
     * A moved selection lands here, and a refused one stays in hand.
     */
    if (gesture.kind === "move") {
      releaseMove(gesture);
      return;
    }

    if (gesture.kind === "edgeSegment") releaseSegment(gesture);

    setGesture({ kind: "idle" });

    if (gesture.kind !== "marquee") return;

    const travelled = Math.hypot(
      gesture.currentScreenPoint.x - gesture.startScreenPoint.x,
      gesture.currentScreenPoint.y - gesture.startScreenPoint.y,
    );

    // A marquee that never moved is a click on empty canvas — which clears the
    // selection, or preserves it under shift, both of which fall out of `base`.
    const inside =
      travelled > MOVE_THRESHOLD_PX
        ? findNodesInScreenRect(
            design.getState().design,
            buildCurrentProjector(),
            toScreenRect(gesture.startScreenPoint, gesture.currentScreenPoint),
          )
        : [];

    setSelection({
      nodes: new Set([...gesture.base.nodes, ...inside]),
      edges: gesture.base.edges,
      groups: gesture.base.groups,
    });
  };

  const { moveNodes, releaseMove } = createMoveControls({
    design,
    interaction,
    buildCurrentProjector,
    onRefused,
    components,
  });

  const { dragSegment, releaseSegment } = createSegmentDragging({
    design,
    interaction,
    components,
    buildCurrentProjector,
    getSnappedWorldPoint,
  });

  const { releaseNewEdge, releaseEdgeEnd } = createEdgeRelease({
    design,
    interaction,
    components,
    buildCurrentProjector,
    buildCurrentBoardShowing,
    getSnappedWorldPoint,
    onEdgeReleased,
  });

  const onWheel = (event: WheelEvent) => {
    // Scrolling a long insertion menu should scroll the menu, not fly the board
    // out from under it.
    if (!onBoardSurface(event)) return;

    event.preventDefault();

    const { camera, setCamera } = interaction.getState();
    const wheelKind = event.ctrlKey || event.metaKey ? "zoom" : "pan";
    setCamera(
      buildCameraAfterWheel(camera, buildCurrentProjector(), getScreenSize(), {
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        kind: wheelKind,
        at: getLocalPoint(event),
      }),
    );
  };

  const onDoubleClick = (event: MouseEvent) => {
    const point = getLocalPoint(event);
    if (
      pickAt(
        design.getState().design,
        components,
        buildCurrentProjector(),
        point,
        buildCurrentBoardShowing(),
      )
    )
      return;

    const worldPoint = getSnappedWorldPoint(point);
    if (worldPoint) onBareBoardDoubleClicked(worldPoint);
  };

  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("contextmenu", onContextMenu);
  // The window, because nothing on the board can hold the focus.
  window.addEventListener("keydown", onMenuKey);
  window.addEventListener("keydown", onPanelKey);
  host.addEventListener("dblclick", onDoubleClick);
  const onPointerLeave = () => {
    const { hovered, setHovered } = interaction.getState();
    if (hovered) setHovered(undefined);
  };

  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerleave", onPointerLeave);
  host.addEventListener("pointerup", onPointerUp);
  host.addEventListener("pointercancel", onPointerUp);
  // Not passive: the whole point is to stop the page scrolling under the board.
  host.addEventListener("wheel", onWheel, { passive: false });

  return () => {
    host.removeEventListener("pointerdown", onPointerDown);
    host.removeEventListener("contextmenu", onContextMenu);
    window.removeEventListener("keydown", onMenuKey);
    window.removeEventListener("keydown", onPanelKey);
    host.removeEventListener("dblclick", onDoubleClick);
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerleave", onPointerLeave);
    host.removeEventListener("pointerup", onPointerUp);
    host.removeEventListener("pointercancel", onPointerUp);
    host.removeEventListener("wheel", onWheel);
  };
}
