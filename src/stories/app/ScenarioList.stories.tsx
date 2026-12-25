import { buildScenarioRegistry } from "kzkt/registry/loader";
import { expect, within } from "storybook/test";

import { ScenarioList } from "@/components/menu/scenario-list";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The scenarios of the registry, listed as the menu lists them.
 *
 * The scenarios are the corpus's own rather than a fixture: a row that read well on a made-up
 * title would say nothing about the longest brief or the row with three objectives.
 */
const meta = {
  title: "App/ScenarioList",
  component: ScenarioList,
  tags: ["autodocs"],
} satisfies Meta<typeof ScenarioList>;

export default meta;

type Story = StoryObj<typeof meta>;

const scenarios = [...buildScenarioRegistry().values()];

/** Every scenario in the registry, each with both ways in. */
export const Registry: Story = {
  args: { scenarios },
  play: async ({ canvas }) => {
    // A row has its own marks, which are a list too, so the rows are counted by their link.
    const rows = canvas.getAllByRole("link", { name: "Open the scenario" });
    await expect(rows).toHaveLength(scenarios.length);

    const checkoutRow = canvas.getByText("The checkout that retries itself down").closest("li");
    if (checkoutRow === null) throw new Error("The checkout scenario has no row.");
    const checkout = within(checkoutRow);
    const brief = scenarios[0]?.brief ?? "";
    await expect(checkout.getByTitle(brief)).toHaveTextContent(brief);
    await expect(checkout.getByRole("link", { name: "Open as a design" })).toHaveAttribute(
      "href",
      "/designs/new?starter=checkout.fan-out",
    );
    await expect(checkout.getByRole("link", { name: "Open the scenario" })).toHaveAttribute(
      "href",
      "/scenarios/checkout.fan-out",
    );
    await expect(checkout.getByText("≤ 300ms")).toHaveAttribute("aria-hidden", "true");
    await expect(checkout.getByText("at most 300ms")).toHaveClass("sr-only");
  },
};

/** The scenario whose file has no `starter:` block offers the scenario and nothing else. */
export const WithoutAStarter: Story = {
  args: { scenarios },
  play: async ({ canvas }) => {
    const roomRow = canvas.getByText("The room nobody leaves").closest("li");
    if (roomRow === null) throw new Error("The room scenario has no row.");
    const room = within(roomRow);

    await expect(room.queryByRole("link", { name: "Open as a design" })).toBeNull();
    await expect(room.getByRole("link", { name: "Open the scenario" })).toHaveAttribute(
      "href",
      "/scenarios/collab.live-room",
    );
    await expect(canvas.getAllByRole("link", { name: "Open as a design" })).toHaveLength(
      scenarios.length - 1,
    );
  },
};
