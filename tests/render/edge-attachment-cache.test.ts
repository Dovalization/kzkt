import { describe, expect, it } from "vitest";

import { resolveEdgeAttachments } from "@/board/edge-attachments";
import { createEdgeAttachmentCache } from "@/render/edge-attachment-cache";

import type { EdgeEndNode } from "@/board/edge-geometry";
import type { Point } from "@/board/projection";
import type { Design } from "kzkt/design/design";
import type { ComponentDefinition } from "kzkt/registry/component";

const service = { id: "app-server", archetype: "service" } as ComponentDefinition;
const store = { id: "postgres", archetype: "datastore" } as ComponentDefinition;

const buildDesign = (positions: Record<string, Point>): Design => ({
  title: "cache",
  nodes: Object.keys(positions).map((id) => ({ id, componentId: "app-server", replicas: 1 })),
  edges: [{ id: "a-b", from: { nodeId: "a" }, to: { nodeId: "b" }, mode: "sync", fanout: 1 }],
  layout: Object.fromEntries(
    Object.entries(positions).map(([id, at]) => [id, { x: at.x, y: at.y }]),
  ),
});

const buildEnds = (
  positions: Record<string, Point>,
  component: ComponentDefinition = service,
): Map<string, EdgeEndNode> =>
  new Map(Object.entries(positions).map(([id, position]) => [id, { position, component }]));

const PLACES = { a: { x: 0, y: 0 }, b: { x: 480, y: 0 } };

describe("createEdgeAttachmentCache", () => {
  it("answers a second frame with the same design and places from what it kept", () => {
    const cache = createEdgeAttachmentCache();
    const design = buildDesign(PLACES);

    const first = cache(buildEnds(PLACES))(design);
    const second = cache(buildEnds(PLACES))(design);

    expect(second).toBe(first);
  });

  it("gives the same attachments that resolving them afresh gives", () => {
    const cache = createEdgeAttachmentCache();
    const design = buildDesign(PLACES);
    const ends = buildEnds(PLACES);

    const kept = cache(ends)(design);
    const fresh = resolveEdgeAttachments(design, (nodeId) => ends.get(nodeId));

    expect(kept).toEqual(fresh);
  });

  it("lets go of what it kept when the design changes", () => {
    const cache = createEdgeAttachmentCache();
    const first = cache(buildEnds(PLACES))(buildDesign(PLACES));

    const edited = buildDesign(PLACES);
    const second = cache(buildEnds(PLACES))(edited);

    expect(second).not.toBe(first);
    expect(second).toEqual(
      resolveEdgeAttachments(edited, (nodeId) => buildEnds(PLACES).get(nodeId)),
    );
  });

  it("lets go of what it kept when a card moves", () => {
    const cache = createEdgeAttachmentCache();
    const design = buildDesign(PLACES);
    const first = cache(buildEnds(PLACES))(design);

    const moved = { ...PLACES, b: { x: 480, y: 360 } };
    const second = cache(buildEnds(moved))(design);

    expect(second).not.toBe(first);
    expect(second).toEqual(
      resolveEdgeAttachments(design, (nodeId) => buildEnds(moved).get(nodeId)),
    );
  });

  it("lets go of what it kept when a card's component changes", () => {
    const cache = createEdgeAttachmentCache();
    const design = buildDesign(PLACES);
    const first = cache(buildEnds(PLACES))(design);

    const second = cache(buildEnds(PLACES, store))(design);

    expect(second).not.toBe(first);
  });

  it("lets go of what it kept when a card joins the places", () => {
    const cache = createEdgeAttachmentCache();
    const design = buildDesign(PLACES);
    const first = cache(buildEnds(PLACES))(design);

    const second = cache(buildEnds({ ...PLACES, c: { x: 240, y: 240 } }))(design);

    expect(second).not.toBe(first);
  });
});
