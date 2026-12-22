import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const components = buildComponentRegistry();

function toScene(componentId: string): CanvasScene {
  const design: Design = {
    title: "Checkout",
    nodes: [{ id: "front", componentId, replicas: 1 }],
    edges: [],
  };
  return { name: "design", design: { id: "design-id", design, workload: undefined } };
}

function Panel({ componentId }: { componentId: string }) {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "front"));
  const component = components.get(componentId);
  if (!node || !component) throw new Error("the design should hold the node");

  const storedHitRate = String(node.params?.["hitRate"]);

  return (
    <>
      <output aria-label="stored hit rate">{storedHitRate}</output>
      <NodePanel node={node} component={component} state={undefined} />
    </>
  );
}

function renderPanel(componentId: string) {
  render(
    <CanvasProviders scene={toScene(componentId)}>
      <Panel componentId={componentId} />
    </CanvasProviders>,
  );
}

describe("a hit rate is typed as a percent and kept as a share", () => {
  it.each([
    ["cache", "85"],
    ["cdn", "60"],
  ])("shows the default hit rate of a %s as %s", (componentId, shown) => {
    renderPanel(componentId);

    expect(screen.getByRole("spinbutton", { name: "Hit rate" })).toHaveValue(shown);
  });

  it("keeps 92 typed in the field as the share 0.92", async () => {
    const user = userEvent.setup();
    renderPanel("cache");
    const field = screen.getByRole("spinbutton", { name: "Hit rate" });

    await user.clear(field);
    await user.type(field, "92");

    expect(screen.getByRole("status", { name: "stored hit rate" })).toHaveTextContent(/^0\.92$/);
  });
});
