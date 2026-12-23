import { render, screen, within } from "@testing-library/react";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";
import { useSolution } from "@/components/canvas/solution-provider";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const components = buildComponentRegistry();

const scene: CanvasScene = {
  name: "design",
  design: {
    id: "design-id",
    design: {
      title: "Checkout",
      nodes: [
        { id: "client", componentId: "client", replicas: 1 },
        { id: "api", componentId: "app-server", replicas: 2 },
      ],
      edges: [
        {
          id: "entry",
          from: { nodeId: "client" },
          to: { nodeId: "api" },
          mode: "sync",
          fanout: 1,
        },
      ],
    } satisfies Design,
    workload: { ...buildDefaultWorkload("client"), rps: 100 },
  },
};

interface PanelProps {
  nodeId: string;
}

function Panel({ nodeId }: PanelProps) {
  const design = useDesign((state) => state.design);
  const solution = useSolution();
  const node = design.nodes.find((each) => each.id === nodeId);
  const component = node ? components.get(node.componentId) : undefined;
  if (!node || !component) throw new Error("the design should hold the node");

  return <NodePanel node={node} component={component} state={solution.nodes[nodeId]} />;
}

const open = (nodeId: string) =>
  render(
    <CanvasProviders scene={scene}>
      <Panel nodeId={nodeId} />
    </CanvasProviders>,
  );

const CAPACITY_ROWS = ["Utilisation", "Cost"];

describe("the readings of a client, in the inspector", () => {
  it("shows what it sends and what it sees come back", () => {
    open("client");

    expect(screen.getByText("Sends")).toBeInTheDocument();
    const corner = document.querySelector("[data-slot=status-corner]");
    expect(corner).toHaveTextContent(/^100\s*rps$/);
    expect(within(corner as HTMLElement).getByText("rps")).toHaveClass(
      "text-muted-foreground-subtle",
    );
    // The whole form of the header: the compact one is drawn too, out of reach until it folds.
    const wholeForm = document.querySelector<HTMLElement>("[data-header-form=whole]");
    ["p50", "p99", "Errors"].forEach((label) => {
      expect(within(wholeForm as HTMLElement).getByText(label)).toBeInTheDocument();
    });
  });

  it("shows no reading of a capacity that it does not have", () => {
    open("client");

    CAPACITY_ROWS.forEach((label) => {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/% utilisation/)).not.toBeInTheDocument();
    expect(screen.queryByText(/answers a spike by shedding/)).not.toBeInTheDocument();
  });

  it("offers no replicas and no scaler, since it has no capacity for either to change", () => {
    open("client");

    expect(screen.queryByRole("textbox", { name: "Replicas" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("leaves the readings of a node with capacity as they were", () => {
    open("api");

    CAPACITY_ROWS.forEach((label) => {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    });
    expect(screen.getByText(/answers a spike by shedding/)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Autoscales" })).toBeInTheDocument();
    expect(screen.queryByText("Sends")).not.toBeInTheDocument();
  });
});
