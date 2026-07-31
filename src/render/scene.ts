import { Application, Container, Graphics } from "pixi.js";

import { type Camera, createProjector, DEFAULT_CAMERA, type Projector } from "@/engine/projection";

const FIELD_COLOR = 0x0a0f1a;
const GRID_MAJOR_COLOR = 0x38bdf8;
const GRID_MINOR_COLOR = 0x1f4a63;

/**
 * Board extent in world units, relative to the camera focus.
 *
 * Asymmetric on purpose. The camera sits behind the focus at ground distance
 * `distance * cos(pitch)`, so a board that reaches as far toward the viewer as
 * it does away from them puts its near edge on top of the lens — where scale
 * goes to infinity and the grid fans out into noise. Reaching further away
 * than toward is also what you actually want to see under a pitched camera.
 */
const BOARD = { near: 700, far: 2600, lateral: 2600 };
const GRID_MINOR_STEP = 48;
const GRID_MAJOR_EVERY = 5;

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
  resize: () => void;
  destroy: () => void;
}

const lerp = (from: number, to: number, t: number): number => from + (to - from) * t;

/**
 * Alpha from depth, so the board recedes rather than tiling flat.
 *
 * Under a pitched camera this is not decoration — near-to-far brightness is
 * how the vanishing point reads as distance instead of as a skewed rectangle.
 */
const depthAlpha = (depth: number, near: number, far: number, bright: number, faint: number) => {
  const t = Math.min(Math.max((depth - near) / Math.max(far - near, 1), 0), 1);
  return lerp(bright, faint, t);
};

interface GridLine {
  from: { x: number; y: number };
  to: { x: number; y: number };
  major: boolean;
}

interface BoardRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const boardRect = (camera: Camera): BoardRect => ({
  minX: camera.focusX - BOARD.lateral,
  maxX: camera.focusX + BOARD.lateral,
  minY: camera.focusY - BOARD.near,
  maxY: camera.focusY + BOARD.far,
});

const stepsBetween = (from: number, to: number): number[] => {
  const first = Math.ceil(from / GRID_MINOR_STEP);
  const last = Math.floor(to / GRID_MINOR_STEP);
  return Array.from({ length: Math.max(last - first + 1, 0) }, (_, index) => first + index);
};

const collectGridLines = (rect: BoardRect): GridLine[] => [
  ...stepsBetween(rect.minX, rect.maxX).map((index) => ({
    from: { x: index * GRID_MINOR_STEP, y: rect.minY },
    to: { x: index * GRID_MINOR_STEP, y: rect.maxY },
    major: index % GRID_MAJOR_EVERY === 0,
  })),
  ...stepsBetween(rect.minY, rect.maxY).map((index) => ({
    from: { x: rect.minX, y: index * GRID_MINOR_STEP },
    to: { x: rect.maxX, y: index * GRID_MINOR_STEP },
    major: index % GRID_MAJOR_EVERY === 0,
  })),
];

const drawBoard = (board: Graphics, projector: Projector, camera: Camera): void => {
  board.clear();

  const rect = boardRect(camera);
  const corners = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ];
  if (corners.some((corner) => projector.depthAt(corner) <= 0)) return;

  const projected = corners.map((corner) => projector.project(corner));
  const [first, ...rest] = projected;
  if (!first) return;

  board.moveTo(first.x, first.y);
  rest.forEach((point) => board.lineTo(point.x, point.y));
  board.closePath().fill(FIELD_COLOR);

  const near = projector.depthAt({ x: camera.focusX, y: rect.minY });
  const far = projector.depthAt({ x: camera.focusX, y: rect.maxY });

  // Minors first so the majors overdraw them.
  const lines = collectGridLines(rect);
  [false, true].forEach((major) => {
    lines
      .filter((line) => line.major === major)
      .forEach((line) => {
        if (projector.depthAt(line.from) <= 0 || projector.depthAt(line.to) <= 0) return;

        const from = projector.project(line.from);
        const to = projector.project(line.to);
        const midpoint = {
          x: (line.from.x + line.to.x) / 2,
          y: (line.from.y + line.to.y) / 2,
        };
        const scale = projector.scaleAt(midpoint);
        const depth = projector.depthAt(midpoint);

        board
          .moveTo(from.x, from.y)
          .lineTo(to.x, to.y)
          .stroke({
            color: major ? GRID_MAJOR_COLOR : GRID_MINOR_COLOR,
            width: Math.max(major ? 0.6 : 0.4, (major ? 1.4 : 0.9) * scale),
            alpha: major
              ? depthAlpha(depth, near, far, 0.34, 0.05)
              : depthAlpha(depth, near, far, 0.2, 0.02),
            cap: "round",
          });
      });
  });
};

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
  world.addChild(board);
  app.stage.addChild(world);

  const loop = {
    frame: 0,
    destroyed: false,
    camera: DEFAULT_CAMERA,
    isAnimating: () => false,
  };

  const renderFrame = (): void => {
    loop.frame = 0;
    // A frame can still be in flight when the host unmounts — React's strict
    // double-mount makes this reliable rather than rare.
    if (loop.destroyed) return;

    // `app.screen` is the view rectangle in stage coordinates, which is what
    // Graphics draws in. `renderer.width` is device pixels and would put the
    // projection centre in the wrong place under autoDensity.
    const projector = createProjector(loop.camera, {
      width: app.screen.width,
      height: app.screen.height,
    });
    drawBoard(board, projector, loop.camera);
    app.render();

    if (loop.isAnimating()) {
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
