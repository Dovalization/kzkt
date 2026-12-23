import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";

import { NodePanelProbe } from "./health-cells-probe";

import type { CanvasScene } from "@/app/scenes";

/** A component whose limit is its connections fills its bar with them, and gives its rate below. */

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Live",
      nodes: [
        { id: "client", componentId: "client", label: "Viewers", replicas: 1 },
        { id: "live", componentId: "realtime-server", label: "Live updates", replicas: 1 },
      ],
      edges: [
        {
          id: "client-live",
          from: { nodeId: "client" },
          to: { nodeId: "live" },
          mode: "async",
          fanout: 1,
        },
      ],
    },
    workload: {
      rps: 20,
      requestClasses: [
        { id: "watch", label: "Watch", entryNodeId: "client", traffic: { share: 1 } },
      ],
    },
  },
};

const sectionOfTheServer = () => {
  const { container } = render(
    <CanvasProviders scene={scene}>
      <NodePanelProbe nodeId="live" />
    </CanvasProviders>,
  );
  const section = container.querySelector<HTMLElement>("[data-slot=status-section]");
  const measures = section?.querySelector<HTMLElement>("[data-slot=status-measures]");
  if (!section || !measures) throw new Error("the panel should have a status section");
  return { section, measures };
};

describe("the status of a realtime server", () => {
  it("counts connections in its bar", () => {
    const { measures } = sectionOfTheServer();

    expect(measures).toHaveTextContent(/\d+(\.\d)?k? \/ \d+(\.\d)?k? connections/);
    expect(measures).not.toHaveTextContent(/\/ [\d.]+k? rps/);
  });

  it("gives what is offered and the errors under the bar, and no In flight", () => {
    const { measures } = sectionOfTheServer();
    const labels = [...measures.querySelectorAll("dt")].map((term) => term.textContent);

    expect(labels).toEqual(["Offered", "Errors"]);
  });
});
