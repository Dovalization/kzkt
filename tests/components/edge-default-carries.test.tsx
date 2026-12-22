import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Edge, NodeInstance } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const THREE_CLASSES: WorkloadInput = {
  rps: 1000,
  requestClasses: ["read", "write", "job"].map((id) => ({
    id,
    label: id,
    entryNodeId: "client",
    traffic: { share: 1 / 3 },
  })),
};

const node = (id: string, label: string): NodeInstance => ({
  id,
  componentId: id === "client" ? "client" : "app-server",
  replicas: 1,
  label,
});

const edge = (from: string, to: string, carries?: string[]): Edge => ({
  id: `${from}-${to}`,
  from: { nodeId: from },
  to: { nodeId: to },
  mode: "sync",
  fanout: 1,
  ...(carries ? { carries } : {}),
});

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Carries",
      nodes: [
        node("client", "Shoppers"),
        ...["api", "cache", "mix", "hub", "store", "x", "a", "b", "p", "q", "y", "z"].map((id) =>
          node(id, id),
        ),
      ],
      edges: [
        edge("client", "api"),
        edge("client", "cache", ["read"]),
        edge("client", "mix", ["read", "write"]),
        edge("client", "hub"),
        // Only reads reach the cache, and its other edge leaves reads out.
        edge("cache", "store"),
        edge("cache", "x", ["write"]),
        // Reads and writes reach the mix, and its other edge leaves writes out.
        edge("mix", "a"),
        edge("mix", "b", ["read"]),
        // The hub's other edge names every class, so it leaves none out.
        edge("hub", "p"),
        edge("hub", "q", ["read", "write", "job"]),
        // No edge out of the api names a carries.
        edge("api", "y"),
        edge("api", "z"),
      ],
    },
    workload: THREE_CLASSES,
  },
};

function PanelOf({ edgeId }: { edgeId: string }) {
  const held = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  if (!held) throw new Error("the design should hold the edge");

  return <EdgePanel edge={held} state={undefined} />;
}

const open = (edgeId: string) =>
  render(
    <CanvasProviders scene={scene}>
      <PanelOf edgeId={edgeId} />
    </CanvasProviders>,
  );

const HINT = /the default\. Other edges from/;

describe("the hint that a new edge carries every class", () => {
  it("counts the classes that reach the source, where another edge from it carries fewer", () => {
    open("client-api");

    expect(screen.getAllByRole("checkbox")[0]).toHaveAccessibleDescription(
      expect.stringContaining(
        "Carries all 3 request classes, the default. Other edges from Shoppers carry fewer.",
      ),
    );
  });

  it("says both where two classes reach the source", () => {
    open("mix-a");

    expect(screen.getAllByRole("checkbox")[0]).toHaveAccessibleDescription(
      expect.stringContaining(
        "Carries both request classes, the default. Other edges from mix carry fewer.",
      ),
    );
  });

  it("is absent on an edge that names its carries", () => {
    open("client-cache");

    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it("is absent where one class reaches the source", () => {
    open("cache-store");

    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it("is absent where no other edge from the source names a carries", () => {
    open("api-y");

    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it("is absent where the other edges carry every class that reaches the source", () => {
    open("hub-p");

    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });
});
