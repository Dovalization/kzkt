import { expect, within } from "storybook/test";

import { PageFooter } from "@/components/ui/page-footer";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The foot of the start page: the method behind the figures, its error table and the source, and
 * the commit that a deployment runs. Local development has no commit, and shows no version.
 */
const meta = {
  title: "App/PageFooter",
  component: PageFooter,
  tags: ["autodocs"],
} satisfies Meta<typeof PageFooter>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OnADeployment: Story = {
  args: { commitSha: "0d17ea93c5e1f0a8b2d4e6f7a9b1c3d5e7f90123" },
  play: async ({ canvasElement }) => {
    const footer = within(canvasElement).getByRole("contentinfo");
    await expect(footer).toHaveTextContent("Version 0d17ea9");
    await expect(
      within(footer).getByRole("link", { name: "How the figures are worked out" }),
    ).toBeVisible();
  },
};

export const InLocalDevelopment: Story = {
  args: { commitSha: undefined },
  play: async ({ canvasElement }) => {
    const footer = within(canvasElement).getByRole("contentinfo");
    await expect(footer).not.toHaveTextContent(/Version|undefined/);
    await expect(within(footer).getByRole("link", { name: "Source code" })).toBeVisible();
  },
};
