import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it, vi } from "vitest";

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

const renderBoard = () =>
  render(
    <CanvasProviders scene={scene}>
      <TrafficControl />
      <TrafficStrip />
    </CanvasProviders>,
  );

const chip = () => screen.getByRole("button", { name: /^Traffic, / });

describe("the traffic strip", () => {
  it("is shut until the chip opens it, and the chip says which", async () => {
    const user = userEvent.setup();
    renderBoard();

    expect(screen.queryByRole("region", { name: "Traffic" })).toBeNull();
    expect(chip()).toHaveAttribute("aria-expanded", "false");

    await user.click(chip());

    expect(await screen.findByRole("region", { name: "Traffic" })).toBeVisible();
    expect(chip()).toHaveAttribute("aria-expanded", "true");
    expect(chip()).toHaveAttribute("aria-controls", "traffic-strip");
  });

  it("says its height on the document while it is open, where a message can read it", async () => {
    const user = userEvent.setup();
    renderBoard();
    const readHeight = () =>
      document.documentElement.style.getPropertyValue("--traffic-strip-height");

    await user.click(chip());
    await screen.findByRole("region", { name: "Traffic" });
    expect(readHeight()).toBe("0px");

    await user.click(chip());
    expect(readHeight()).toBe("");
  });

  it("closes from the chip again, from its own close button and on Escape", async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(chip());
    await user.click(chip());
    expect(screen.queryByRole("region", { name: "Traffic" })).toBeNull();

    await user.click(chip());
    await user.click(await screen.findByRole("button", { name: "Close the traffic strip" }));
    expect(screen.queryByRole("region", { name: "Traffic" })).toBeNull();

    await user.click(chip());
    await screen.findByRole("region", { name: "Traffic" });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("region", { name: "Traffic" })).toBeNull();
  });

  it("closes an open request class popover first on Escape", async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(chip());
    await user.click(await screen.findByRole("button", { name: /^100% reads/ }));
    await screen.findByRole("dialog", { name: "Requests" });
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Requests" })).toBeNull();
    expect(screen.getByRole("region", { name: "Traffic" })).toBeVisible();
  });

  it("gives a typed share up on Escape, and closes the popup on the next one", async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(chip());
    await user.click(await screen.findByRole("button", { name: /^100% reads/ }));
    await user.click(await screen.findByRole("button", { name: "Split further" }));
    await user.click(screen.getByRole("button", { name: "Add a request" }));
    await user.click(await screen.findByRole("menuitem", { name: /^Share of the base rate/ }));
    const field = screen.getByRole("spinbutton", { name: "Share of New request" });
    await user.clear(field);
    await user.type(field, "80");
    expect(screen.getByRole("spinbutton", { name: /^Share of (?!New)/ })).toHaveValue("20");

    await user.keyboard("{Escape}");
    expect(field).toHaveValue("50");
    expect(screen.getByRole("dialog", { name: "Requests" })).toBeVisible();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Requests" })).toBeNull();
  });

  it("gives the new name the focus at once, and takes it from no field after that", async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(chip());
    await user.click(await screen.findByRole("button", { name: /^100% reads/ }));
    await user.click(await screen.findByRole("button", { name: "Split further" }));
    await user.click(screen.getByRole("button", { name: "Add a request" }));
    const item = await screen.findByRole("menuitem", { name: /^Share of the base rate/ });
    // Frames are held back, as on a busy machine, and let go once the person has moved on.
    const heldFrames: FrameRequestCallback[] = [];
    const frames = vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => {
      heldFrames.push(frame);
      return heldFrames.length;
    });

    await user.click(item);
    const name = screen.getAllByRole("textbox", { name: "Request name" }).at(-1);
    expect(name).toHaveFocus();
    const field = screen.getByRole("spinbutton", { name: "Share of New request" });
    await user.click(field);
    await user.clear(field);
    act(() => {
      for (const frame of heldFrames.splice(0)) frame(performance.now());
    });
    await user.type(field, "80");
    frames.mockRestore();

    expect(field).toHaveValue("80");
    expect(screen.getByRole("spinbutton", { name: /^Share of (?!New)/ })).toHaveValue("20");
  });

  it("locks the share of the only request at the whole base rate, and says why", async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(chip());
    await user.click(await screen.findByRole("button", { name: /^100% reads/ }));
    await user.click(await screen.findByRole("button", { name: "Split further" }));
    const field = screen.getByRole("spinbutton", { name: /^Share of / });

    expect(field).toHaveAttribute("readonly");
    expect(field).toHaveAccessibleDescription(
      "The only request on a share, so it takes all of the base rate.",
    );
  });

  it("holds the base rate, the request classes, the entry point and Details", async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(chip());

    expect(await screen.findByRole("spinbutton", { name: "Base rate" })).toBeVisible();
    expect(screen.getByText("Requests")).toBeVisible();
    expect(screen.getByText("Entry point")).toBeVisible();
    expect(screen.getByRole("button", { name: "Details" })).toBeVisible();
    expect(screen.getByRole("slider", { name: "Traffic multiplier" })).toBeVisible();
  });

  it("gives the factor and the rate beside the slider, each once, with no label of its own", async () => {
    const user = userEvent.setup();
    renderBoard();

    await user.click(chip());
    const strip = within(await screen.findByRole("region", { name: "Traffic" }));

    expect(strip.getByText("1.00×")).toBeVisible();
    expect(strip.getByText("2.0k").parentElement).toHaveTextContent("2.0k rps");
    expect(strip.queryByText("Traffic")).toBeNull();
  });
});
