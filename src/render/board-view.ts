import { Application, Container, Graphics } from "pixi.js";

import {
  cardScale,
  CONTROL_RADIUS,
  controlCentre,
  STATUS_BADGE_RADIUS,
  statusBadgeCentre,
  TYPE_ICON_RADIUS,
  typeIconCentre,
} from "@/engine/node-geometry";
import { type ScreenRect } from "@/engine/picking";
import { type Camera, createProjector, DEFAULT_CAMERA } from "@/engine/projection";

import { drawBoard } from "./board-layer";
import { drawEdges } from "./edge-layer";
import { drawableNodes, drawNodes, drawOverlay, type PendingConnection } from "./graph-layer";
import { drawLabels, type NodeLabels } from "./node-labels";
import { PALETTE } from "./palette";
import {
  badgeGlyphFor,
  drawGlyphs,
  type PooledIcon,
  toggleGlyphFor,
  typeGlyphFor,
} from "./type-glyphs";

import type { ComponentDef, Scene, SolveResult } from "@/engine/schema";
import type { Hovered } from "@/store/interaction-store";

/**
 * The canvas lifecycle and the frame loop.
 *
 * How things look lives in the layer modules; this file owns the Pixi
 * application, the render-on-demand loop, and the handle the rest of the app
 * drives it through. Nothing here reads a store — the seam is one-way, which is
 * what keeps `render/` drivable from a fixture.
 *
 * Named for the board rather than the scene because `Scene` already means the
 * document, everywhere. When this interface was also called `Scene` every
 * importer had to alias one of the two, which is a naming problem wearing an
 * import alias.
 */

export { type PendingConnection } from "./graph-layer";

/**
 * Everything the board draws from — pushed in, never read from a store. That
 * direction is what lets `render/` be driven from a fixture with no React, no
 * stores and no `solve()` call.
 *
 * One state object with one setter rather than a setter per field. Eleven
 * setters each assigning one property and scheduling a frame meant every new
 * piece of drawable state came with a method to write, a call to remember at
 * creation, and a subscription arm — and forgetting any of the three showed up
 * as a stale pixel rather than a type error.
 */
export interface BoardViewState {
  camera: Camera;
  /** The document to draw. Absent until the first push. */
  scene: Scene | undefined;
  /**
   * The solver's answer, for status colour, the utilisation bars and the flow
   * rate on each edge. Absent before the first solve — the renderer never
   * calls `solve()` itself, so a fixture can draw a saturated board without one.
   */
  solution: SolveResult | undefined;
  /** The registry, for labels and port positions. Handed in, never loaded here. */
  components: ReadonlyMap<string, ComponentDef>;
  selection: ReadonlySet<string>;
  /** Kept apart from `selection` because the inspector treats edges differently. */
  selectedEdges: ReadonlySet<string>;
  /** Which cards should be open. The loop eases toward this; it is the target. */
  expanded: ReadonlySet<string>;
  /**
   * Which traffic classes are writes, for the colour of an edge's flow.
   *
   * The resolved set rather than the workload, so `render/` stays ignorant of
   * what a `WorkloadSpec` is — and so the mapping from `TrafficClass.kind` to a
   * set of ids is made once, in the layer that owns the document.
   */
  writeClasses: ReadonlySet<string>;
  /**
   * What the pointer is over. Drives the two things a face reveals rather than
   * states: the replica plates, and the ports at full brightness.
   */
  hovered: Hovered | undefined;
  /** Screen-space, and absent when no marquee is being dragged. */
  marquee: ScreenRect | undefined;
  /** The rubber-band line while an edge is being pulled from a port. */
  pending: PendingConnection | undefined;
  /**
   * Animation playback rate. Scales the render clock only; it reaches nothing
   * the solver sees, which is what keeps `solve()` free of a time dimension.
   */
  speed: number;
  /**
   * Governs the two render modes. While this returns false the loop runs
   * strictly on demand with the ticker stopped; while it returns true the loop
   * re-arms itself every frame. Editing is the former, a running simulation the
   * latter. A predicate rather than a flag, so the loop asks once per frame and
   * cannot fall out of step with the store the way a cached boolean could.
   */
  isAnimating: () => boolean;
}

export interface BoardView {
  /** Applies a patch and schedules a frame. Absent keys are left alone. */
  update: (patch: Partial<BoardViewState>) => void;
  /**
   * Schedules a frame without changing anything. Coalesces to one animation
   * frame no matter how many times it is called, so a burst of commands costs
   * a single render.
   */
  requestRender: () => void;
  resize: () => void;
  destroy: () => void;
}

/** Longest interval a single frame may advance the animation clock by. */
const MAX_FRAME_MS = 100;

/**
 * How fast a card opens, as an exponential approach per second.
 *
 * Exponential rather than linear over a fixed duration, for the reason the wheel
 * zoom is: it is interruptible. Toggling a card that is halfway open reverses
 * from where it is instead of restarting, and the two directions stay symmetric.
 * 14 settles visibly in about 200ms.
 */
const OPEN_SPEED = 14;

/** Below this the tween has arrived, and holding a residual would never stop. */
const OPEN_EPSILON = 0.002;

/**
 * Ease every card toward its target, and say whether any is still moving.
 *
 * Wall-clock rather than `loop.elapsed`, because that one only advances while the
 * flow is running and a card has to open on a paused board too.
 */
const stepOpenness = (loop: LoopState, timestamp: number): boolean => {
  const delta =
    loop.lastTweenAt === undefined ? 0 : Math.min(timestamp - loop.lastTweenAt, MAX_FRAME_MS);
  loop.lastTweenAt = timestamp;

  const factor = 1 - Math.exp((-OPEN_SPEED * delta) / 1000);
  const live = new Set([...loop.openness.keys(), ...loop.expanded]);

  return [...live].reduce((isGrowing, id) => {
    const target = loop.expanded.has(id) ? 1 : 0;
    const current = loop.openness.get(id) ?? 0;
    const next = current + (target - current) * factor;

    if (Math.abs(target - next) < OPEN_EPSILON) {
      // Settled. Drop a closed card rather than keeping a zero for every node
      // ever opened — the map is meant to hold what is in flight or open.
      if (target === 0) loop.openness.delete(id);
      else loop.openness.set(id, 1);
      return isGrowing;
    }

    loop.openness.set(id, next);
    return true;
  }, false);
};

/** The drawable state, plus the bookkeeping only the frame loop touches. */
interface LoopState extends BoardViewState {
  /** Handle of the frame already scheduled; `0` when none is. */
  frame: number;
  destroyed: boolean;
  /** Animation time in seconds — scaled, so it is not wall-clock elapsed. */
  elapsed: number;
  /**
   * How open each card is, eased toward `expanded` per frame.
   *
   * Renderer state, not store state: it changes every frame of a growth, and
   * putting it in the store would re-render the React chrome sixty times a second
   * to report a number only the canvas reads.
   */
  openness: Map<string, number>;
  /** Wall-clock stamp of the last tween step, absent before the first frame. */
  lastTweenAt: number | undefined;
  /** Timestamp of the previous animated frame, absent while paused. */
  lastFrameAt: number | undefined;
}

export const createBoardView = async (host: HTMLElement): Promise<BoardView> => {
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
  const icons = new Container();
  const labels = new Container();
  const overlay = new Graphics();
  const labelPool = new Map<string, NodeLabels>();
  const iconPool = new Map<string, PooledIcon>();
  // Its own pool: a node draws two marks, and this one changes with state.
  const togglePool = new Map<string, PooledIcon>();
  const badgePool = new Map<string, PooledIcon>();
  world.addChild(board, edges, nodes, icons, labels, overlay);
  app.stage.addChild(world);

  const loop: LoopState = {
    frame: 0,
    destroyed: false,
    camera: DEFAULT_CAMERA,
    scene: undefined,
    solution: undefined,
    components: new Map(),
    pending: undefined,
    selection: new Set(),
    selectedEdges: new Set(),
    writeClasses: new Set(),
    expanded: new Set(),
    hovered: undefined,
    marquee: undefined,
    isAnimating: () => false,
    speed: 1,
    elapsed: 0,
    lastFrameAt: undefined,
    openness: new Map(),
    lastTweenAt: undefined,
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
    const screen = { width: app.screen.width, height: app.screen.height };
    const projector = createProjector(loop.camera, screen);
    drawBoard(board, projector, loop.camera, screen);

    const isGrowing = stepOpenness(loop, timestamp);

    const drawables = loop.scene
      ? drawableNodes(loop.scene, loop.components, projector, loop.openness, loop.solution)
      : [];
    const byId = new Map(drawables.map((drawable) => [drawable.id, drawable]));

    if (loop.scene) {
      drawEdges(
        edges,
        projector,
        loop.scene,
        byId,
        loop.selectedEdges,
        loop.writeClasses,
        loop.solution,
        loop.elapsed,
      );
    } else edges.clear();
    drawNodes(
      nodes,
      projector,
      drawables,
      loop.selection,
      loop.hovered?.kind === "node" ? loop.hovered.id : undefined,
      loop.pending !== undefined,
    );
    drawGlyphs(
      icons,
      iconPool,
      (drawable) => projector.project(typeIconCentre(drawable.position, cardScale(drawable.open))),
      (drawable) =>
        Math.max(
          4,
          TYPE_ICON_RADIUS * projector.scaleAt(drawable.position) * cardScale(drawable.open),
        ),
      drawables,
      typeGlyphFor(PALETTE.labelDim),
    );
    drawGlyphs(
      icons,
      togglePool,
      (drawable) => projector.project(controlCentre(drawable.position, cardScale(drawable.open))),
      (drawable) =>
        Math.max(
          4,
          CONTROL_RADIUS * 0.75 * projector.scaleAt(drawable.position) * cardScale(drawable.open),
        ),
      drawables,
      toggleGlyphFor,
    );
    drawGlyphs(
      icons,
      badgePool,
      (drawable) =>
        projector.project(statusBadgeCentre(drawable.position, cardScale(drawable.open))),
      (drawable) =>
        Math.max(
          2.5,
          STATUS_BADGE_RADIUS *
            0.62 *
            projector.scaleAt(drawable.position) *
            cardScale(drawable.open),
        ),
      drawables,
      badgeGlyphFor,
    );
    drawLabels(labels, labelPool, projector, drawables);
    drawOverlay(overlay, projector, loop.marquee, loop.pending);
    app.render();

    // Either the flow is running or a card is still growing. The second is why
    // this is not just `isAnimating`: a card opens on a paused board too.
    if (isAnimating || isGrowing) {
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
    update: (patch) => {
      Object.assign(loop, patch);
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
