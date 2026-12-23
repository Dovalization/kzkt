import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildEdgeAttachments } from "@/board/edge-attachments";

import type { Design, EdgeRoute } from "kzkt/design/design";

/**
 * Where a pinned side puts its port: at the slot nearest the end's own bend, and not leaning toward
 * the far card. The route in checkout.fan-out leaves and arrives by a bottom side with its bends at
 * the card centres, and it doubled back at both ends because the ports leaned off the centre.
 */

const REGISTRY = buildComponentRegistry();
const API_CENTRE_X = 0;
const DATABASE_CENTRE_X = 576;
const BEND_DEPTH = -408;

const buildDesign = (route: EdgeRoute | undefined): Design => ({
  title: "Pinned",
  nodes: [
    { id: "api", componentId: "app-server", replicas: 1 },
    { id: "db", componentId: "sql-store", replicas: 1 },
  ],
  edges: [{ id: "api-db", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 }],
  layout: { api: { x: API_CENTRE_X, y: 0 }, db: { x: DATABASE_CENTRE_X, y: -264 } },
  ...(route ? { routes: { "api-db": route } } : {}),
});

const getPortsX = (route: EdgeRoute | undefined): { from: number; to: number } => {
  const attachment = buildEdgeAttachments(buildDesign(route), REGISTRY).get("api-db");
  if (!attachment) throw new Error("the fixture lost its edge");

  return { from: attachment.from.x, to: attachment.to.x };
};

const bottomBoth = { from: { side: "bottom" }, to: { side: "bottom" } } as const;

describe("a pinned side with a bend", () => {
  it("puts each port at the slot nearest its own bend, at the centres", () => {
    const ports = getPortsX({
      ...bottomBoth,
      waypoints: [
        { x: API_CENTRE_X, y: BEND_DEPTH },
        { x: DATABASE_CENTRE_X, y: BEND_DEPTH },
      ],
    });

    expect(ports).toEqual({ from: API_CENTRE_X, to: DATABASE_CENTRE_X });
  });

  it.each([-48, -24, 24, 48])(
    "puts the leaving port at the slot %s units from the centre",
    (offset) => {
      const ports = getPortsX({
        ...bottomBoth,
        waypoints: [
          { x: API_CENTRE_X + offset, y: BEND_DEPTH },
          { x: DATABASE_CENTRE_X, y: BEND_DEPTH },
        ],
      });

      expect(ports.from).toBe(API_CENTRE_X + offset);
    },
  );

  it("puts the arriving port at the slot nearest the last bend", () => {
    const ports = getPortsX({
      ...bottomBoth,
      waypoints: [
        { x: API_CENTRE_X, y: BEND_DEPTH },
        { x: DATABASE_CENTRE_X - 48, y: BEND_DEPTH },
      ],
    });

    expect(ports.to).toBe(DATABASE_CENTRE_X - 48);
  });

  it("keeps a slot that the file fixes, even when the bend is elsewhere", () => {
    const rightmostSlot = 4;
    const ports = getPortsX({
      from: { side: "bottom", slot: rightmostSlot },
      to: { side: "bottom" },
      waypoints: [
        { x: API_CENTRE_X - 48, y: BEND_DEPTH },
        { x: DATABASE_CENTRE_X, y: BEND_DEPTH },
      ],
    });

    expect(ports.from).toBe(API_CENTRE_X + 48);
  });
});

describe("a side that is not pinned", () => {
  it("keeps the port where it sits without a bend", () => {
    const bend = [{ x: API_CENTRE_X - 48, y: BEND_DEPTH }];

    expect(getPortsX({ waypoints: bend })).toEqual(getPortsX(undefined));
  });
});

describe("a side shared by an aimed end and a free end", () => {
  const buildSharedDesign = (): Design => ({
    title: "Shared",
    nodes: [
      { id: "api", componentId: "app-server", replicas: 1 },
      { id: "db", componentId: "sql-store", replicas: 1 },
      { id: "cache", componentId: "sql-store", replicas: 1 },
    ],
    edges: [
      { id: "bent", from: { nodeId: "api" }, to: { nodeId: "db" }, mode: "sync", fanout: 1 },
      { id: "free", from: { nodeId: "api" }, to: { nodeId: "cache" }, mode: "sync", fanout: 1 },
    ],
    layout: { api: { x: 0, y: 0 }, db: { x: 576, y: -264 }, cache: { x: 100, y: -400 } },
    routes: {
      bent: {
        from: { side: "bottom" },
        to: { side: "bottom" },
        waypoints: [
          { x: 70, y: BEND_DEPTH },
          { x: DATABASE_CENTRE_X, y: BEND_DEPTH },
        ],
      },
    },
  });

  it("puts the aimed end at the slot nearest its bend when the free end asks for less", () => {
    const attachments = buildEdgeAttachments(buildSharedDesign(), REGISTRY);

    expect(attachments.get("bent")?.from.x).toBe(48);
    expect(attachments.get("free")?.from.x).toBe(24);
  });
});
