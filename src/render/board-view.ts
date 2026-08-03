import { Application, Container, Graphics } from "pixi.js";

import {
  consequenceMarkCentre,
  STATUS_BADGE_RADIUS,
  TYPE_ICON_RADIUS,
  typeIconCentre,
} from "@/engine/node-chrome";
import { bodyRowsFor, consequenceMarksFor } from "@/engine/node-figures";
import { BODY_GLYPH_RADIUS, cardBodyLayout } from "@/engine/node-geometry";
import { type ScreenRect } from "@/engine/picking";
import { type Camera, createProjector, DEFAULT_CAMERA } from "@/engine/projection";

import { drawBoard } from "./board-layer";
import { drawEdges } from "./edge-layer";
import { drawableNodes, drawNodes, drawOverlay, type PendingConnection } from "./graph-layer";
import { drawLabels, type NodeLabels } from "./node-labels";
import { PALETTE } from "./palette";
import {
  drawGlyphs,
  markGlyphFor,
  type PooledIcon,
  rowGlyphFor,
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
  /**
   * Which traffic classes are writes, for the colour of an edge's flow.
   *
   * The resolved set rather than the workload, so `render/` stays ignorant of
   * what a `WorkloadSpec` is — and so the mapping from `TrafficClass.kind` to a
   * set of ids is made once, in the layer that owns the document.
   */
  writeClasses: ReadonlySet<string>;
  /** What the pointer is over. Brings this node's ports up to full brightness. */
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

/** The drawable state, plus the bookkeeping only the frame loop touches. */
interface LoopState extends BoardViewState {
  /** Handle of the frame already scheduled; `0` when none is. */
  frame: number;
  destroyed: boolean;
  /** Animation time in seconds — scaled, so it is not wall-clock elapsed. */
  elapsed: number;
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
  const badgePool = new Map<string, PooledIcon>();
  const rowGlyphPool = new Map<string, PooledIcon>();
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
    hovered: undefined,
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
    const screen = { width: app.screen.width, height: app.screen.height };
    const projector = createProjector(loop.camera, screen);
    drawBoard(board, projector, loop.camera, screen);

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
    const typeGlyph = typeGlyphFor(PALETTE.labelDim);
    drawGlyphs(icons, iconPool, drawables, (drawable) => {
      const glyph = typeGlyph(drawable);
      return glyph
        ? [
            {
              slot: "type",
              glyph,
              centre: projector.project(typeIconCentre(drawable.position)),
              radius: Math.max(4, TYPE_ICON_RADIUS * projector.scaleAt(drawable.position)),
            },
          ]
        : [];
    });
    /*
     * The marks in the consequence band, knocked out of the discs `graph-layer` drew.
     *
     * One pool for the whole row rather than one per mark, keyed by index — a node with
     * four marks and one with one share the pool and the eviction pass drops whichever
     * slots stopped being wanted. `consequenceMarksFor` is the same function the discs
     * were placed from, so a glyph cannot land on the wrong disc.
     */
    drawGlyphs(icons, badgePool, drawables, (drawable) => {
      const radius = Math.max(
        2.5,
        STATUS_BADGE_RADIUS * 0.62 * projector.scaleAt(drawable.position),
      );

      return consequenceMarksFor(drawable.state, drawable.component?.archetype).flatMap(
        (mark, index) => {
          const glyph = markGlyphFor(mark);
          if (!glyph) return [];

          return [
            {
              slot: `mark${index.toString()}`,
              glyph,
              centre: projector.project(consequenceMarkCentre(drawable.position, index)),
              radius,
            },
          ];
        },
      );
    });

    /*
     * The mark beside each figure in a card's body.
     *
     * Its own pool, because a node draws up to five of these and the two pools above
     * draw one each — a shared pool would evict a body mark whenever the type mark for
     * the same node changed. The rows come from `bodyRowsFor`, the same function the
     * text is placed from, so a mark cannot end up beside the wrong word.
     */
    drawGlyphs(icons, rowGlyphPool, drawables, (drawable) => {
      const layout = cardBodyLayout(drawable.position);
      const radius = Math.max(2.5, BODY_GLYPH_RADIUS * projector.scaleAt(drawable.position));

      return bodyRowsFor(drawable.state, drawable.component?.archetype).flatMap((row, index) => {
        const slot = layout.rows[index];
        const glyph = rowGlyphFor(row);
        if (!slot || !glyph) return [];

        return [
          { slot: `row${index.toString()}`, glyph, centre: projector.project(slot.glyph), radius },
        ];
      });
    });
    drawLabels(labels, labelPool, projector, drawables);
    drawOverlay(overlay, projector, loop.marquee, loop.pending);
    app.render();

    // The flow, and only the flow. A card tween used to re-arm the loop as well,
    // on wall-clock rather than `elapsed`, because a card had to open on a paused
    // board — nothing outside the simulation animates now.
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
