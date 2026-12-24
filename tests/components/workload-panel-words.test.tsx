import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { TrafficControl } from "@/components/canvas/traffic-control";
import { TrafficStrip } from "@/components/canvas/traffic-strip";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";

const design: Design = {
  title: "Checkout",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 1, label: "api" },
  ],
  edges: [
    { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
  ],
};

const scene: CanvasScene = {
  name: "design",
  design: { id: "design-id", design, workload: buildDefaultWorkload("client") },
};

const openRequestClasses = async () => {
  const user = userEvent.setup();
  render(
    <CanvasProviders scene={scene}>
      <TrafficControl />
      <TrafficStrip />
    </CanvasProviders>,
  );
  await user.click(screen.getByRole("button", { name: /^Traffic, / }));
  await user.click(await screen.findByRole("button", { name: /^100% reads/ }));
  return user;
};

describe("what the traffic panel says about its two halves", () => {
  it("says behind the base rate that the slider multiplies it", async () => {
    const user = await openRequestClasses();

    await user.click(await screen.findByRole("button", { name: "More about Base rate" }));
    expect(await screen.findByText("The traffic at 1×. The slider multiplies it.")).toBeVisible();
  });

  it("moves the split to more reads as the slider goes right", async () => {
    await openRequestClasses();

    const split = await screen.findByRole("slider", { name: "Reads / writes" });
    expect(split).toHaveAttribute("aria-valuetext", "100% reads, 0% writes");
    fireEvent.change(split, { target: { value: "80" } });
    expect(split).toHaveAttribute("aria-valuetext", "80% reads, 20% writes");
  });

  it("says, when a request is added, what its settings start from", async () => {
    const user = await openRequestClasses();

    await user.click(await screen.findByRole("button", { name: "Split further" }));
    await user.click(await screen.findByRole("button", { name: "Add a request" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Share of the base rate/ }));

    expect(
      await screen.findByText(
        "A new request starts with the settings of User traffic on every connection.",
      ),
    ).toBeVisible();
  });
});
