import { panCamera, wheelZoomFactor, zoomCamera } from "@/engine/camera";
import { resolvePositions } from "@/engine/layout";
import { nodesInScreenRect, pickAt, screenRectFrom } from "@/engine/picking";
import { createProjector, type Point } from "@/engine/projection";
import {
  EMPTY_SELECTION,
  type Hovered,
  type InteractionStore,
  sameHovered,
  selectEdge,
  selectNodes,
  toggledNode,
} from "@/store/interaction-store";
import { type SceneStore } from "@/store/scene-store";

import type { ComponentDef } from "@/engine/schema";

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

export interface InsertionRequest {
  fromNode: string;
  fromPort: string;
  /** Where to put the menu, and where the node lands if one is chosen. */
  atScreen: Point;
  atWorld: Point;
}

export interface ViewportControlsOptions {
  host: HTMLElement;
  interaction: InteractionStore;
  scene: SceneStore;
  components: ReadonlyMap<string, ComponentDef>;
  /**
   * Called when an edge is released on empty board. The insertion menu is
   * React, so the decision is handed up rather than reached for here.
   */
  onInsertRequested: (request: InsertionRequest) => void;
}

export function attachViewportControls({
  host,
  interaction,
  scene,
  components,
  onInsertRequested,
}: ViewportControlsOptions): () => void {
  const screenSize = () => ({ width: host.clientWidth, height: host.clientHeight });

  const projector = () => createProjector(interaction.getState().camera, screenSize());

  const localPoint = (event: PointerEvent | WheelEvent): Point => {
    const bounds = host.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  };

  const connect = (
    fromNode: string,
    fromPort: string,
    toNode: string,
    toPort: string | undefined,
  ) => {
    scene.getState().dispatch(
      {
        op: "addEdge",
        edge: {
          id: crypto.randomUUID(),
          from: { node: fromNode, port: fromPort },
          to: { node: toNode, ...(toPort ? { port: toPort } : {}) },
          mode: "sync",
          fanout: 1,
        },
      },
      "connected",
    );
  };

  const stepReplicas = (nodeId: string, delta: -1 | 1) => {
    const node = scene.getState().scene.nodes.find((each) => each.id === nodeId);
    if (!node) return;

    // Clamped here rather than left to the reducer to reject: pressing `−` on a
    // node already at zero is a no-op the user expects, not a mistake to throw
    // over.
    const replicas = Math.max(0, node.replicas + delta);
    if (replicas === node.replicas) return;

    scene
      .getState()
      .dispatch({ op: "setReplicas", nodeId, replicas }, `scaled to ${String(replicas)}`);
  };

  /**
   * The board's own surface, as opposed to a DOM overlay sitting on it.
   *
   * The insertion menu is a child of the host so it can position against it,
   * and without this the board captured the pointer on `pointerdown` and the
   * menu's button never received a `click` — it highlighted on hover and did
   * nothing. Any later overlay gets the same protection for free.
   */
  const onBoardSurface = (event: Event) => event.target instanceof HTMLCanvasElement;

  const onPointerDown = (event: PointerEvent) => {
    if (!onBoardSurface(event)) return;

    const point = localPoint(event);
    host.setPointerCapture(event.pointerId);

    // Middle-drag pans. There is no middle button on a trackpad, which is why
    // two-finger scroll pans as well rather than instead.
    if (event.button === 1) {
      interaction.getState().setGesture({ kind: "pan", lastScreen: point });
      return;
    }

    if (event.button !== 0) return;

    const hit = pickAt(scene.getState().scene, components, projector(), point);

    if (!hit) {
      interaction.getState().setGesture({
        kind: "marquee",
        fromScreen: point,
        toScreen: point,
        base: event.shiftKey ? interaction.getState().selection : EMPTY_SELECTION,
      });
      return;
    }

    if (hit.kind === "edge") {
      interaction.getState().setSelection(selectEdge(hit.edgeId));
      return;
    }

    // Gated on the plate being VISIBLE, not merely on the geometry. `pickAt`
    // answers from `stepperBounds` alone, and the plates now draw only while the
    // node is hovered or selected — so without this a tap on empty-looking face
    // would change a replica count through a control nobody could see. Touch is
    // where that actually happens: there is no hover, so the first tap has to
    // select and the second act.
    if (hit.kind === "replicas") {
      const { hovered, selection } = interaction.getState();
      const isRevealed =
        selection.nodes.has(hit.nodeId) || (hovered?.kind === "node" && hovered.id === hit.nodeId);

      if (isRevealed) {
        stepReplicas(hit.nodeId, hit.delta);
        return;
      }
      // Not revealed: fall through and treat it as a tap on the node, which
      // selects it and therefore reveals the plates for the next tap.
    }

    // Only an OUTPUT port starts a connection. An input port falls through to
    // the node case below and selects the node, which is the honest reading of
    // the gesture: edges are pulled from the side that calls, and grabbing the
    // receiving end is how you miss a small target, not a second way to wire.
    if (hit.kind === "port" && hit.side === "out") {
      interaction
        .getState()
        .setGesture({ kind: "connect", fromNode: hit.nodeId, fromPort: hit.port, toScreen: point });
      return;
    }

    const { selection, setSelection, setGesture } = interaction.getState();
    setSelection(event.shiftKey ? toggledNode(selection, hit.nodeId) : selectNodes([hit.nodeId]));

    const world = projector().unprojectGround(point);
    if (world) {
      setGesture({
        kind: "move",
        nodeId: hit.nodeId,
        lastWorld: world,
        moved: false,
        // One key per gesture, so the whole drag is one history entry.
        coalesceKey: crypto.randomUUID(),
      });
    }
  };

  const dragNode = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "move" }>,
    point: Point,
  ) => {
    const world = projector().unprojectGround(point);
    if (!world) return;

    const position = resolvePositions(scene.getState().scene).get(gesture.nodeId);
    if (!position) return;

    scene.getState().dispatch(
      {
        op: "move",
        nodeId: gesture.nodeId,
        // By the world delta rather than snapping the node's centre to the
        // cursor, so a node grabbed by its corner keeps that grip.
        to: {
          x: position.x + world.x - gesture.lastWorld.x,
          y: position.y + world.y - gesture.lastWorld.y,
        },
      },
      "moved node",
      { coalesceKey: gesture.coalesceKey },
    );

    interaction.getState().setGesture({ ...gesture, lastWorld: world, moved: true });
  };

  /**
   * What the pointer is over, or nothing.
   *
   * A port or a stepper resolves to its node: hovering is about which THING you
   * are addressing, and the parts of a face are not separately hoverable — they
   * are what the node reveals once you are on it.
   */
  const hoveredAt = (point: Point): Hovered | undefined => {
    const hit = pickAt(scene.getState().scene, components, projector(), point);
    if (!hit) return undefined;

    return hit.kind === "edge"
      ? { kind: "edge", id: hit.edgeId }
      : { kind: "node", id: hit.nodeId };
  };

  const onPointerMove = (event: PointerEvent) => {
    const { gesture, setGesture, setCamera, camera, hovered, setHovered } = interaction.getState();

    if (gesture.kind === "idle") {
      // Hover only means anything at rest. Mid-gesture the pointer is already
      // committed to something, and a face swapping its controls in under a drag
      // would move the target out from under the hand holding it.
      const next = onBoardSurface(event) ? hoveredAt(localPoint(event)) : undefined;
      // Compared rather than written every move: this fires at pointer rate, and
      // an unconditional `set` would re-render the React tree a hundred times a
      // second to store the value it already held.
      if (!sameHovered(hovered, next)) setHovered(next);
      return;
    }

    const point = localPoint(event);

    if (gesture.kind === "pan") {
      setCamera(panCamera(camera, projector(), gesture.lastScreen, point));
      setGesture({ kind: "pan", lastScreen: point });
      return;
    }

    if (gesture.kind === "move") {
      dragNode(gesture, point);
      return;
    }

    setGesture({ ...gesture, toScreen: point });
  };

  const finishConnect = (
    gesture: Extract<ReturnType<InteractionStore["getState"]>["gesture"], { kind: "connect" }>,
    point: Point,
  ) => {
    const target = pickAt(scene.getState().scene, components, projector(), point);

    // Onto a node connects; onto empty board asks for a new one. That second
    // path is the primary way nodes get added, so it must not read as a failed
    // connection.
    if (target && target.kind !== "edge" && target.nodeId !== gesture.fromNode) {
      connect(
        gesture.fromNode,
        gesture.fromPort,
        target.nodeId,
        target.kind === "port" ? target.port : undefined,
      );
      return;
    }

    const world = projector().unprojectGround(point);
    if (target || !world) return;

    onInsertRequested({
      fromNode: gesture.fromNode,
      fromPort: gesture.fromPort,
      atScreen: point,
      atWorld: world,
    });
  };

  const onPointerUp = (event: PointerEvent) => {
    const { gesture, setGesture, setSelection } = interaction.getState();
    if (gesture.kind === "idle") return;

    if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
    setGesture({ kind: "idle" });

    if (gesture.kind === "connect") {
      finishConnect(gesture, localPoint(event));
      return;
    }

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
            scene.getState().scene,
            projector(),
            screenRectFrom(gesture.fromScreen, gesture.toScreen),
          )
        : [];

    setSelection({
      nodes: new Set([...gesture.base.nodes, ...inside]),
      edges: gesture.base.edges,
    });
  };

  const onWheel = (event: WheelEvent) => {
    // Scrolling a long insertion menu should scroll the menu, not fly the board
    // out from under it.
    if (!onBoardSurface(event)) return;

    event.preventDefault();

    const { camera, setCamera } = interaction.getState();
    const size = screenSize();

    // A trackpad pinch arrives as a ctrl-wheel. That is the platform's contract
    // rather than a guess, and it is why pinch works without detecting hardware.
    if (event.ctrlKey || event.metaKey) {
      setCamera(zoomCamera(camera, size, localPoint(event), wheelZoomFactor(event.deltaY)));
      return;
    }

    // Plain wheel pans, which is the trackpad-first default: two-finger scroll
    // is a pan gesture people already have in their hands. A mouse user who
    // expects wheel-to-zoom holds cmd. Anchored at the screen centre, which
    // square-on is simply the middle of the board rather than the one point
    // guaranteed to be below the horizon.
    const centre = { x: size.width / 2, y: size.height / 2 };
    setCamera(
      panCamera(camera, projector(), centre, {
        x: centre.x - event.deltaX,
        y: centre.y - event.deltaY,
      }),
    );
  };

  host.addEventListener("pointerdown", onPointerDown);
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
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerleave", onPointerLeave);
    host.removeEventListener("pointerup", onPointerUp);
    host.removeEventListener("pointercancel", onPointerUp);
    host.removeEventListener("wheel", onWheel);
  };
}
