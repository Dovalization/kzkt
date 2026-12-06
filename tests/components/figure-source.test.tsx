import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { loadComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import type { CanvasScene } from "@/app/scenes";
import type { Design, NodeInstance } from "kzkt/design/design";

const components = loadComponentRegistry();

const design = (api: Partial<NodeInstance> = {}): Design => ({
  schema: "sdc/design@1",
  title: "Sources",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 2, ...api },
  ],
  edges: [
    { id: "client-api", from: { node: "client" }, to: { node: "api" }, mode: "sync", fanout: 1 },
  ],
});

const MEASURED: Partial<NodeInstance> = {
  params: { serviceTimeP50Ms: 20 },
  provenance: { serviceTimeP50Ms: { source: "measured" } },
};

const scene = (start: Design): CanvasScene => ({
  name: "design",
  design: { id: "design-id", design: start, workload: undefined },
});

function ApiPanel() {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "api"));
  const component = components.get("compute.app_server");
  if (!node || !component) throw new Error("the design should hold the app server");

  const written = JSON.stringify({
    params: node.params ?? null,
    provenance: node.provenance ?? null,
  });

  return (
    <>
      <output aria-label="written">{written}</output>
      <NodePanel node={node} component={component} state={undefined} />
    </>
  );
}

const open = (start: Design) =>
  render(
    <CanvasProviders scene={scene(start)}>
      <ApiPanel />
    </CanvasProviders>,
  );

const written = () => screen.getByLabelText("written").textContent;
const medianField = () => screen.getByRole("spinbutton", { name: "Service time (p50)" });
const medianSource = () => screen.getByRole("button", { name: /^Source of Service time \(p50\)/ });

describe("the source of a figure, in the inspector", () => {
  it.each<[string, Partial<NodeInstance>, string]>([
    ["the default of the registry", {}, "default"],
    ["a figure that the design states", { params: { serviceTimeP50Ms: 20 } }, "stated"],
    ["a measured figure", MEASURED, "measured"],
    [
      "a figure that the import assumed",
      { params: { serviceTimeP50Ms: 20 }, provenance: { serviceTimeP50Ms: { source: "assumed" } } },
      "assumed",
    ],
  ])("names %s", (_what, api, word) => {
    open(design(api));

    expect(medianSource()).toHaveAccessibleName(`Source of Service time (p50): ${word}`);
  });

  it("becomes stated when a user types over a measured figure (A61)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.clear(medianField());
    await user.type(medianField(), "30");

    expect(written()).toBe(JSON.stringify({ params: { serviceTimeP50Ms: 30 }, provenance: null }));
    expect(medianSource()).toHaveAccessibleName("Source of Service time (p50): stated");
  });

  it("lets a user mark a stated figure as measured (A14)", async () => {
    const user = userEvent.setup();
    open(design({ params: { serviceTimeP50Ms: 20 } }));

    await user.click(medianSource());
    await user.click(await screen.findByRole("menuitemradio", { name: /^Measured/ }));

    expect(written()).toBe(JSON.stringify(MEASURED));
  });

  it("lets a user mark a default as measured, and writes no value (A14)", async () => {
    const user = userEvent.setup();
    open(design());

    await user.click(medianSource());
    await user.click(await screen.findByRole("menuitemradio", { name: /^Measured/ }));

    expect(written()).toBe(
      JSON.stringify({ params: null, provenance: { serviceTimeP50Ms: { source: "measured" } } }),
    );
  });

  it("removes the mark and keeps the figure, when a user chooses Stated", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.click(medianSource());
    await user.click(await screen.findByRole("menuitemradio", { name: /^Stated/ }));

    expect(written()).toBe(JSON.stringify({ params: { serviceTimeP50Ms: 20 }, provenance: null }));
  });

  it("returns the figure to its default from the menu, and names the default (A60)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.click(medianSource());
    await user.click(await screen.findByRole("menuitemradio", { name: /^Default · 12/ }));

    expect(written()).toBe(JSON.stringify({ params: null, provenance: null }));
    expect(medianField()).toHaveValue(12);
  });

  it("returns the figure to its default when a user empties the field (A60)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.clear(medianField());

    expect(written()).toBe(JSON.stringify({ params: null, provenance: null }));
    expect(medianField()).toHaveValue(null);

    await user.tab();

    expect(medianField()).toHaveValue(12);
    expect(medianSource()).toHaveAccessibleName("Source of Service time (p50): default");
  });

  it("keeps an emptied field empty while a user types the next figure", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.clear(medianField());
    await user.type(medianField(), "7");

    expect(medianField()).toHaveValue(7);
    expect(written()).toBe(JSON.stringify({ params: { serviceTimeP50Ms: 7 }, provenance: null }));
  });

  it("offers Stated only for a figure that the design states", async () => {
    const user = userEvent.setup();
    open(design());

    await user.click(medianSource());
    await screen.findByRole("menuitemradio", { name: /^Measured/ });

    expect(screen.queryByRole("menuitemradio", { name: /^Stated/ })).toBeNull();
  });

  it("gives free text no source", () => {
    open(design());

    expect(screen.queryByRole("button", { name: /^Source of Implementation notes/ })).toBeNull();
  });
});
