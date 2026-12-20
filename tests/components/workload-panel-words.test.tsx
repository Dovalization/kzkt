import { render, screen } from "@testing-library/react";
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
  it("says that the slider and the request classes are one control", async () => {
    const user = await openRequestClasses();

    expect(await screen.findByText("The slider multiplies this rate.")).toBeVisible();
    await user.click(await screen.findByRole("button", { name: "More about Base rate" }));
    expect(
      await screen.findByText(/The slider and the request classes are one control/),
    ).toBeVisible();
  });

  it("says, when a class is added, that its kind starts as Read", async () => {
    const user = await openRequestClasses();

    await user.click(await screen.findByRole("button", { name: "Customise request classes" }));
    await user.click(await screen.findByRole("button", { name: "Add a request class" }));

    expect(
      await screen.findByText(/Its kind starts as Read, so a cache can absorb it\./),
    ).toBeVisible();
  });
});
