import { buildScenarioStarterDesign } from "kzkt/design/new-design";

import { GRID_STEP } from "@/board/grid";
import { getDesignExtentBounds } from "@/board/layout";
import { scenarios } from "@/components/canvas/registry";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

export const EXAMPLE_ID = "checkout.fan-out";

/** One cell of the page's grid, in world units: half a card, so a card is two cells by two. */
const LATTICE_CELL = GRID_STEP * 4;

/** How many cells the example spans, and the world point the page centres. */
interface ExampleLattice {
  columns: number;
  rows: number;
  centre: { x: number; y: number };
  /** The world y of the example's top, which the page puts one cell under the traffic bar. */
  top: number;
}

export interface LandingExample {
  design: Design;
  /** The node the example's requests enter at. */
  entryNodeId: string;
  workload: WorkloadInput;
  scene: CanvasScene;
  lattice: ExampleLattice;
}

/**
 * A wider layout than the starter's, on the board's own lines: columns 18 steps apart, so the
 * space between two cards is two cells, and rows 11 steps apart. Layout only, so every figure
 * is the starter's.
 */
const COLUMN = 4 * LATTICE_CELL;
const ROW = 3 * LATTICE_CELL;
const LOOP_Y = -ROW - 2 * LATTICE_CELL;
const LANDING_LAYOUT = {
  client: { x: -2 * COLUMN, y: 0 },
  edge: { x: -COLUMN, y: 0 },
  orders: { x: 0, y: 0 },
  records: { x: COLUMN, y: 0 },
  notify: { x: COLUMN, y: ROW },
  mailer: { x: 2 * COLUMN, y: ROW },
  history: { x: COLUMN, y: -ROW },
  ledger: { x: 2 * COLUMN, y: -ROW },
};
/** The middle of the five ports on a side, so a straight edge runs along a line. */
const MIDDLE = 2;
const straight = {
  from: { side: "right" as const, slot: MIDDLE },
  to: { side: "left" as const, slot: MIDDLE },
};
const LANDING_ROUTES = {
  "client-edge": straight,
  "edge-orders": straight,
  "orders-records": straight,
  "history-ledger": straight,
  "notify-mailer": straight,
  "orders-notify": {
    from: { side: "right" as const, slot: MIDDLE - 1 },
    to: { side: "left" as const, slot: MIDDLE },
  },
  "orders-history": {
    from: { side: "right" as const, slot: MIDDLE + 1 },
    to: { side: "left" as const, slot: MIDDLE },
  },
  "orders-ledger": {
    from: { side: "bottom" as const },
    to: { side: "bottom" as const },
    waypoints: [
      { x: 0, y: LOOP_Y },
      { x: 2 * COLUMN, y: LOOP_Y },
    ],
  },
};
/** The margin round the example, in cells, so the outermost card does not touch the edge. */
const LATTICE_MARGIN = 1;

const buildLattice = (design: Design): ExampleLattice => {
  const bounds = getDesignExtentBounds(design);
  if (!bounds) throw new Error("the example has no extent");
  const minY = Math.min(bounds.minY, LOOP_Y - GRID_STEP);
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - minY;
  return {
    columns: Math.ceil(width / LATTICE_CELL) + LATTICE_MARGIN,
    rows: Math.ceil(height / LATTICE_CELL) + LATTICE_MARGIN,
    centre: { x: (bounds.minX + bounds.maxX) / 2, y: (minY + bounds.maxY) / 2 },
    top: bounds.maxY,
  };
};

/** The example, laid out for the page. Layout only: every figure is the starter's. */
export const buildLandingExample = (): LandingExample => {
  const scenario = scenarios.get(EXAMPLE_ID);
  if (!scenario) throw new Error(`the corpus has no ${EXAMPLE_ID}`);
  const starter = buildScenarioStarterDesign(scenario);
  const design: Design = {
    ...starter,
    scenarioId: undefined,
    layout: { ...starter.layout, ...LANDING_LAYOUT },
    routes: { ...starter.routes, ...LANDING_ROUTES },
  };
  const workload = scenario.workload;
  const entryNodeId = workload.requestClasses[0]?.entryNodeId;
  if (!entryNodeId) throw new Error(`${EXAMPLE_ID} has no entry`);

  return {
    design,
    entryNodeId,
    workload,
    scene: { name: "design", design: { id: "landing-example", design, workload } },
    lattice: buildLattice(design),
  };
};
