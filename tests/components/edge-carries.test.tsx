import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Edge } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

/** With one request class, an edge can still route reads and writes apart (A71). */

const ONE_CLASS: WorkloadInput = {
  rps: 2000,
  requestClasses: [
    { id: "default", label: "User traffic", entryNodeId: "client", traffic: { share: 1 } },
  ],
};

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Feed",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "posts", componentId: "app-server", replicas: 1 },
      ],
      edges: [
        {
          id: "write-path",
          from: { nodeId: "client" },
          to: { nodeId: "posts" },
          mode: "sync",
          fanout: { byRequestClass: { default: 200 } },
        },
      ],
    },
    workload: ONE_CLASS,
  },
};

function PanelOf({ edgeId }: { edgeId: string }) {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  const workload = useDesign((state) => state.workload);
  if (!edge) throw new Error("the design should hold the edge");

  const written = JSON.stringify({
    edge,
    classIds: workload.requestClasses.map((each) => each.id),
  });

  return (
    <>
      <output aria-label="written">{written}</output>
      <EdgePanel edge={edge} state={undefined} />
    </>
  );
}

const written = (): { edge: Edge; classIds: string[] } =>
  JSON.parse(screen.getByLabelText("written").textContent) as { edge: Edge; classIds: string[] };

describe("Carries with one request class (A71)", () => {
  it("offers Reads and Writes from the start, both carried", () => {
    render(
      <CanvasProviders scene={scene}>
        <PanelOf edgeId="write-path" />
      </CanvasProviders>,
    );
    const carries = screen.getByRole("group", { name: "Request classes" });

    expect(screen.getByRole("checkbox", { name: "Reads" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Writes" })).toBeChecked();
    expect(carries).toBeVisible();
  });

  it("splits the class at the first untick, and the edge keeps its fan-out for both", async () => {
    render(
      <CanvasProviders scene={scene}>
        <PanelOf edgeId="write-path" />
      </CanvasProviders>,
    );

    await userEvent.click(screen.getByRole("checkbox", { name: "Reads" }));

    expect(written().classIds).toEqual(["read", "write"]);
    expect(written().edge).toMatchObject({
      carries: ["write"],
      fanout: { byRequestClass: { read: 200, write: 200 } },
    });
  });
});
