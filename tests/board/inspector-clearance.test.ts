import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { getSubjectBounds, panClearOfInspector } from "@/board/inspector-clearance";
import { getCardBounds } from "@/board/node-geometry";
import { buildProjector, DEFAULT_CAMERA } from "@/board/projection";

import type { Camera, ScreenSize, WorldRect } from "@/board/projection";
import type { Design } from "kzkt/design/design";

const SCREEN: ScreenSize = { width: 1200, height: 800 };
const INSPECTOR_WIDTH = 376;
const CLEARANCE = 24;
const ROOM_RIGHT = SCREEN.width - INSPECTOR_WIDTH - CLEARANCE;

const camera: Camera = { ...DEFAULT_CAMERA, focusX: 0, focusY: 0, zoom: 1 };

const screenSpan = (at: Camera, bounds: WorldRect) => {
  const projector = buildProjector(at, SCREEN);
  return {
    left: projector.project({ x: bounds.minX, y: bounds.minY }).x,
    right: projector.project({ x: bounds.maxX, y: bounds.minY }).x,
    top: projector.project({ x: bounds.minX, y: bounds.minY }).y,
  };
};

/** A rectangle that sits on screen from `left` to `right`, at the camera above. */
const boundsOnScreen = (left: number, right: number): WorldRect => {
  const projector = buildProjector(camera, SCREEN);
  const from = projector.unproject({ x: left, y: 400 });
  const to = projector.unproject({ x: right, y: 400 });
  if (!from || !to) throw new Error("the board plane is in view");
  return { minX: from.x, maxX: to.x, minY: from.y, maxY: from.y + 100 };
};

describe("panning the board clear of the inspector", () => {
  it("leaves the camera where the subject already clears the inspector", () => {
    expect(panClearOfInspector(camera, SCREEN, boundsOnScreen(300, 600), INSPECTOR_WIDTH)).toBe(
      camera,
    );
  });

  it("moves the subject left just far enough to clear it, and not up or down", () => {
    const subject = boundsOnScreen(800, 1000);
    const panned = screenSpan(
      panClearOfInspector(camera, SCREEN, subject, INSPECTOR_WIDTH),
      subject,
    );

    expect(panned.right).toBeCloseTo(ROOM_RIGHT, 6);
    expect(panned.top).toBeCloseTo(screenSpan(camera, subject).top, 6);
  });

  it("keeps the left end of a subject wider than the room beside the inspector in view", () => {
    const subject = boundsOnScreen(200, 1100);
    const panned = screenSpan(
      panClearOfInspector(camera, SCREEN, subject, INSPECTOR_WIDTH),
      subject,
    );

    expect(panned.left).toBeCloseTo(CLEARANCE, 6);
  });
});

describe("the bounds of the selected subject", () => {
  const components = buildComponentRegistry();
  const design: Design = {
    title: "Two cards",
    nodes: [
      { id: "client", componentId: "client", replicas: 1 },
      { id: "api", componentId: "app-server", replicas: 1 },
    ],
    edges: [
      { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
    ],
    layout: { client: { x: 0, y: 0 }, api: { x: 600, y: 0 } },
  };
  const none = new Set<string>();

  it("are a card's own bounds for one node", () => {
    expect(
      getSubjectBounds(design, components, { nodes: new Set(["api"]), edges: none, groups: none }),
    ).toEqual(getCardBounds({ x: 600, y: 0 }));
  });

  it("run from one card to the other for the edge between them", () => {
    const bounds = getSubjectBounds(design, components, {
      nodes: none,
      edges: new Set(["entry"]),
      groups: none,
    });
    const client = getCardBounds({ x: 0, y: 0 });
    const api = getCardBounds({ x: 600, y: 0 });

    expect(bounds?.minX).toBeGreaterThanOrEqual(client.minX);
    expect(bounds?.minX).toBeLessThanOrEqual(client.maxX);
    expect(bounds?.maxX).toBeGreaterThanOrEqual(api.minX);
    expect(bounds?.maxX).toBeLessThanOrEqual(api.maxX);
  });

  it("are nothing for an empty selection", () => {
    expect(getSubjectBounds(design, components, { nodes: none, edges: none, groups: none })).toBe(
      null,
    );
  });
});
