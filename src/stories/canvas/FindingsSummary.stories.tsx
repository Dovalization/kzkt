import { expect, screen } from "storybook/test";

import { FindingsSummary } from "@/components/canvas/findings-summary";

import { canvasHarness, designScene, scenarioScene } from "./harness";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * How many rules fired, and what they said.
 *
 * It takes no props — the count comes from a real solve over a real design,
 * graded by the real rule corpus. That is why the interesting axis here is the
 * SCENE rather than an argument: the same component renders a badge, a list, or
 * nothing at all depending only on what the engine found.
 *
 * The empty case is the one worth pinning. `FindingsSummary` returns `null` for
 * an empty list, and that single line is what lets a scenario withhold its
 * findings as one change at the provider instead of a mode every surface has to
 * know about — no consumer ever learns that a withheld mode exists.
 */
const meta = {
  title: "Canvas/FindingsSummary",
  component: FindingsSummary,
  tags: ["autodocs"],
} satisfies Meta<typeof FindingsSummary>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * A design the corpus knows is flawed: `checkout.fan-out` retries a call with
 * no timeout, so `retry.on-unbounded-timeout` fires on a freshly seeded board.
 */
export const OneFinding: Story = {
  decorators: [canvasHarness({ scene: designScene() })],
};

/**
 * The same design as a scenario, where findings are withheld until submit.
 *
 * Renders nothing — indistinguishable from a clean design, on purpose.
 */
export const Withheld: Story = {
  decorators: [canvasHarness({ scene: scenarioScene() })],
};

/** Turned up until the design gives way, so the list has more than one thing to say. */
export const UnderLoad: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
};

/** Opened to the findings themselves — the titles come from the registry, not from here. */
export const Opened: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
  },
};

/**
 * A finding opened.
 *
 * At rest each row is one line — title, how many things it is about, and a
 * chevron — so the whole ranked list fits. The message and the paragraph that
 * teaches both arrive on the press, along with the fix when the rule has one.
 */
export const Explained: Story = {
  decorators: [canvasHarness({ scene: designScene(), trafficFactor: 12 })],
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));

    const [worst] = await screen.findAllByRole("button", { expanded: false });
    if (!worst) throw new Error("expected a collapsed finding row");
    await userEvent.click(worst);

    await expect(worst).toHaveAttribute("aria-expanded", "true");
  },
};
