import { getNode } from "kzkt/design/lookup";

import { panCamera } from "@/board/camera";
import { isClearSpot } from "@/board/clearance";
import { toDetailTier } from "@/board/detail-tier";
import { buildEdgeAttachments } from "@/board/edge-anchors";
import { findCandidateNodeAt } from "@/board/edge-slots";
import { snapPoint } from "@/board/grid";
import { getLandingSpot } from "@/board/grow-node";
import { getHoveredNodeId, isSameHovered } from "@/board/hovered";
import { planConnect } from "@/board/interaction/connect-edge";
import { resolvePositions } from "@/board/layout";
import {
  buildBoardShowing,
  findNodesInScreenRect,
  getHitNodeId,
  pickAt,
  toScreenRect,
} from "@/board/picking";
import { createProjector, type Point } from "@/board/projection";
import { getRouteAfterRelease } from "@/board/release-route";
import {
  buildEdgeSelection,
  EMPTY_SELECTION,
  getCandidateNode,
  type InteractionStore,
  type PlacementSource,
} from "@/board/store";
import { type DesignStore } from "@/design/store";

import { buildClickOutcome } from "./click-target";
import { getRightClickSelection, isInsideSelectionBounds } from "./context-target";
import { boardCursor, hoveredAt } from "./hover-target";
import { nodeCarrying } from "./node-carrying";
import { createSegmentDragging } from "./segment-drag";
import { buildCameraAfterWheel } from "./wheel-camera";

import type { ClickTarget } from "./click-target";
import type { EdgeBadgeKind } from "@/board/edge-badges";
import type { EdgeSide } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, SolveResult } from "kzkt/simulation/output";

/**
 * Pointer and wheel input, translated into camera moves, selection and
 * commands.
 *
 * Deliberately the only module that knows about DOM events. Everything it
 * calls — the camera moves, the hit tests, the reducer — is a pure function of
 * its arguments, so the hard parts are testable without a pointer and this file
 * stays a translation layer rather than a place logic accumulates. The shape
 * being avoided is one controller that holds all of it and also mutates the
 * document and calls the renderer.
 */

/** Below this a drag is a click. Without it every click runs a zero-area marquee. */
const MOVE_THRESHOLD = 4;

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
  edgeMarks: () => ReadonlyMap<string, readonly EdgeBadgeKind[]>;
  /**
   * The worst finding naming each node, read lazily for the same reason.
   *
   * The badge row is packed, and a finding leads it — so without this the
   * pointer counts one mark fewer than the eye sees and every badge on a flagged
   * node resolves to the one before it.
   */
  nodeFindings: () => ReadonlyMap<string, Finding>;
  /**
   * Called when an edge is let go over empty board, and wants a target. `at` is the snapped
   * point it was let go at, where the answer lands when there is room (ADR-044).
   */
  onEdgeReleased: (at: Point | undefined) => void;
  /** Called on a double-click on bare board, with the snapped point under it (A44). */
  onBareBoardDoubleClicked: (at: Point) => void;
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
    at: Point,
    from: PlacementSource | undefined,
    onto: string | undefined,
  ) => void;
  /**
   * Why a landing was refused, said in one sentence.
   *
   * A callback rather than a toast raised here, for the reason `onPlaced` is
   * one: this module decides WHETHER a card may land, and how the board says so
   * belongs upstairs. It also keeps `board/` free of a React import.
   *
   * N4 is explicit that a refusal is not silence — "the board says, in a
   * sentence, why it refused, and I carry on and put the card down where there
   * is room" — and the grow gesture already argues the same thing from the other
   * side: a control that sometimes does nothing is worse than one that sometimes
   * asks where.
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
  edgeMarks,
  nodeFindings,
  onEdgeReleased,
  onBareBoardDoubleClicked,
  onPlaced,
}: ViewportControlsOptions): () => void {
  const screenSize = () => ({ width: host.clientWidth, height: host.clientHeight });

  const projector = () => createProjector(interaction.getState().camera, screenSize());

  /** What the board is drawing, which is what the pointer has to agree with. */
  const showing = () => {
    const { selection, hovered } = interaction.getState();
    // What `graph-layer` draws candidates on. A held END counts: the board paints
    // every card's four sides the moment a line is in the air, and a gesture
    // clears the hover, so this is the only thing left that can offer them.
    const { gesture } = interaction.getState();
    // All three hold something the document does not have — see `board.tsx`,
    // which computes the same thing for the renderer under the same name.
    const isHolding =
      gesture.kind === "newEdge" || gesture.kind === "edgeEnd" || gesture.kind === "node";

    /*
     * The edge being HELD draws no handles, so it offers none either.
     *
     * `renderEdges` drops them because they would hang at a route that is no
     * longer on screen. Leaving them hittable is the same disagreement seen from
     * the other side, and it has a bite: a drop landing on the old handle
     * position takes the `edgeEnd` arm, which names no node, and the release
     * quietly does nothing.
     */
    const held = gesture.kind === "edgeEnd" ? gesture.edgeId : undefined;
    const placing =
      held === undefined
        ? selection.edges
        : new Set([...selection.edges].filter((edgeId) => edgeId !== held));

    // No handle is offered where none is drawn — `renderEdges` gates on the
    // same thing, and a control the eye cannot see must never be a target.
    const controls = arrangesGeometry();

    return buildBoardShowing(
      {
        ...selection,
        edges: controls ? placing : new Set<string>(),
        isHolding,
        // The one node offering its ports, decided once rather than by each
        // node for itself — `findCandidateNodeAt`.
        ...(() => {
          const candidateNode = getCandidateNode(interaction.getState().gesture);
          return candidateNode === undefined ? {} : { candidateNode };
        })(),
        // `board-view` draws them on this exact reading — a dot the eye cannot
        // see must never be a target, and in Edit there is nothing to see.
        offersPorts: controls,
        ...(held === undefined ? {} : { heldEdge: held }),
      },
      getHoveredNodeId(hovered),
      solution()?.nodes ?? {},
      nodeFindings(),
      edgeMarks(),
      toDetailTier(interaction.getState().camera.zoom),
    );
  };

  const localPoint = (event: MouseEvent): Point => {
    const bounds = host.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  /**
   * The replica count, stepped by the plates an open card draws.
   *
   * Back here after a detour through an HTML popover. The plates are Pixi again,
   * so the command belongs with the other gestures rather than in a component.
   */
  const stepReplicas = (nodeId: string, delta: -1 | 1) => {
    const node = getNode(design.getState().design, nodeId);
    if (!node) return;

    const replicas = Math.max(0, node.replicas + delta);
    if (replicas === node.replicas) return;

    design
      .getState()
      .dispatch({ op: "setReplicas", nodeId, replicas }, `scaled to ${String(replicas)}`);
  };

  /*
   * The edge and whatever the release fixed land as ONE batch, so connecting is
   * one undo rather than two — and so an undo can never leave a route pointing
   * at an edge that no longer exists.
   *
   * `planConnect` holds the rule about which end a release fixes. Two ends
   * rather than four strings: `connect(fromPort, fromNode, …)` compiles and
   * draws an edge between the wrong things (CS015).
   */
  const connect = (
    from: { fromNode: string; fromPortName: string | undefined },
    to: {
      node: string;
      port: string | undefined;
      side: EdgeSide | undefined;
      slot: number | undefined;
    },
  ) => {
    const document = design.getState().design;
    const source = getNode(document, from.fromNode);
    const target = getNode(document, to.node);
    const connection = {
      edgeId: crypto.randomUUID(),
      from: { node: from.fromNode, port: from.fromPortName },
      to,
      source: source ? components.get(source.component) : undefined,
      target: target ? components.get(target.component) : undefined,
    };

    design.getState().dispatch(
      {
        op: "batch",
        label: "connected",
        commands: planConnect(connection, document, components),
      },
      "connected",
    );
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
   * Whether this mode moves things, which is the whole of what Edit takes away.
   *
   * Selection, panning, zooming and the replica stepper are untouched: looking
   * is not arranging, and a replica count is a value rather than a position.
   * The visual language, UI §6.
   */
  const arrangesGeometry = () => interaction.getState().mode === "layout";

  /**
   * Where the pointer is on the board, on the grid.
   *
   * The one answer both halves of a placement take — the ghost follows it while
   * carrying, and the node lands on it when the click arrives — so a ghost that
   * looks right and a node that lands elsewhere is not expressible. Two
   * implementations of "unproject, then snap" is how they stop agreeing, the
   * same argument `planNodeDrag` is shared for.
   */
  const snappedGround = (point: Point): Point | undefined => {
    const world = projector().unproject(point);
    return world ? snapPoint(world, interaction.getState().snapStep) : undefined;
  };

  const groundUnderPointer = (event: PointerEvent): Point | undefined =>
    snappedGround(localPoint(event));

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
    const held = interaction.getState().gesture;

    /*
     * A click while a REFUSED carry is still in hand tries to land it again.
     *
     * Ahead of the hit test for the reason a held component is: this click is
     * about the cards already in hand, not about whatever they are hovering
     * over. A carry only reaches a pointer-down at all after a release refused
     * it, since the one that started it holds the button down.
     */
    if (held.kind === "move") {
      event.preventDefault();
      settleCarry(held);
      return;
    }

    if (held.kind === "node") {
      event.preventDefault();

      const at = groundUnderPointer(event) ?? held.at;
      const landed = pickAt(
        design.getState().design,
        components,
        projector(),
        localPoint(event),
        showing(),
      );

      /*
       * Only a bare edge splices. A drop on an edge's MARK is a drop on the
       * disc, which is about the finding it carries — and one pulled from a
       * port already has an edge of its own to attach, so splicing would leave
       * it holding two.
       */
      const onto = landed?.kind === "edge" && !held.from ? landed.edgeId : undefined;

      /*
       * N4, on the gesture that already carries.
       *
       * A splice is exempt and is the only exception (N4d): fitting a third
       * drawn extent between two arranged cards needs 223 units against 24, so a
       * splice can never obey the rule by finding a gap — its two neighbours
       * move apart instead, which is item 7.
       *
       * The card has no origin, so `isClearSpot` judges it absolutely. Refusing
       * does NOT end the gesture: the ghost stays under the cursor and the next
       * click can put it somewhere with room.
       */
      const isClear =
        onto !== undefined || isClearSpot(resolvePositions(design.getState().design), at);

      if (!isClear) {
        onRefused(
          "No room there — that card would sit on another. The card is still in your hand. Click a clear spot, or press Esc.",
        );
        return;
      }

      interaction.getState().setGesture({ kind: "idle" });
      onPlaced(held.component, at, held.from, onto);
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

    const point = localPoint(event);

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
      interaction.getState().setGesture({ kind: "pan", lastScreen: point });
      return;
    }

    const hit = pickAt(design.getState().design, components, projector(), point, showing());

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
    if (hit.kind === "edgeEnd" && arrangesGeometry()) {
      const edge = design.getState().design.edges.find((each) => each.id === hit.edgeId);
      const anchorNode = edge && (hit.end === "from" ? edge.to.node : edge.from.node);
      // The side the edge already leaves the OTHER end by, so the line being
      // dragged starts exactly where the drawn one did.
      const attachment = buildEdgeAttachments(design.getState().design, components).get(hit.edgeId);
      const anchorSide = hit.end === "from" ? attachment?.toSide : attachment?.fromSide;
      if (!anchorNode || !anchorSide) return;

      interaction.getState().setGesture({
        kind: "edgeEnd",
        edgeId: hit.edgeId,
        end: hit.end,
        fixedEndNodeId: anchorNode,
        fixedEndSide: anchorSide,
        currentScreenPoint: point,
        candidateNode: undefined,
      });
      return;
    }

    /*
     * A bend, picked up. Unlike an end, this writes as it moves — see the
     * gesture's own note for why a route cannot be previewed any other way.
     */
    if (hit.kind === "edgeSegment" && arrangesGeometry()) {
      interaction.getState().setGesture({
        kind: "edgeSegment",
        edgeId: hit.edgeId,
        segment: hit.segment,
        ends: undefined,
        isHorizontal: hit.isHorizontal,
        coalesceKey: crypto.randomUUID(),
      });
      return;
    }

    if (hit.kind === "edge" || hit.kind === "edgeBadge") {
      interaction.getState().setSelection(buildEdgeSelection(hit.edgeId));
      return;
    }

    if (hit.kind === "replicas") {
      stepReplicas(hit.nodeId, hit.delta);
      return;
    }

    // A dot starts a connection. Every dot a card draws at rest is a place an edge
    // can be pulled from; which port the edge records leaving by is the component's
    // own vocabulary, and a card that declares none still offers its dots.
    if (hit.kind === "port" && arrangesGeometry()) {
      interaction.getState().setGesture({
        kind: "newEdge",
        fromNode: hit.nodeId,
        fromPortName: hit.portName,
        fromSide: hit.side,
        startScreenPoint: point,
        currentScreenPoint: point,
        candidateNode: undefined,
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
      projector().unproject(point),
    );
    setSelection(outcome.selection);
    /*
     * The selection lands in both modes; the DRAG does not.
     *
     * In Edit a click picks a subject to tune rather than picking a thing up —
     * UI §6 — which also ends the standing annoyance of nudging a node
     * when you meant to click it.
     */
    if (outcome.gesture && arrangesGeometry()) setGesture(outcome.gesture);
  };

  /** A right-click addresses what it lands on; `context-target` decides what that is. */
  const onContextMenu = (event: MouseEvent) => {
    if (!onBoardSurface(event)) return;

    /*
     * While carrying, a right-click abandons and the menu does not open.
     *
     * Clicking empty board MEANS something now, so the usual "click away to
     * cancel" is gone and Escape would be the only way out. This is the
     * convention every CAD tool has, and a context menu mid-carry has nothing
     * to offer anyway.
     */
    const carrying = interaction.getState().gesture.kind;
    if (carrying === "node" || carrying === "move") {
      event.preventDefault();
      interaction.getState().setGesture({ kind: "idle" });
      return;
    }

    const point = localPoint(event);
    const currentDesign = design.getState().design;
    const hit = pickAt(currentDesign, components, projector(), point, showing());
    const { selection, setSelection, setContextMenuAt } = interaction.getState();
    setContextMenuAt(snappedGround(point));

    // The bracket counts as a target, so a right-click in the GAP between two
    // selected nodes is still about the selection rather than about the board.
    const next = getRightClickSelection(
      hit,
      selection,
      isInsideSelectionBounds(currentDesign, selection.nodes, projector().unproject(point)),
    );
    if (next) setSelection(next);
  };

  /** Which node offers its ports with the pointer here, given the one that held them. */
  const holdCandidateNode = (
    point: Point,
    held: string | undefined,
    /** The card at the gesture's OTHER end, which the release cannot land on. */
    unreachable: string,
  ): string | undefined => {
    const world = projector().unproject(point);
    return world
      ? findCandidateNodeAt(
          resolvePositions(design.getState().design),
          world,
          projector(),
          held,
          unreachable,
        )
      : undefined;
  };

  const onPointerMove = (event: PointerEvent) => {
    const { gesture, setGesture, setCamera, camera, hovered, setHovered } = interaction.getState();

    /*
     * The pointer takes the ghost, in WORLD coordinates and on the grid.
     *
     * Snapped to the same ladder a dragged node snaps to, so a node you place
     * and a node you move land on coordinates that can agree.
     */
    if (gesture.kind === "node") {
      if (!onBoardSurface(event)) return;

      const at = groundUnderPointer(event);
      if (!at) return;
      if (at.x !== gesture.at.x || at.y !== gesture.at.y) setGesture({ ...gesture, at });
      return;
    }

    if (gesture.kind === "idle") {
      // Hover only means anything at rest. Mid-gesture the pointer is already
      // committed to something, and a face swapping its controls in under a drag
      // would move the target out from under the hand holding it.
      const point = onBoardSurface(event) ? localPoint(event) : undefined;
      /*
       * One pick, two readings. The panel and the cursor are the same question
       * asked twice — what is under the pointer — and picking again to ask the
       * second half would double the walk at pointer rate.
       */
      const hit = point
        ? pickAt(design.getState().design, components, projector(), point, showing())
        : undefined;

      // Straight onto the element rather than through the store: it is not board
      // state, nothing else reads it, and routing it through React would put a
      // re-render on every pointer move to set a style the DOM can set itself.
      host.style.cursor = arrangesGeometry() ? boardCursor(hit) : "default";

      const next =
        point && hit
          ? hoveredAt(hit, design.getState().design, components, projector(), point, showing())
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

    const point = localPoint(event);

    if (gesture.kind === "pan") {
      setCamera(panCamera(camera, projector(), gesture.lastScreen, point));
      setGesture({ kind: "pan", lastScreen: point });
      return;
    }

    if (gesture.kind === "move") {
      dragNodes(gesture, point);
      return;
    }

    // The gestures that track a screen point. `placing` tracks a WORLD one and
    // is written where the projector is, and `idle` has nothing to update.
    if (gesture.kind === "marquee") {
      setGesture({ ...gesture, currentScreenPoint: point });
      return;
    }

    if (gesture.kind === "newEdge") {
      const candidateNode = holdCandidateNode(point, gesture.candidateNode, gesture.fromNode);
      setGesture({ ...gesture, currentScreenPoint: point, candidateNode });
      return;
    }

    if (gesture.kind === "edgeEnd") {
      const candidateNode = holdCandidateNode(point, gesture.candidateNode, gesture.fixedEndNodeId);
      setGesture({ ...gesture, currentScreenPoint: point, candidateNode });
      return;
    }

    if (gesture.kind === "edgeSegment") dragSegment(gesture, point);
  };

  const finishNewEdge = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "newEdge" }>,
    point: Point,
  ) => {
    const document = design.getState().design;
    const target = pickAt(document, components, projector(), point, showing());

    /*
     * Let go without ever moving: the dot was CLICKED, not dragged.
     *
     * The other half of what a port dot does — a drag says what an edge should
     * reach, a click says the same about a node that is not there yet, and the
     * side clicked is where it goes. The palette answers which component either
     * way; what a click adds is `landsAt`, the aiming step a drag makes you do
     * by hand. `grow-node.ts` has the reasoning and the collision rule.
     *
     * A blocked direction falls through to the ordinary release, so the palette
     * still opens and you place the answer yourself. That is deliberately the
     * same outcome as before rather than a refusal: a dot that sometimes does
     * nothing is worse than one that sometimes asks where.
     */
    const travelled = Math.hypot(
      point.x - gesture.startScreenPoint.x,
      point.y - gesture.startScreenPoint.y,
    );
    if (travelled <= MOVE_THRESHOLD) {
      const lands = getLandingSpot(
        document,
        components,
        gesture.fromNode,
        gesture.fromSide,
        interaction.getState().snapStep,
      );
      if (lands) {
        interaction.getState().setGesture({ ...gesture, landsAt: lands });
        onEdgeReleased(undefined);
        return;
      }
    }

    // Onto a node connects; onto empty board asks for a new one. That second
    // path is the primary way nodes get added, so it must not read as a failed
    // connection.
    const targetNode = getHitNodeId(target);
    if (targetNode !== undefined && targetNode !== gesture.fromNode) {
      const anchor = target?.kind === "port" ? target : undefined;
      interaction.getState().setGesture({ kind: "idle" });
      connect(gesture, {
        node: targetNode,
        port: anchor?.portName,
        side: anchor?.side,
        slot: anchor?.slot,
      });
      return;
    }

    /*
     * Released over empty board: the edge is asking what it should reach.
     *
     * The gesture is NOT cleared, so the dangling line stays drawn while the
     * palette answers — and the palette reads the port straight off it rather
     * than being handed a copy that could disagree. Board pointer events stop
     * arriving anyway, because the dialog's own backdrop is over the canvas, so
     * the loose end stays where it was let go.
     */
    if (target) {
      interaction.getState().setGesture({ kind: "idle" });
      return;
    }

    onEdgeReleased(snappedGround(point));
  };

  /**
   * An end put down.
   *
   * Onto a node it re-points; onto empty board the palette answers what it
   * should reach, exactly as a fresh drag does — so the gesture is left standing
   * and the loose line stays drawn under the dialog. Anywhere else is an
   * abandonment, and abandoning is doing nothing, because nothing was written.
   */
  const finishEdgeEnd = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "edgeEnd" }>,
    point: Point,
  ) => {
    const document = design.getState().design;
    const target = pickAt(document, components, projector(), point, showing());
    const targetNode = getHitNodeId(target);

    /*
     * Onto empty board the palette answers what it should reach, exactly as a
     * fresh drag does — so the gesture is left standing and the loose line stays
     * drawn under the dialog.
     */
    if (!target) {
      onEdgeReleased(snappedGround(point));
      return;
    }

    interaction.getState().setGesture({ kind: "idle" });

    // Onto the node at the OTHER end, which would be a self-loop. Abandoning is
    // doing nothing, because nothing was written.
    if (targetNode === undefined || targetNode === gesture.fixedEndNodeId) return;

    const edge = document.edges.find((each) => each.id === gesture.edgeId);
    if (!edge) return;

    /*
     * **Landing on an anchor IS the side, and landing anywhere else is not.**
     *
     * The card being aimed at draws a dot per slot while an end is in the air,
     * so the sides are on screen and dropping on one is a thing somebody did on
     * purpose. The nearest FACE was the first rule and it made an abandoned
     * drag write: pick an end up, think better of it, put it back — and the
     * card's nearest side got fixed from a gesture that meant "never mind".
     *
     * Read off the hit, not resolved again. A second walk over the four side
     * MIDPOINTS stood here, and the dots on a side already carrying an edge sit
     * a grid step either side of the midpoint, outside its reach — so a drop on
     * a drawn dot fixed nothing on 104 of the 109 such dots across the corpus.
     * scope-slot-control §3.1.
     */
    const side = target.kind === "port" ? target.side : undefined;
    /*
     * WHICH port, where the card was offering more than one.
     *
     * A card draws a dot per port while an edge is in the air, so dropping on one names a
     * place rather than a side — and a drop on a DIFFERENT port of the side an end
     * already holds used to write nothing at all, because the side had not changed. That
     * was the affordance promising a choice the release threw away.
     */
    const slot = target.kind === "port" ? target.slot : undefined;

    const hasMovedNode = edge[gesture.end].node !== targetNode;
    /*
     * What the end carries now, from the one function the preview also asked. A dot is
     * the user's port; a face hands the end to the board, which chooses for the card it
     * landed on — so nothing chosen for the old card survives a re-point. Dropped back
     * on the port it came from, the answer is nothing, and nothing is written.
     */
    const route = getRouteAfterRelease(document, components, {
      edge: { ...edge, [gesture.end]: { node: targetNode } },
      end: gesture.end,
      onto: {
        ...(side === undefined ? {} : { side }),
        ...(slot === undefined ? {} : { slot }),
      },
    });
    if (!hasMovedNode && !route) return;

    /*
     * One batch, so a re-point and the side it landed on are one undo — and so
     * an undo can never leave a route fixing an end that moved back.
     */
    const label = hasMovedNode ? "reconnected edge" : "fixed the edge";
    design.getState().dispatch(
      {
        op: "batch",
        label,
        commands: [
          ...(hasMovedNode
            ? [
                {
                  op: "patchEdge" as const,
                  edgeId: gesture.edgeId,
                  patch: { [gesture.end]: { node: targetNode } },
                },
              ]
            : []),
          ...(route ? [{ op: "setEdgeRoute" as const, edgeId: gesture.edgeId, route }] : []),
        ],
      },
      label,
    );
  };

  const onPointerUp = (event: PointerEvent) => {
    const { gesture, setGesture, setSelection } = interaction.getState();
    if (gesture.kind === "idle") return;

    if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);

    // `connect` decides for itself whether the gesture is over: withReleasedEnds on a
    // node it is, and withReleasedEnds on empty board it lives on while the palette
    // answers what the edge should reach.
    if (gesture.kind === "newEdge") {
      finishNewEdge(gesture, localPoint(event));
      return;
    }

    if (gesture.kind === "edgeEnd") {
      finishEdgeEnd(gesture, localPoint(event));
      return;
    }

    /*
     * A card being placed OUTLIVES the pointer, so a pointer-up is not its end.
     *
     * It is the one gesture with no button held: armed from the palette, carried
     * across pans, committed by a click and abandoned by Escape. This branch was
     * unreachable while a click always committed — the commit set `idle` itself
     * on pointer-DOWN, so clearing it again here changed nothing. N4's refusal
     * made it reachable, and reachable meant a refused card was silently taken
     * out of the user's hand by the release of the very click that refused it.
     */
    if (gesture.kind === "node") return;

    /*
     * A carried selection lands here, and a refused one stays in hand.
     *
     * The release is where a drag COMMITS, so it is also the first moment N4
     * can be asked about a landing the user has settled on. Refusing turns a
     * button-held drag into a button-free carry — the palette's gesture, arrived
     * at from the other direction — which is what makes "you cannot drop that
     * there" a sentence the board can finish rather than an edit it silently
     * undoes.
     */
    if (gesture.kind === "move") {
      settleCarry(gesture);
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
      travelled > MOVE_THRESHOLD
        ? findNodesInScreenRect(
            design.getState().design,
            projector(),
            toScreenRect(gesture.startScreenPoint, gesture.currentScreenPoint),
          )
        : [];

    setSelection({
      nodes: new Set([...gesture.base.nodes, ...inside]),
      edges: gesture.base.edges,
      groups: gesture.base.groups,
    });
  };

  const { dragNodes, settleCarry } = nodeCarrying({
    design,
    interaction,
    projector,
    onRefused,
    components,
  });

  const { dragSegment, releaseSegment } = createSegmentDragging({
    design,
    interaction,
    components,
    projector,
    snappedGround,
  });

  const onWheel = (event: WheelEvent) => {
    // Scrolling a long insertion menu should scroll the menu, not fly the board
    // out from under it.
    if (!onBoardSurface(event)) return;

    event.preventDefault();

    const { camera, setCamera } = interaction.getState();
    setCamera(
      buildCameraAfterWheel(camera, projector(), screenSize(), {
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        isZoom: event.ctrlKey || event.metaKey,
        at: localPoint(event),
      }),
    );
  };

  const onDoubleClick = (event: MouseEvent) => {
    const point = localPoint(event);
    if (pickAt(design.getState().design, components, projector(), point, showing())) return;

    const at = snappedGround(point);
    if (at) onBareBoardDoubleClicked(at);
  };

  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("contextmenu", onContextMenu);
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
    host.removeEventListener("dblclick", onDoubleClick);
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerleave", onPointerLeave);
    host.removeEventListener("pointerup", onPointerUp);
    host.removeEventListener("pointercancel", onPointerUp);
    host.removeEventListener("wheel", onWheel);
  };
}
