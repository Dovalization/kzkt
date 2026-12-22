import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import { withTextParamOn } from "../text-param";

import type { CanvasScene } from "@/app/scenes";
import type { Design, NodeInstance } from "kzkt/design/design";

const components = withTextParamOn(buildComponentRegistry(), "app-server");

const design = (api: Partial<NodeInstance> = {}): Design => ({
  title: "Sources",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 2, ...api },
  ],
  edges: [
    {
      id: "client-api",
      from: { nodeId: "client" },
      to: { nodeId: "api" },
      mode: "sync",
      fanout: 1,
    },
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
  const component = components.get("app-server");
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
const medianSource = () =>
  screen.getByRole("button", { name: /^Options for Service time \(p50\)/ });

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

    expect(medianSource()).toHaveAccessibleName(`Options for Service time (p50): ${word}`);
  });

  it("becomes stated when a user types over a measured figure (A61)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.clear(medianField());
    await user.type(medianField(), "30");

    expect(written()).toBe(JSON.stringify({ params: { serviceTimeP50Ms: 30 }, provenance: null }));
    expect(medianSource()).toHaveAccessibleName("Options for Service time (p50): stated");
  });

  it("lets a user mark a stated figure as measured (A14)", async () => {
    const user = userEvent.setup();
    open(design({ params: { serviceTimeP50Ms: 20 } }));

    await user.click(medianSource());
    await user.click(await screen.findByRole("radio", { name: /^Measured/ }));

    expect(written()).toBe(JSON.stringify(MEASURED));
  });

  it("lets a user mark a default as measured, and writes no value (A14)", async () => {
    const user = userEvent.setup();
    open(design());

    await user.click(medianSource());
    await user.click(await screen.findByRole("radio", { name: /^Measured/ }));

    expect(written()).toBe(
      JSON.stringify({ params: null, provenance: { serviceTimeP50Ms: { source: "measured" } } }),
    );
  });

  it("removes the mark and keeps the figure, when a user chooses Stated", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.click(medianSource());
    await user.click(await screen.findByRole("radio", { name: /^Stated/ }));

    expect(written()).toBe(JSON.stringify({ params: { serviceTimeP50Ms: 20 }, provenance: null }));
  });

  it("returns the figure to its default from the ⋯, and names the default (A60)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.click(medianSource());
    await user.click(await screen.findByRole("radio", { name: /^Default · 12/ }));

    expect(written()).toBe(JSON.stringify({ params: null, provenance: null }));
    expect(medianField()).toHaveValue("12");
  });

  it("returns the figure to its default when a user empties the field (A60)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.clear(medianField());

    expect(written()).toBe(JSON.stringify({ params: null, provenance: null }));
    expect(medianField()).toHaveValue("");

    await user.tab();

    expect(medianField()).toHaveValue("12");
    expect(medianSource()).toHaveAccessibleName("Options for Service time (p50): default");
  });

  it("keeps an emptied field empty while a user types the next figure", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.clear(medianField());
    await user.type(medianField(), "7");

    expect(medianField()).toHaveValue("7");
    expect(written()).toBe(JSON.stringify({ params: { serviceTimeP50Ms: 7 }, provenance: null }));
  });

  it("offers Stated only for a figure that the design states", async () => {
    const user = userEvent.setup();
    open(design());

    await user.click(medianSource());
    await screen.findByRole("radio", { name: /^Measured/ });

    expect(screen.queryByRole("radio", { name: /^Stated/ })).toBeNull();
  });

  it("gives free text no source", () => {
    open(design());

    expect(screen.queryByRole("button", { name: /^Options for Implementation notes/ })).toBeNull();
  });

  it("gives every figure a ⋯, a figure with no help text too", () => {
    open(design());
    const figures = screen.getAllByRole("button", { name: /^Options for / });
    const sourceMenus = screen.queryAllByRole("button", { name: /^Source of / });

    expect(figures.length).toBeGreaterThan(3);
    expect(sourceMenus).toHaveLength(0);
  });

  it("holds the rest of the help beside the choice of source", async () => {
    const user = userEvent.setup();
    open(design());

    await user.click(medianSource());
    const popup = await screen.findByRole("dialog", { name: "Service time (p50)" });

    expect(popup).toHaveTextContent(/Source/);
    expect(screen.getByRole("radio", { name: /^Default/ })).toBeChecked();
  });

  it("lets the keyboard reach the choice", async () => {
    const user = userEvent.setup();
    open(design());

    medianSource().focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("radio", { name: /^Measured/ });

    await waitFor(() => {
      expect(document.activeElement).toHaveAttribute("type", "radio");
    });
  });
});

function GatewayPanel() {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "gateway"));
  const component = components.get("api-gateway");
  if (!node || !component) throw new Error("the design should hold the gateway");

  const written = JSON.stringify({ provenance: node.provenance ?? null });

  return (
    <>
      <output aria-label="written">{written}</output>
      <NodePanel node={node} component={component} state={undefined} />
    </>
  );
}

describe("the source of a setting that is not a parameter", () => {
  it("keeps the source of a rate limit in the one ⋯ of the field", async () => {
    const user = userEvent.setup();
    const gateway: Design = {
      title: "Gateway",
      nodes: [{ id: "gateway", componentId: "api-gateway", replicas: 2, rateLimitRps: 500 }],
      edges: [],
    };
    render(
      <CanvasProviders scene={scene(gateway)}>
        <GatewayPanel />
      </CanvasProviders>,
    );

    expect(screen.queryByRole("button", { name: "More about Rate limit" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Options for Rate limit: stated" }));
    await user.click(await screen.findByRole("radio", { name: /^Measured/ }));

    expect(written()).toContain('"rateLimitRps":{"source":"measured"}');
  });
});
