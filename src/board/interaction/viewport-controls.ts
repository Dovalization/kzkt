import { nodeById } from "kzkt/design/lookup";
import { type DesignStore } from "kzkt/design/store";

import { panCamera } from "@/board/camera";
import { connectArrows } from "@/board/connect-arrows";
import { toDetailTier } from "@/board/detail-tier";
import { documentEdgeAnchors } from "@/board/edge-anchors";
import { segmentHandles, settledVia, viaWithSegmentAt } from "@/board/edge-bends";
import { candidateAnchors } from "@/board/edge-slots";
import { snapPoint } from "@/board/grid";
import { hoveredNodeId, sameHovered } from "@/board/hovered";
import { pinEdgeSide } from "@/board/interaction/route-commands";
import { resolvePositions } from "@/board/layout";
import {
  boardShowing,
  candidateReach,
  candidateSideAt,
  type EdgeSide,
  hitNodeId,
  nodesInScreenRect,
  pickAt,
  toScreenRect,
} from "@/board/picking";
import { outPortKey } from "@/board/port-geometry";
import { createProjector, type Point } from "@/board/projection";
import {
  EMPTY_SELECTION,
  type InteractionStore,
  type PlacementSource,
  selectEdge,
} from "@/board/store";

import { clickOutcome } from "./click-target";
import { insideSelectionBracket, selectionAfterRightClick } from "./context-target";
import { dragTarget, nodeDragCommands } from "./drag-nodes";
import { boardCursor, hoveredAt } from "./hover-target";
import { cameraAfterWheel } from "./wheel-camera";

import type { ClickTarget } from "./click-target";
import type { EdgeMarkKind } from "@/board/edge-marks";
import type { EdgeRoute } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";
import type { Finding, SolveResult } from "kzkt/simulation/output";

/**
 * Pointer and wheel input, translated into camera moves, selection and
 * commands.
 *
 * Deliberately the only module that knows about DOM events. Everything it
 * calls — the camera moves, the hit tests, the reducer — is a pure function of
 * its arguments, so the hard parts are testable without a pointer and this file
 * stays a translation layer rather than a place logic accumulates. The
 * reference implementation put all of it in one 1500-line controller that also
 * mutated the document and called the renderer; that is the shape being
 * avoided, not the behaviour.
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
  edgeMarks: () => ReadonlyMap<string, readonly EdgeMarkKind[]>;
  /**
   * The worst finding naming each node, read lazily for the same reason.
   *
   * The badge row is packed, and a finding leads it — so without this the
   * pointer counts one mark fewer than the eye sees and every badge on a flagged
   * node resolves to the one before it.
   */
  nodeFindings: () => ReadonlyMap<string, Finding>;
  /** Called when an edge is let go over empty board, and wants a target. */
  onEdgeReleased: () => void;
  /**
   * Called when a carried component is put down, with the world point it landed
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
}

export function attachViewportControls({
  host,
  interaction,
  design,
  components,
  solution,
  edgeMarks,
  nodeFindings,
  onEdgeReleased,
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
    const isConnecting = gesture.kind === "connect" || gesture.kind === "reconnect";

    /*
     * The edge being HELD draws no handles, so it offers none either.
     *
     * `renderEdges` drops them because they would hang at a route that is no
     * longer on screen. Leaving them hittable is the same disagreement seen from
     * the other side, and it has a bite: a drop landing on the old handle
     * position takes the `edgeEnd` arm, which names no node, and the release
     * quietly does nothing.
     */
    const held = gesture.kind === "reconnect" ? gesture.edgeId : undefined;
    const placing =
      held === undefined
        ? selection.edges
        : new Set([...selection.edges].filter((edgeId) => edgeId !== held));

    // No handle is offered where none is drawn — `renderEdges` gates on the
    // same thing, and a control the eye cannot see must never be a target.
    const controls = arrangesGeometry();

    return boardShowing(
      {
        ...selection,
        edges: controls ? placing : new Set<string>(),
        isConnecting,
        // `board-view` draws them on this exact reading. Spelled at both call
        // sites rather than derived inside `boardShowing`, because the mode is
        // the caller's to know and a plus drawn where none is offered — or
        // offered where none is drawn — is the failure this type exists to stop.
        ...(() => {
          const growing = controls && !isConnecting ? hoveredNodeId(hovered) : undefined;
          return growing === undefined ? {} : { growing };
        })(),
      },
      hoveredNodeId(hovered),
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
    const node = nodeById(design.getState().design, nodeId);
    if (!node) return;

    const replicas = Math.max(0, node.replicas + delta);
    if (replicas === node.replicas) return;

    design
      .getState()
      .dispatch({ op: "setReplicas", nodeId, replicas }, `scaled to ${String(replicas)}`);
  };

  // Two ends rather than five strings: `connect(fromPort, fromNode, …)`
  // compiles and draws an edge between the wrong things (CS015). `from` takes
  // the gesture's own field names so the live gesture passes straight in.
  const connect = (
    from: { fromNode: string; fromPort: string; fromSide: EdgeSide },
    to: { node: string; port: string | undefined },
  ) => {
    const { fromNode, fromPort, fromSide } = from;
    const { node: toNode, port: toPort } = to;
    // The thing being connected TO decides, per `ComponentDefinition.inboundEdgeMode`.
    const target = nodeById(design.getState().design, toNode);
    const mode = (target ? components.get(target.component) : undefined)?.inboundEdgeMode;

    const edgeId = crypto.randomUUID();

    /*
     * The edge and its pinned side land as ONE command, so connecting is one
     * undo rather than two — and so an undo can never leave a route pointing at
     * an edge that no longer exists.
     *
     * Only the side the drag STARTED from is pinned. Where it lands is a place
     * the pointer happened to be, and the router picks the target's side from
     * geometry better than a drop position does; the side pulled from is the
     * one part of the gesture that was a decision.
     */
    design.getState().dispatch(
      {
        op: "batch",
        label: "connected",
        commands: [
          {
            op: "addEdge",
            edge: {
              id: edgeId,
              from: { node: fromNode, port: fromPort },
              to: { node: toNode, ...(toPort ? { port: toPort } : {}) },
              mode: mode ?? "sync",
              fanout: 1,
            },
          },
          { op: "setEdgeRoute", edgeId, route: { from: { side: fromSide } } },
        ],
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
   * `docs/UI.md` §6.
   */
  const arrangesGeometry = () => interaction.getState().mode === "layout";

  /**
   * Where the pointer is on the board, on the grid.
   *
   * The one answer both halves of a placement take — the ghost follows it while
   * carrying, and the node lands on it when the click arrives — so a ghost that
   * looks right and a node that lands elsewhere is not expressible. Two
   * implementations of "unproject, then snap" is how they stop agreeing, the
   * same argument `nodeDragCommands` is shared for.
   */
  const snappedGround = (point: Point): Point | undefined => {
    const world = projector().unprojectGround(point);
    return world ? snapPoint(world, interaction.getState().snapStep) : undefined;
  };

  const groundUnderPointer = (event: PointerEvent): Point | undefined =>
    snappedGround(localPoint(event));

  const onPointerDown = (event: PointerEvent) => {
    if (!onBoardSurface(event)) return;

    /*
     * A carried component lands here, and nothing else happens.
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
    const carried = interaction.getState().gesture;
    if (carried.kind === "placing") {
      event.preventDefault();
      interaction.getState().setGesture({ kind: "idle" });
      const landed = pickAt(
        design.getState().design,
        components,
        projector(),
        localPoint(event),
        showing(),
      );

      onPlaced(
        carried.component,
        groundUnderPointer(event) ?? carried.at,
        carried.from,
        /*
         * Only a bare edge splices. A drop on an edge's MARK is a drop on the
         * disc, which is about the finding it carries — and one pulled from a
         * port already has an edge of its own to attach, so splicing would leave
         * it holding two.
         */
        landed?.kind === "edge" && !carried.from ? landed.edgeId : undefined,
      );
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
        fromScreen: point,
        toScreen: point,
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
     * the same rule a carried component follows, and what lets a dismissal put
     * the edge back by doing nothing at all.
     */
    if (hit.kind === "edgeEnd" && arrangesGeometry()) {
      const edge = design.getState().design.edges.find((each) => each.id === hit.edgeId);
      const anchorNode = edge && (hit.end === "from" ? edge.to.node : edge.from.node);
      // The side the edge already leaves the OTHER end by, so the line being
      // dragged starts exactly where the drawn one did.
      const attachment = documentEdgeAnchors(design.getState().design, components).get(hit.edgeId);
      const anchorSide = hit.end === "from" ? attachment?.toSide : attachment?.fromSide;
      if (!anchorNode || !anchorSide) return;

      interaction.getState().setGesture({
        kind: "reconnect",
        edgeId: hit.edgeId,
        end: hit.end,
        anchorNode,
        anchorSide,
        toScreen: point,
      });
      return;
    }

    /*
     * A bend, picked up. Unlike an end, this writes as it moves — see the
     * gesture's own note for why a route cannot be previewed any other way.
     */
    if (hit.kind === "edgeBend" && arrangesGeometry()) {
      interaction.getState().setGesture({
        kind: "bend",
        edgeId: hit.edgeId,
        segment: hit.segment,
        ends: undefined,
        isHorizontal: hit.isHorizontal,
        coalesceKey: crypto.randomUUID(),
      });
      return;
    }

    /*
     * A growth arrow, clicked: the same question a port drag asks, already
     * answered except for the component.
     *
     * It arms the identical `connect` gesture a drag would leave standing on
     * empty board, and hands it to `onEdgeReleased` — so the palette opens with
     * the same `askingEnd`, ranks by the same port's `accepts`, and produces the
     * same commands. What the arrow adds is `landsAt`, which is the aiming step
     * a drag makes you do by hand and this one does not need.
     */
    if (hit.kind === "connectArrow" && arrangesGeometry()) {
      const document = design.getState().design;
      const arrow = connectArrows(document, hit.nodeId).find(({ side }) => side === hit.side);
      const node = document.nodes.find((each) => each.id === hit.nodeId);
      const port = outPortKey(node ? components.get(node.component) : undefined);
      if (!arrow || port === undefined) return;

      interaction.getState().setGesture({
        kind: "connect",
        fromNode: hit.nodeId,
        fromPort: port,
        fromSide: hit.side,
        toScreen: projector().project(arrow.lands),
        landsAt: arrow.lands,
      });
      onEdgeReleased();
      return;
    }

    if (hit.kind === "edge" || hit.kind === "edgeBadge") {
      interaction.getState().setSelection(selectEdge(hit.edgeId));
      return;
    }

    if (hit.kind === "replicas") {
      stepReplicas(hit.nodeId, hit.delta);
      return;
    }

    // Only an OUTPUT port starts a connection. An input port falls through to
    // the node case below and selects the node, which is the honest reading of
    // the gesture: edges are pulled from the side that calls, and grabbing the
    // receiving end is how you miss a small target, not a second way to wire.
    if (hit.kind === "port" && hit.side === "out" && arrangesGeometry()) {
      interaction.getState().setGesture({
        kind: "connect",
        fromNode: hit.nodeId,
        fromPort: hit.port,
        fromSide: hit.anchorSide,
        toScreen: point,
      });
      return;
    }

    // A node (or a badge/inward port, which address their node the same way
    // `hitNodeId` already reads them) or a group: what either does to
    // selection and the drag that follows is worked out in `clickOutcome`,
    // since it is genuinely decision logic rather than a one-line dispatch
    // like every hit kind above it.
    const nodeId = hitNodeId(hit);
    const target: ClickTarget | undefined =
      hit.kind === "group"
        ? { kind: "group", groupId: hit.groupId }
        : nodeId !== undefined
          ? { kind: "node", nodeId }
          : undefined;
    if (!target) return;

    const { selection, setSelection, setGesture } = interaction.getState();
    const outcome = clickOutcome(
      target,
      design.getState().design,
      selection,
      event.shiftKey,
      projector().unprojectGround(point),
      // One key per gesture, so the whole drag is one history entry.
      crypto.randomUUID(),
    );
    setSelection(outcome.selection);
    /*
     * The selection lands in both modes; the DRAG does not.
     *
     * In Edit a click picks a subject to tune rather than picking a thing up —
     * `docs/UI.md` §6 — which also ends the standing annoyance of nudging a node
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
    if (interaction.getState().gesture.kind === "placing") {
      event.preventDefault();
      interaction.getState().setGesture({ kind: "idle" });
      return;
    }

    const point = localPoint(event);
    const currentDesign = design.getState().design;
    const hit = pickAt(currentDesign, components, projector(), point, showing());
    const { selection, setSelection } = interaction.getState();

    // The bracket counts as a target, so a right-click in the GAP between two
    // selected nodes is still about the selection rather than about the board.
    const next = selectionAfterRightClick(
      hit,
      selection,
      insideSelectionBracket(currentDesign, selection.nodes, projector().unprojectGround(point)),
    );
    if (next) setSelection(next);
  };

  const dragNodes = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "move" }>,
    point: Point,
  ) => {
    const world = projector().unprojectGround(point);
    if (!world) return;

    // By the world delta rather than snapping each node's centre to the
    // cursor, so a node grabbed by its corner keeps that grip — and every
    // dragged node keeps its own offset from the others.
    const moves = nodeDragCommands(
      dragTarget(design.getState().design),
      gesture.nodeIds,
      { x: world.x - gesture.lastWorld.x, y: world.y - gesture.lastWorld.y },
      interaction.getState().snapStep,
      interaction.getState().keepsRoutesOnMove,
    );
    // None mid-cell, which is the common case: leaving `lastWorld` where it is
    // is what lets a slow drag accumulate until it crosses a boundary.
    if (moves.length === 0) return;

    const label = moves.length > 1 ? "moved nodes" : "moved node";
    design.getState().dispatch({ op: "batch", label, commands: moves }, label, {
      coalesceKey: gesture.coalesceKey,
    });

    interaction.getState().setGesture({ ...gesture, lastWorld: world, moved: true });
  };

  /** One of the segments an edge offers, as the handles stand right now. */
  const segmentHandleAt = (edgeId: string, segment: number) => {
    const attachment = documentEdgeAnchors(design.getState().design, components).get(edgeId);
    if (!attachment) return undefined;

    return segmentHandles(
      attachment,
      design.getState().design.routes?.[edgeId]?.via ?? [],
      projector(),
    )[segment];
  };

  /**
   * One frame of a segment being slid, which is its two corners written.
   *
   * Only the coordinate ACROSS the segment moves — the drag is constrained to the
   * one axis an orthogonal segment can travel on, so a horizontal stretch takes the
   * pointer's `y` and ignores its `x` entirely. Snapped to the same grid a node
   * lands on, so a route lines up with the cards it passes.
   */
  const dragSegment = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "bend" }>,
    point: Point,
  ) => {
    const at = snappedGround(point);
    if (!at) return;

    const across = gesture.isHorizontal ? at.y : at.x;
    const route = design.getState().design.routes?.[gesture.edgeId];
    const declared = route?.via ?? [];
    const held = gesture.ends;

    /*
     * The first frame asks the handles where this segment's corners go; every frame
     * after writes the two entries that answer produced. Asking again would be
     * asking about a route this same drag has already moved, which inserts a
     * third corner and a fourth.
     */
    const written = held
      ? {
          via: declared.map((corner, index) =>
            held.includes(index)
              ? gesture.isHorizontal
                ? { x: corner.x, y: across }
                : { x: across, y: corner.y }
              : corner,
          ),
          ends: held,
        }
      : (() => {
          const handle = segmentHandleAt(gesture.edgeId, gesture.segment);
          return handle ? viaWithSegmentAt(declared, handle, across) : undefined;
        })();
    if (!written) return;

    const label = "moved edge";
    design
      .getState()
      .dispatch(
        { op: "setEdgeRoute", edgeId: gesture.edgeId, route: { ...route, via: written.via } },
        label,
        { coalesceKey: gesture.coalesceKey },
      );

    interaction.getState().setGesture({ ...gesture, ends: written.ends });
  };

  /**
   * The segment is put down, so the corners it flattened come out.
   *
   * Under the drag's own `coalesceKey`, which makes this the last frame of that
   * one command rather than a second entry: undo takes the route back to where
   * the drag found it, in one step, and a history full of "moved edge" followed
   * by "moved edge" never appears.
   */
  const settleSegment = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "bend" }>,
  ) => {
    const document = design.getState().design;
    const route = document.routes?.[gesture.edgeId];
    const declared = route?.via;
    if (!declared?.length) return;

    const attachment = documentEdgeAnchors(document, components).get(gesture.edgeId);
    if (!attachment) return;

    const via = settledVia(attachment, declared);
    if (via.length === declared.length) return;

    const settled: EdgeRoute = { ...route };
    if (via.length === 0) delete settled.via;
    else settled.via = via;

    design
      .getState()
      .dispatch(
        settled.from === undefined && settled.to === undefined && settled.via === undefined
          ? { op: "unsetEdgeRoute", edgeId: gesture.edgeId }
          : { op: "setEdgeRoute", edgeId: gesture.edgeId, route: settled },
        "moved edge",
        { coalesceKey: gesture.coalesceKey },
      );
  };

  const onPointerMove = (event: PointerEvent) => {
    const { gesture, setGesture, setCamera, camera, hovered, setHovered } = interaction.getState();

    /*
     * The pointer takes the ghost, in WORLD coordinates and on the grid.
     *
     * Snapped to the same ladder a dragged node snaps to, so a node you place
     * and a node you move land on coordinates that can agree.
     */
    if (gesture.kind === "placing") {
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
      if (!sameHovered(hovered, next)) setHovered(next);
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

    // Only the two that track a screen point. `placing` tracks a WORLD one and
    // is written where the projector is, and `idle` has nothing to update.
    if (gesture.kind === "connect" || gesture.kind === "marquee") {
      setGesture({ ...gesture, toScreen: point });
      return;
    }

    if (gesture.kind === "reconnect") {
      setGesture({ ...gesture, toScreen: point });
      return;
    }

    if (gesture.kind === "bend") dragSegment(gesture, point);
  };

  const finishConnect = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "connect" }>,
    point: Point,
  ) => {
    const target = pickAt(design.getState().design, components, projector(), point, showing());

    // Onto a node connects; onto empty board asks for a new one. That second
    // path is the primary way nodes get added, so it must not read as a failed
    // connection.
    const targetNode = hitNodeId(target);
    if (targetNode !== undefined && targetNode !== gesture.fromNode) {
      interaction.getState().setGesture({ kind: "idle" });
      connect(gesture, {
        node: targetNode,
        port: target?.kind === "port" ? target.port : undefined,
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

    onEdgeReleased();
  };

  /**
   * An end put down.
   *
   * Onto a node it re-points; onto empty board the palette answers what it
   * should reach, exactly as a fresh drag does — so the gesture is left standing
   * and the loose line stays drawn under the dialog. Anywhere else is an
   * abandonment, and abandoning is doing nothing, because nothing was written.
   */
  const finishReconnect = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "reconnect" }>,
    point: Point,
  ) => {
    const document = design.getState().design;
    const target = pickAt(document, components, projector(), point, showing());
    const targetNode = hitNodeId(target);

    /*
     * Onto empty board the palette answers what it should reach, exactly as a
     * fresh drag does — so the gesture is left standing and the loose line stays
     * drawn under the dialog.
     */
    if (!target) {
      onEdgeReleased();
      return;
    }

    interaction.getState().setGesture({ kind: "idle" });

    // Onto the node at the OTHER end, which would be a self-loop. Abandoning is
    // doing nothing, because nothing was written.
    if (targetNode === undefined || targetNode === gesture.anchorNode) return;

    const edge = document.edges.find((each) => each.id === gesture.edgeId);
    if (!edge) return;

    /*
     * **Landing on an anchor IS the side, and landing anywhere else is not.**
     *
     * The board already draws a node's four candidate anchors while an edge is
     * in the air — `graph-layer` puts a dot on each side of every card the
     * moment `isConnecting` is true, which a held end makes true. So the sides
     * are on screen, and dropping on one is a thing somebody did on purpose.
     *
     * The nearest FACE was the first rule and it was wrong in the way that
     * matters: it made an abandoned drag write. Pick an end up, think better of
     * it, put it back — and the card's nearest side got pinned, a value nobody
     * chose, from a gesture that meant "never mind". Anywhere but an anchor now
     * means what it looks like.
     */
    const world = projector().unprojectGround(point);
    const at = resolvePositions(document).get(targetNode);
    const node = nodeById(document, targetNode);
    const side =
      world && at
        ? candidateSideAt(
            candidateAnchors(
              () => ({ position: at, component: components.get(node?.component ?? "") }),
              targetNode,
            ),
            world,
            candidateReach(projector(), world),
          )
        : undefined;

    const hasMovedNode = edge[gesture.end].node !== targetNode;
    // Dropped on the node it already sits on, and not on one of its anchors:
    // nothing was asked for, so nothing is written.
    if (!hasMovedNode && (!side || document.routes?.[gesture.edgeId]?.[gesture.end]?.side === side))
      return;

    const pin = side ? pinEdgeSide(document, gesture.edgeId, gesture.end, side) : undefined;

    /*
     * One batch, so a re-point and the side it landed on are one undo — and so
     * an undo can never leave a route pinning an end that moved back.
     */
    const label = hasMovedNode ? "reconnected edge" : "aimed the edge";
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
          ...(pin ? [pin.command] : []),
        ],
      },
      label,
    );
  };

  const onPointerUp = (event: PointerEvent) => {
    const { gesture, setGesture, setSelection } = interaction.getState();
    if (gesture.kind === "idle") return;

    if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);

    // `connect` decides for itself whether the gesture is over: released on a
    // node it is, and released on empty board it lives on while the palette
    // answers what the edge should reach.
    if (gesture.kind === "connect") {
      finishConnect(gesture, localPoint(event));
      return;
    }

    if (gesture.kind === "reconnect") {
      finishReconnect(gesture, localPoint(event));
      return;
    }

    if (gesture.kind === "bend") settleSegment(gesture);

    setGesture({ kind: "idle" });

    if (gesture.kind !== "marquee") return;

    const travelled = Math.hypot(
      gesture.toScreen.x - gesture.fromScreen.x,
      gesture.toScreen.y - gesture.fromScreen.y,
    );

    // A marquee that never moved is a click on empty canvas — which clears the
    // selection, or preserves it under shift, both of which fall out of `base`.
    const inside =
      travelled > MOVE_THRESHOLD
        ? nodesInScreenRect(
            design.getState().design,
            projector(),
            toScreenRect(gesture.fromScreen, gesture.toScreen),
          )
        : [];

    setSelection({
      nodes: new Set([...gesture.base.nodes, ...inside]),
      edges: gesture.base.edges,
      groups: gesture.base.groups,
    });
  };

  const onWheel = (event: WheelEvent) => {
    // Scrolling a long insertion menu should scroll the menu, not fly the board
    // out from under it.
    if (!onBoardSurface(event)) return;

    event.preventDefault();

    const { camera, setCamera } = interaction.getState();
    setCamera(
      cameraAfterWheel(camera, projector(), screenSize(), {
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        isZoom: event.ctrlKey || event.metaKey,
        at: localPoint(event),
      }),
    );
  };

  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("contextmenu", onContextMenu);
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
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerleave", onPointerLeave);
    host.removeEventListener("pointerup", onPointerUp);
    host.removeEventListener("pointercancel", onPointerUp);
    host.removeEventListener("wheel", onWheel);
  };
}
