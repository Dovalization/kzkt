import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { buildDefaultWorkload } from "kzkt/simulation/workload";
import { describe, expect, it } from "vitest";

import { CanvasProviders } from "@/components/canvas/canvas-providers";
import { useDesign } from "@/components/canvas/design-provider";
import { TrafficControl } from "@/components/canvas/traffic-control";
import { TrafficStrip } from "@/components/canvas/traffic-strip";

import type { CanvasScene } from "@/app/scenes";
import type { Design } from "kzkt/design/design";
import type { WorkloadInput } from "kzkt/simulation/workload";

const design: Design = {
  title: "Imported design",
  nodes: [
    { id: "client", componentId: "client", replicas: 1 },
    { id: "api", componentId: "app-server", replicas: 1, label: "api" },
  ],
  edges: [
    { id: "entry", from: { nodeId: "client" }, to: { nodeId: "api" }, mode: "sync", fanout: 1 },
  ],
};

/** What a manifest import attaches: a rate that the design holds, with the mark. A50 */
const assumed: WorkloadInput = {
  ...buildDefaultWorkload("client"),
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
      <TrafficStrip />
    </CanvasProviders>,
  );

const written = (): WorkloadInput =>
  JSON.parse(screen.getByLabelText("written").textContent) as WorkloadInput;

const trigger = () => screen.getByRole("button", { name: /^Traffic, / });

const openRequestClasses = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(trigger());
  await user.click(await screen.findByRole("button", { name: /^100% reads/ }));
};

describe("the rate that an import assumed, in the header (A50, ADR-040)", () => {
  it("says beside the rate that the import assumed it", () => {
    open();

    expect(trigger()).toHaveTextContent("filled in");
    expect(trigger()).toHaveAccessibleName(/rate filled in$/);
  });

  it("says nothing beside a rate that the design states", () => {
    open(buildDefaultWorkload("client"));

    expect(trigger()).not.toHaveTextContent("filled in");
    expect(trigger()).not.toHaveAccessibleName(/filled in/);
  });

  it("says in the panel why the rate has the mark, and what to do", async () => {
    const user = userEvent.setup();
    open();

    await openRequestClasses(user);

    const panel = await screen.findByRole("dialog", { name: "Request classes" });
    expect(
      within(panel).getByText(
        "The import chose this rate. A manifest states none. Type the rate of your system.",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Options for Base rate: filled in" })).toBeVisible();
  });

  it("removes the mark when a user types a rate", async () => {
    const user = userEvent.setup();
    open();

    await user.click(trigger());
    const field = await screen.findByRole("spinbutton", { name: "Base rate" });
    await user.clear(field);
    await user.type(field, "750");

    expect(written().rps).toBe(750);
    expect(written()).not.toHaveProperty("provenance");
    expect(trigger()).not.toHaveTextContent("filled in");
    expect(screen.queryByRole("button", { name: /^Options for Base rate/ })).toBeNull();
  });

  it("removes the mark and keeps the rate when a user confirms it", async () => {
    const user = userEvent.setup();
    open();

    await openRequestClasses(user);
    await user.click(
      await screen.findByRole("button", { name: "Options for Base rate: filled in" }),
    );
    await user.click(await screen.findByRole("button", { name: "Assumed" }));

    expect(written().rps).toBe(200);
    expect(written()).not.toHaveProperty("provenance");
    expect(trigger()).not.toHaveTextContent("filled in");
  });

  it("keeps the mark when a user changes the split and not the rate", async () => {
    const user = userEvent.setup();
    open();

    await openRequestClasses(user);
    const split = await screen.findByRole("slider", { name: /reads \/ writes/i });
    split.focus();
    await user.keyboard("{ArrowRight}");

    expect(written().requestClasses.length).toBeGreaterThan(0);
    expect(written().provenance).toEqual({ rps: { source: "assumed" } });
  });
});
