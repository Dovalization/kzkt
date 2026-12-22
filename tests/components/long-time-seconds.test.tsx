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

function toScene(lifetimeMs: number | undefined, observedP50Ms?: number): CanvasScene {
  const design: Design = {
    title: "Tracking",
    nodes: [
      {
        id: "live",
        componentId: "realtime-server",
        replicas: 1,
        ...(lifetimeMs !== undefined && { params: { serviceTimeP50Ms: lifetimeMs } }),
        ...(observedP50Ms !== undefined && { observed: { latencyP50Ms: observedP50Ms } }),
      },
    ],
    edges: [],
  };
  return { name: "design", design: { id: "design-id", design, workload: undefined } };
}

function Panel() {
  const node = useDesign((state) => state.design.nodes.find((each) => each.id === "live"));
  const component = components.get("realtime-server");
  if (!node || !component) throw new Error("the design should hold the node");

  const storedLifetime = String(node.params?.["serviceTimeP50Ms"]);
  const storedObservedP50 = String(node.observed?.latencyP50Ms);

  return (
    <>
      <output aria-label="stored lifetime">{storedLifetime}</output>
      <output aria-label="stored observed p50">{storedObservedP50}</output>
      <NodePanel node={node} component={component} state={undefined} />
    </>
  );
}

function renderPanel(lifetimeMs?: number, observedP50Ms?: number) {
  render(
    <CanvasProviders scene={toScene(lifetimeMs, observedP50Ms)}>
      <Panel />
    </CanvasProviders>,
  );
}

const lifetimeField = () => screen.getByRole("spinbutton", { name: "Connection lifetime, p50" });

describe("a time whose default is a minute or more is typed in seconds and kept in ms", () => {
  it("shows the default of 900000 ms as 900", () => {
    renderPanel();

    expect(lifetimeField()).toHaveValue("900");
  });

  it("shows 1500 ms as 1.5, with no rounding", () => {
    renderPanel(1500);

    expect(lifetimeField()).toHaveValue("1.5");
  });

  it("keeps 1.5 typed in the field as 1500 ms", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.clear(lifetimeField());
    await user.type(lifetimeField(), "1.5");

    expect(screen.getByRole("status", { name: "stored lifetime" })).toHaveTextContent(/^1500$/);
  });

  it("takes the registry's range in seconds", () => {
    renderPanel();

    expect(lifetimeField()).toHaveAttribute("aria-valuemin", "1");
    expect(lifetimeField()).toHaveAttribute("aria-valuemax", "86400");
  });
});

describe("In production takes the unit of the setting it compares with", () => {
  const observedP50Field = () => screen.getByRole("spinbutton", { name: "Dashboard p50" });

  it("shows an observed p50 of 450000 ms as 450 s", () => {
    renderPanel(undefined, 450000);

    expect(observedP50Field()).toHaveValue("450");
    expect(observedP50Field()).toHaveAccessibleDescription("s");
  });

  it("keeps 2 typed in seconds as 2000 ms", async () => {
    const user = userEvent.setup();
    renderPanel();

    await user.type(observedP50Field(), "2");

    expect(screen.getByRole("status", { name: "stored observed p50" })).toHaveTextContent(/^2000$/);
  });
});
