import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildComponentRegistry } from "kzkt/registry/loader";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { NodePanel } from "@/components/canvas/inspector/node-panel";

import { withTextParamOn } from "../fixtures/text-param";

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
/** Longer than the 300 ms a panel waits after the pointer leaves. */
const LEAVE_SETTLE_MS = 450;
const MEDIAN = "Service time, p50";
const medianField = () => screen.getByRole("spinbutton", { name: MEDIAN });

/** Focus the field, which opens the panel beside the inspector, and choose a source there. */
const chooseSource = async (
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  panelName: string,
  source: string,
) => {
  await user.click(field);
  const panel = await screen.findByRole("dialog", { name: panelName });
  await user.click(within(panel).getByRole("button", { name: source }));
};

describe("the source of a figure, in the inspector", () => {
  it.each<[string, Partial<NodeInstance>, string]>([
    ["the default of the registry", {}, "Default"],
    ["a figure that the design states", { params: { serviceTimeP50Ms: 20 } }, "Assumed"],
    ["a measured figure", MEASURED, "Measured"],
    [
      "a figure that the import assumed",
      { params: { serviceTimeP50Ms: 20 }, provenance: { serviceTimeP50Ms: { source: "assumed" } } },
      "Filled in",
    ],
  ])("names %s", (_what, api, word) => {
    open(design(api));

    expect(medianField()).toHaveAccessibleDescription(new RegExp(`Source: ${word}\\.`));
  });

  it("becomes stated when a user types over a measured figure (A61)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.clear(medianField());
    await user.type(medianField(), "30");

    expect(written()).toBe(JSON.stringify({ params: { serviceTimeP50Ms: 30 }, provenance: null }));
    expect(medianField()).toHaveAccessibleDescription(/Source: Assumed\./);
  });

  it("lets a user mark a stated figure as measured (A14)", async () => {
    const user = userEvent.setup();
    open(design({ params: { serviceTimeP50Ms: 20 } }));

    await chooseSource(user, medianField(), MEDIAN, "Measured");

    expect(written()).toBe(JSON.stringify(MEASURED));
  });

  it("lets a user mark a default as measured, and writes no value (A14)", async () => {
    const user = userEvent.setup();
    open(design());

    await chooseSource(user, medianField(), MEDIAN, "Measured");

    expect(written()).toBe(
      JSON.stringify({ params: null, provenance: { serviceTimeP50Ms: { source: "measured" } } }),
    );
  });

  it("removes the mark and keeps the figure, when a user chooses Stated", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await chooseSource(user, medianField(), MEDIAN, "Assumed");

    expect(written()).toBe(JSON.stringify({ params: { serviceTimeP50Ms: 20 }, provenance: null }));
  });

  it("returns the figure to its default from the panel, and names the default (A60)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.click(medianField());
    const panel = await screen.findByRole("dialog", { name: MEDIAN });
    expect(panel).toHaveTextContent("Default12");
    await user.click(within(panel).getByRole("button", { name: "Default" }));

    expect(written()).toBe(JSON.stringify({ params: null, provenance: null }));
    expect(medianField()).toHaveValue("12");
  });

  it("returns the figure to its default when a user empties the field (A60)", async () => {
    const user = userEvent.setup();
    open(design(MEASURED));

    await user.clear(medianField());

    expect(written()).toBe(JSON.stringify({ params: null, provenance: null }));
    expect(medianField()).toHaveValue("");

    // Leave the field the way a pointer does. Tab from it goes into its panel.
    await user.click(document.body);

    expect(medianField()).toHaveValue("12");
    expect(medianField()).toHaveAccessibleDescription(/Source: Default\./);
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

    await user.click(medianField());
    const panel = await screen.findByRole("dialog", { name: MEDIAN });

    expect(within(panel).getByRole("button", { name: "Measured" })).toBeVisible();
    expect(within(panel).queryByRole("button", { name: "Assumed" })).toBeNull();
  });

  it("gives free text no source", async () => {
    const user = userEvent.setup();
    open(design());

    await user.click(screen.getByRole("textbox", { name: "Implementation notes" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("holds the help beside the choice of source", async () => {
    const user = userEvent.setup();
    open(design());

    await user.click(medianField());
    const panel = await screen.findByRole("dialog", { name: MEDIAN });

    expect(panel).toHaveTextContent(/Where it comes from/);
    expect(within(panel).getByRole("button", { name: "Default" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("lets the keyboard reach the choice, and leave it for the next field", async () => {
    const user = userEvent.setup();
    open(design());
    const p99 = screen.getByRole("spinbutton", { name: "Service time, p99" });

    await user.click(medianField());
    await user.tab();
    const panel = await screen.findByRole("dialog", { name: MEDIAN });

    await waitFor(() => {
      expect(within(panel).getByRole("button", { name: "Default" })).toHaveFocus();
    });

    await user.tab();
    expect(p99).toHaveFocus();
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
  it("keeps the source of a rate limit in the panel of its line", async () => {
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

    await chooseSource(
      user,
      screen.getByRole("spinbutton", { name: "Rate limit" }),
      "Rate limit",
      "Measured",
    );

    expect(written()).toContain('"rateLimitRps":{"source":"measured"}');
  });

  it("keeps the panel of a field that the keyboard focused, when the pointer leaves", async () => {
    const user = userEvent.setup();
    open(design());

    medianField().focus();
    const panel = await screen.findByRole("dialog", { name: MEDIAN });
    await user.hover(panel);
    await user.unhover(panel);
    await user.unhover(medianField());
    await new Promise((resolve) => {
      setTimeout(resolve, LEAVE_SETTLE_MS);
    });

    expect(screen.getByRole("dialog", { name: MEDIAN })).toBeInTheDocument();
  });

  it("lets the panel of a field that a press focused close when the pointer leaves", async () => {
    const user = userEvent.setup();
    open(design());

    await user.click(medianField());
    await screen.findByRole("dialog", { name: MEDIAN });
    await user.unhover(medianField());

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: MEDIAN })).toBeNull();
    });
    expect(medianField()).toHaveFocus();
  });
});
