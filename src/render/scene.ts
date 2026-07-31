import { Application, Container, Graphics } from "pixi.js";

const FIELD_COLOR = 0x0a0f1a;
const GRID_MAJOR_COLOR = 0x38bdf8;
const GRID_MINOR_COLOR = 0x1f4a63;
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
  resize: () => void;
  destroy: () => void;
}

const drawGrid = (grid: Graphics, width: number, height: number): void => {
  grid.clear();
  grid.rect(0, 0, width, height).fill(FIELD_COLOR);

  const columns = Math.ceil(width / GRID_MINOR_STEP);
  const rows = Math.ceil(height / GRID_MINOR_STEP);

  Array.from({ length: columns + 1 }, (_, index) => index).forEach((index) => {
    const x = index * GRID_MINOR_STEP;
    const major = index % GRID_MAJOR_EVERY === 0;
    grid
      .moveTo(x, 0)
      .lineTo(x, height)
      .stroke({
        color: major ? GRID_MAJOR_COLOR : GRID_MINOR_COLOR,
        width: major ? 1 : 0.6,
        alpha: major ? 0.18 : 0.1,
      });
  });

  Array.from({ length: rows + 1 }, (_, index) => index).forEach((index) => {
    const y = index * GRID_MINOR_STEP;
    const major = index % GRID_MAJOR_EVERY === 0;
    grid
      .moveTo(0, y)
      .lineTo(width, y)
      .stroke({
        color: major ? GRID_MAJOR_COLOR : GRID_MINOR_COLOR,
        width: major ? 1 : 0.6,
        alpha: major ? 0.18 : 0.1,
      });
  });
};

export const createScene = async (host: HTMLElement): Promise<Scene> => {
  const app = new Application();
  await app.init({
    resizeTo: host,
    antialias: true,
    background: FIELD_COLOR,
    resolution: Math.min(window.devicePixelRatio, 2),
    autoDensity: true,
    preference: "webgl",
  });

  // Pixi's event tree is off by design: hit-testing happens in world space,
  // and frames are scheduled here rather than by its ticker.
  app.stage.eventMode = "none";
  app.ticker.stop();

  host.appendChild(app.canvas);

  const world = new Container();
  const grid = new Graphics();
  world.addChild(grid);
  app.stage.addChild(world);

  const loop = {
    frame: 0,
    destroyed: false,
    isAnimating: () => false,
  };

  const renderFrame = (): void => {
    loop.frame = 0;
    // A frame can still be in flight when the host unmounts — React's strict
    // double-mount makes this reliable rather than rare.
    if (loop.destroyed) return;
    drawGrid(grid, app.renderer.width, app.renderer.height);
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
    resize: () => {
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
