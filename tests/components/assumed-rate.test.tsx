import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { TrafficControl } from "@/components/canvas/traffic-control";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const design: Design = {
  schema: "sdc/design@1",
  title: "Imported design",
  nodes: [
    { id: "client", component: "traffic.client", replicas: 1 },
    { id: "api", component: "compute.app_server", replicas: 1, label: "api" },
  ],
  edges: [{ id: "entry", from: { node: "client" }, to: { node: "api" }, mode: "sync", fanout: 1 }],
};

/** What a manifest import attaches: a rate that the design holds, with the mark. A50 */
const assumed: WorkloadInput = {
  ...createDefaultWorkload("client"),
  rps: 200,
  provenance: { rps: { source: "assumed" } },
};

const scene = (workload: WorkloadInput): CanvasScene => ({
  name: "design",
  design: { id: "design-id", design, workload },
});

function Written() {
  const workload = useDesign((state) => state.workload);
  const written = JSON.stringify(workload);

  return <output aria-label="written">{written}</output>;
}

const open = (workload: WorkloadInput = assumed) =>
  render(
    <CanvasProviders scene={scene(workload)}>
      <Written />
      <TrafficControl />
    </CanvasProviders>,
  );

const written = (): WorkloadInput =>
  JSON.parse(screen.getByLabelText("written").textContent) as WorkloadInput;

const trigger = () => screen.getByRole("button", { name: /^Traffic, / });

describe("the rate that an import assumed, in the header (A50, ADR-040)", () => {
  it("says beside the rate that the import assumed it", () => {
    open();

    expect(trigger()).toHaveTextContent("assumed");
    expect(trigger()).toHaveAccessibleName(/rate assumed$/);
  });

  it("says nothing beside a rate that the design states", () => {
    open(createDefaultWorkload("client"));

    expect(trigger()).not.toHaveTextContent("assumed");
    expect(trigger()).not.toHaveAccessibleName(/assumed/);
  });

  it("says in the panel why the rate has the mark, and what to do", async () => {
    const user = userEvent.setup();
    open();

    await user.click(trigger());

    expect(
      await screen.findByText(
        "The import chose this rate. A manifest states none. Type the rate of your system.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Source of Headline rps: assumed" })).toBeVisible();
  });

  it("removes the mark when a user types a rate", async () => {
    const user = userEvent.setup();
    open();

    await user.click(trigger());
    const field = await screen.findByRole("spinbutton", { name: "Headline rps" });
    await user.clear(field);
    await user.type(field, "750");

    expect(written().rps).toBe(750);
    expect(written()).not.toHaveProperty("provenance");
    expect(trigger()).not.toHaveTextContent("assumed");
    expect(screen.queryByRole("button", { name: /^Source of Headline rps/ })).toBeNull();
  });

  it("removes the mark and keeps the rate when a user confirms it", async () => {
    const user = userEvent.setup();
    open();

    await user.click(trigger());
    await user.click(
      await screen.findByRole("button", { name: "Source of Headline rps: assumed" }),
    );
    await user.click(await screen.findByRole("menuitemradio", { name: /^Stated/ }));

    expect(written().rps).toBe(200);
    expect(written()).not.toHaveProperty("provenance");
    expect(trigger()).not.toHaveTextContent("assumed");
  });

  it("keeps the mark when a user changes the split and not the rate", async () => {
    const user = userEvent.setup();
    open();

    await user.click(trigger());
    const split = await screen.findByRole("slider", { name: /read \/ write/i });
    split.focus();
    await user.keyboard("{ArrowRight}");

    expect(written().segments.length).toBeGreaterThan(0);
    expect(written().provenance).toEqual({ rps: { source: "assumed" } });
  });
});
