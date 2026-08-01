import { Application, Container, Graphics, type Text } from "pixi.js";

import { type ScreenRect } from "@/engine/picking";
import { type Camera, createProjector, DEFAULT_CAMERA } from "@/engine/projection";

import { drawBoard } from "./board-layer";
import {
  drawableNodes,
  drawEdges,
  drawLabels,
  drawNodes,
  drawOverlay,
  type PendingConnection,
} from "./graph-layer";

import type { ComponentDef, Scene as SceneDocument, SolveResult } from "@/engine/schema";

/**
 * The canvas lifecycle and the frame loop.
 *
 * How things look lives in the layer modules; this file owns the Pixi
 * application, the render-on-demand loop, and the handle the rest of the app
 * drives it through. Nothing here reads a store — the seam is one-way, which is
 * what keeps `render/` drivable from a fixture.
 */

export { type PendingConnection } from "./graph-layer";

export interface Scene {
  /**
   * Schedules a frame. Coalesces to one animation frame no matter how many
   * times it is called, so a burst of commands costs a single render.
   */
  requestRender: () => void;
  /**
   * Governs the two render modes. While this returns false the loop runs
   * strictly on demand with the ticker stopped; while it returns true the
   * loop re-arms itself every frame. Editing is the former, a running
   * simulation the latter. Wiring it as a predicate rather than a mode flag
   * is what keeps the two paths from drifting apart.
   */
  setAnimationPredicate: (predicate: () => boolean) => void;
  setCamera: (camera: Camera) => void;
  /**
   * The document to draw. Handed in rather than subscribed to, so the renderer
   * has no idea a store exists and can be driven from a test or a fixture.
   */
  setScene: (scene: SceneDocument) => void;
  setSelection: (selection: ReadonlySet<string>) => void;
  /** Selected edges, kept apart because the inspector treats them differently. */
  setSelectedEdges: (edgeIds: ReadonlySet<string>) => void;
  /** Screen-space, and absent when no marquee is being dragged. */
  setMarquee: (rect?: ScreenRect) => void;
  /**
   * The solver's answer, for status colour, the utilisation bars and the flow
   * rate on each edge. Handed in like everything else — the renderer never
   * calls `solve()`, so a fixture can draw a saturated board without one.
   */
  setSolution: (solution: SolveResult) => void;
  /**
   * Animation playback rate. Scales the render clock only; it reaches nothing
   * the solver sees, which is what keeps `solve()` free of a time dimension.
   */
  setSpeed: (multiple: number) => void;
  /** The registry, for labels and port positions. Handed in, never loaded here. */
  setComponents: (components: ReadonlyMap<string, ComponentDef>) => void;
  /** The rubber-band line while an edge is being pulled from a port. */
  setPending: (pending?: PendingConnection) => void;
  resize: () => void;
  destroy: () => void;
}

/** Longest interval a single frame may advance the animation clock by. */
const MAX_FRAME_MS = 100;

export const createScene = async (host: HTMLElement): Promise<Scene> => {
  const app = new Application();
  await app.init({
    resizeTo: host,
    antialias: true,
    background: 0x05080f,
    resolution: Math.min(window.devicePixelRatio, 2),
    autoDensity: true,
    preference: "webgl",
  });

  // Pixi's event tree is off by design: picking happens by unprojecting the
  // pointer into world space, and frames are scheduled here, not by its ticker.
  app.stage.eventMode = "none";
  app.ticker.stop();

  host.appendChild(app.canvas);

  // The world container is held at identity forever. Under a pitched camera
  // there is no single transform that expresses the projection, so every view
  // derives its own screen-space geometry from the projector instead.
  const world = new Container();
  const board = new Graphics();
  const edges = new Graphics();
  const nodes = new Graphics();
  const labels = new Container();
  const overlay = new Graphics();
  const labelPool = new Map<string, Text>();
  world.addChild(board, edges, nodes, labels, overlay);
  app.stage.addChild(world);

  const loop: {
    frame: number;
    destroyed: boolean;
    camera: Camera;
    scene: SceneDocument | undefined;
    solution: SolveResult | undefined;
    components: ReadonlyMap<string, ComponentDef>;
    pending: PendingConnection | undefined;
    selection: ReadonlySet<string>;
    selectedEdges: ReadonlySet<string>;
    marquee: ScreenRect | undefined;
    isAnimating: () => boolean;
    speed: number;
    /** Animation time in seconds — scaled, so it is not wall-clock elapsed. */
    elapsed: number;
    /** Timestamp of the previous animated frame, absent while paused. */
    lastFrameAt: number | undefined;
  } = {
    frame: 0,
    destroyed: false,
    camera: DEFAULT_CAMERA,
    scene: undefined,
    solution: undefined,
    components: new Map(),
    pending: undefined,
    selection: new Set(),
    selectedEdges: new Set(),
    marquee: undefined,
    isAnimating: () => false,
    speed: 1,
    elapsed: 0,
    lastFrameAt: undefined,
  };

  const renderFrame = (timestamp: number): void => {
    loop.frame = 0;
    // A frame can still be in flight when the host unmounts — React's strict
    // double-mount makes this reliable rather than rare.
    if (loop.destroyed) return;

    // The clock advances only while animating, and only from the previous
    // *animated* frame. Measuring from the last frame of any kind would bank
    // the whole paused interval — and every pan and every parameter edit draws
    // a frame — so resuming would jump the flow forward by however long you
    // spent stopped, which reads as a glitch rather than as time passing.
    const isAnimating = loop.isAnimating();
    if (isAnimating && loop.lastFrameAt !== undefined) {
      // Clamped, because a backgrounded tab suspends rAF entirely and the first
      // frame back would otherwise carry the whole hidden interval. The dash
      // pattern is periodic, so today that jump is invisible — this is here so
      // the next thing driven off `elapsed` does not have to discover it.
      const delta = Math.min(timestamp - loop.lastFrameAt, MAX_FRAME_MS);
      loop.elapsed += (delta / 1000) * loop.speed;
    }
    loop.lastFrameAt = isAnimating ? timestamp : undefined;

    // `app.screen` is the view rectangle in stage coordinates, which is what
    // Graphics draws in. `renderer.width` is device pixels and would put the
    // projection centre in the wrong place under autoDensity.
    const projector = createProjector(loop.camera, {
      width: app.screen.width,
      height: app.screen.height,
    });
    drawBoard(board, projector, loop.camera);

    const drawables = loop.scene
      ? drawableNodes(loop.scene, loop.components, projector, loop.solution)
      : [];
    const byId = new Map(drawables.map((drawable) => [drawable.id, drawable]));

    if (loop.scene) {
      drawEdges(
        edges,
        projector,
        loop.scene,
        byId,
        loop.selectedEdges,
        loop.solution,
        loop.elapsed,
      );
    } else edges.clear();
    drawNodes(nodes, projector, drawables, loop.selection);
    drawLabels(labels, labelPool, projector, drawables);
    drawOverlay(overlay, projector, loop.marquee, loop.pending);
    app.render();

    if (isAnimating) {
      requestRender();
    }
  };

  function requestRender(): void {
    if (loop.frame !== 0 || loop.destroyed) return;
    loop.frame = requestAnimationFrame(renderFrame);
  }

  requestRender();

  return {
    requestRender,
    setAnimationPredicate: (predicate) => {
      loop.isAnimating = predicate;
      requestRender();
    },
    setCamera: (camera) => {
      loop.camera = camera;
      requestRender();
    },
    setScene: (scene) => {
      loop.scene = scene;
      requestRender();
    },
    setSolution: (solution) => {
      loop.solution = solution;
      requestRender();
    },
    setSpeed: (multiple) => {
      loop.speed = multiple;
      requestRender();
    },
    setSelection: (selection) => {
      loop.selection = selection;
      requestRender();
    },
    setSelectedEdges: (edgeIds) => {
      loop.selectedEdges = edgeIds;
      requestRender();
    },
    setMarquee: (rect) => {
      loop.marquee = rect;
      requestRender();
    },
    setComponents: (components) => {
      loop.components = components;
      requestRender();
    },
    setPending: (pending) => {
      loop.pending = pending;
      requestRender();
    },
    resize: () => {
      // ResizePlugin sets its own `resize` to null when the app is destroyed, so
      // a late call throws rather than quietly doing nothing. Same two-halves
      // rule as renderFrame: guard the call here, cancel the frame in destroy.
      if (loop.destroyed) return;
      // ResizePlugin already listens on window, but it only resizes the
      // renderer — it never draws, and this app's ticker is stopped. Forcing the
      // resize synchronously rather than letting the plugin defer it to its own
      // animation frame is what guarantees the frame we then request draws at
      // the new size instead of the old one.
      app.resize();
      requestRender();
    },
    destroy: () => {
      loop.destroyed = true;
      if (loop.frame !== 0) cancelAnimationFrame(loop.frame);
      app.destroy(true, { children: true });
    },
  };
};
