import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { EdgePanel } from "@/components/canvas/inspector/edge-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design, Edge } from "kzkt/design/design";

const ASSUMED = { source: "assumed" } as const;

/** What the manifest import makes of a checkout that names a broker: A52. */
const design = (): Design => ({
  title: "Checkout",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "frontend", componentId: "app-server", replicas: 1, label: "frontend" },
    { id: "checkout", componentId: "app-server", replicas: 1, label: "checkout" },
    { id: "kafka", componentId: "event-stream", replicas: 1, label: "kafka" },
  ],
  edges: [
    {
      id: "entry",
      from: { nodeId: "client" },
      to: { nodeId: "frontend" },
      mode: "sync",
      fanout: 1,
    },
    {
      id: "call",
      from: { nodeId: "frontend" },
      to: { nodeId: "checkout" },
      mode: "sync",
      fanout: 1,
      provenance: { mode: ASSUMED },
    },
    {
      id: "publish",
      from: { nodeId: "checkout" },
      to: { nodeId: "kafka" },
      mode: "async",
      fanout: 1,
      provenance: { from: ASSUMED, to: ASSUMED },
    },
  ],
});

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design: design(), workload: undefined },
};

function PanelOf({ edgeId }: { edgeId: string }) {
  const edge = useDesign((state) => state.design.edges.find((each) => each.id === edgeId));
  if (!edge) throw new Error("the design should hold the edge");

  const written = JSON.stringify(edge);

  return (
    <>
      <output aria-label="written">{written}</output>
      <EdgePanel edge={edge} state={undefined} />
    </>
  );
}

const open = (edgeId: string) =>
  render(
    <CanvasProviders scene={scene}>
      <PanelOf edgeId={edgeId} />
    </CanvasProviders>,
  );

const written = (): Edge => JSON.parse(screen.getByLabelText("written").textContent) as Edge;

/** Focus opens a line's panel beside the inspector, which holds its source. */
const openPanel = async (field: HTMLElement, name: string) => {
  act(() => {
    field.focus();
  });
  return screen.findByRole("dialog", { name });
};

const callField = () => screen.getByRole("button", { name: /^Call: / });

describe("the source of an edge's mode and direction, in the inspector (A52, ADR-040)", () => {
  it("marks a mode that the import assumed", () => {
    open("call");

    expect(callField()).toHaveAccessibleDescription(expect.stringContaining("Source: Filled in."));
    expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
  });

  it("removes the mark when a user confirms the mode", async () => {
    const user = userEvent.setup();
    open("call");

    await user.click(callField());
    await user.click(await screen.findByRole("menuitem", { name: "Confirm Synchronous" }));

    expect(written().mode).toBe("sync");
    expect(written()).not.toHaveProperty("provenance");
    expect(callField()).not.toHaveAccessibleDescription(expect.stringContaining("Source:"));
  });

  it("removes the mark when a user chooses a mode", async () => {
    const user = userEvent.setup();
    open("call");

    await user.click(callField());
    await user.click(await screen.findByRole("menuitemradio", { name: /^Asynchronous$/ }));

    expect(written().mode).toBe("async");
    expect(written()).not.toHaveProperty("provenance");
  });

  it("marks a direction that the import assumed", async () => {
    open("publish");

    const panel = await openPanel(screen.getByRole("button", { name: "Reverse" }), "Direction");

    expect(within(panel).getByRole("button", { name: "Filled in" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(callField()).not.toHaveAccessibleDescription(expect.stringContaining("Source:"));
  });

  it("removes both marks when a user confirms the direction", async () => {
    const user = userEvent.setup();
    open("publish");

    const panel = await openPanel(screen.getByRole("button", { name: "Reverse" }), "Direction");
    await user.click(within(panel).getByRole("button", { name: "Assumed" }));

    expect(written().from.nodeId).toBe("checkout");
    expect(written()).not.toHaveProperty("provenance");
  });

  it("reverses the edge from the panel, and the direction is then the user's", async () => {
    const user = userEvent.setup();
    open("publish");

    await user.click(screen.getByRole("button", { name: "Reverse" }));

    expect(written().from.nodeId).toBe("kafka");
    expect(written().to.nodeId).toBe("checkout");
    expect(written()).not.toHaveProperty("provenance");
    expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
  });

  it("shows no direction line on an edge that the design states, where ⋯ reverses it", () => {
    open("entry");

    expect(callField()).not.toHaveAccessibleDescription(expect.stringContaining("Source:"));
    expect(screen.queryByRole("button", { name: "Reverse" })).toBeNull();
    expect(screen.getByRole("button", { name: "More actions" })).toBeVisible();
  });
});
