import { expect, screen, waitFor, within } from "storybook/test";

import { WorkloadPanel } from "@/components/canvas/inspector/workload-panel";

import { canvasHarness, designScene, scenarioScene } from "./harness";

import type { CanvasScene } from "@/app/scenes";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The traffic model: where requests enter, at what rate, and in what mix.
 *
 * The workload is NOT part of the design — it is a pinned input to `solve()`,
 * which is why editing it here is not an undoable edit and why a scenario can
 * hold it fixed while the document stays yours.
 *
 * That split is the axis these stories vary. In a scenario the panel is a
 * reading, because a design graded against a workload its own author chose
 * would make the grade meaningless.
 */
const meta = {
  title: "Canvas/Inspector/WorkloadPanel",
  component: WorkloadPanel,
  tags: ["autodocs"],
} satisfies Meta<typeof WorkloadPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

const PANEL = "w-(--inspector-width) border border-border bg-card p-4";

/** The design of the stories, with requests on a fixed rate beside its shares, or in their place. */
const ratedScene = (rates: number[], { isShareKept = true } = {}): CanvasScene => {
  const scene = designScene();
  if (scene.name !== "design") throw new Error("designScene should give a design scene");
  const { workload } = scene.design;
  if (!workload) throw new Error("the story scene should carry a workload");
  const [first] = workload.requestClasses;
  if (!first) throw new Error("the story scene should carry a request");
  const rated = rates.map((rps, index) => ({
    ...first,
    id: `rated-${String(index)}`,
    label: index === 0 ? "Nightly export" : "Health checks",
    traffic: { rps },
  }));
  const kept = isShareKept ? workload.requestClasses : [];

  return {
    ...scene,
    design: { ...scene.design, workload: { ...workload, requestClasses: [...kept, ...rated] } },
  };
};

/** Yours to edit: entry point, rate, and the read/write split. */
export const OnADocument: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
};

/** Fixed by a scenario, so it states the workload rather than offering it. */
export const PinnedByAScenario: Story = {
  decorators: [canvasHarness({ scene: scenarioScene(), className: PANEL })],
};

/**
 * The table of requests, which the split of reads and writes cannot express.
 *
 * Reached by asking for it, exactly as a user would: the panel starts with the split, which
 * is what most workloads are.
 */
export const RequestClasses: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Split further" }));
  },
};

/**
 * Removing a request class asks first, and says what it costs.
 *
 * The workload is a pinned INPUT rather than part of the document, so no
 * `Command` can undo this — and every `Edge.carries` naming the request class stops
 * carrying it. That is why this is the one workload edit behind a dialog.
 */
export const RemovingARequestClass: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Split further" }));

    const [first] = await canvas.findAllByRole("button", { name: /^remove /i });
    if (!first) throw new Error("expected a remove control for each request");
    await userEvent.click(first);

    await expect(await screen.findByText(/remove this request\?/i)).toBeVisible();
  },
};

/** A typed share moves the other rows while the person types, and Escape gives the start back. */
export const TypingAShare: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Split further" }));
    const [first, second] = await canvas.findAllByRole("spinbutton", { name: /^Share of / });
    if (!first || !(second instanceof HTMLInputElement) || !(first instanceof HTMLInputElement)) {
      throw new Error("the story scene should have two requests");
    }
    const firstAtStart = first.value;
    const secondAtStart = second.value;

    await userEvent.clear(first);
    await expect(second).toHaveValue(secondAtStart);
    await userEvent.type(first, "80");
    await expect(second).toHaveValue("20");

    await userEvent.keyboard("{Escape}");
    await expect(first).toHaveValue(firstAtStart);
    await expect(second).toHaveValue(secondAtStart);
  },
};

/** A request on a fixed rate comes on top of the base rate, in a table of its own. */
export const OneFixedRate: Story = {
  decorators: [canvasHarness({ scene: ratedScene([500]), className: PANEL })],
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("table", { name: "Share of the base rate" })).toBeVisible();
    await expect(canvas.getByRole("table", { name: "Fixed rate" })).toBeVisible();
    await expect(canvas.getByText("+500 rps")).toBeVisible();
  },
};

/** The fixed rates are added up beside their title. */
export const TwoFixedRates: Story = {
  decorators: [canvasHarness({ scene: ratedScene([500, 250]), className: PANEL })],
  play: async ({ canvas }) => {
    await expect(canvas.getByText("+750 rps")).toBeVisible();
  },
};

/** With no request on a share there is no table of shares. */
export const OnlyFixedRates: Story = {
  decorators: [
    canvasHarness({ scene: ratedScene([500, 250], { isShareKept: false }), className: PANEL }),
  ],
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("table", { name: "Share of the base rate" })).toBeNull();
    await expect(canvas.getByRole("table", { name: "Fixed rate" })).toBeVisible();
  },
};

/** A fixed rate is added from the menu of the button, and its name takes the focus, selected. */
export const AddingAFixedRate: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Split further" }));
    await userEvent.click(canvas.getByRole("button", { name: "Add a request" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /^Fixed rate/ }));

    const fixedTable = await canvas.findByRole("table", { name: "Fixed rate" });
    const name = within(fixedTable).getByRole("textbox", { name: "Request name" });
    await waitFor(async () => {
      await expect(name).toHaveFocus();
    });
    await userEvent.keyboard("Nightly export");
    await expect(name).toHaveValue("Nightly export");
  },
};

/** The menu of the button, open, with what each kind does. */
export const AddMenuOpen: Story = {
  decorators: [canvasHarness({ scene: designScene(), className: PANEL })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Split further" }));
    await userEvent.click(canvas.getByRole("button", { name: "Add a request" }));
    await expect(
      await screen.findByRole("menuitem", { name: /^Share of the base rate/ }),
    ).toBeVisible();
  },
};
