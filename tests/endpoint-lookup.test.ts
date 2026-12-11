import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { buildEndpointLookup } from "@/board/edge-attachments";

import type { Design } from "kzkt/design/design";

const components = loadComponentRegistry();

const design: Design = {
  schema: "sdc/design@1",
  title: "Endpoints",
  nodes: [
    { id: "api", component: "compute.app_server", replicas: 1 },
    { id: "mystery", component: "no.such_component", replicas: 1 },
  ],
  edges: [],
  layout: { api: { x: 120, y: -40 }, mystery: { x: 0, y: 0 } },
};

describe("the endpoint lookup of a design", () => {
  const lookup = buildEndpointLookup(design, components);

  it("gives a node its position and its component", () => {
    expect(lookup("api")).toEqual({
      position: { x: 120, y: -40 },
      component: components.get("compute.app_server"),
    });
  });

  it("gives a node whose component is not in the registry no component", () => {
    expect(lookup("mystery")?.component).toBeUndefined();
  });

  it("gives an id that is not a node nothing", () => {
    expect(lookup("ghost")).toBeUndefined();
  });
});
