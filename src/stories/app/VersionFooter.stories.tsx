import { expect, within } from "storybook/test";

import { VersionFooter } from "@/components/ui/version-footer";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The commit that a deployment runs, at the foot of the menu page. Local development has no
 * commit, and the footer is absent there.
 */
const meta = {
  title: "App/VersionFooter",
  component: VersionFooter,
  tags: ["autodocs"],
} satisfies Meta<typeof VersionFooter>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OnADeployment: Story = {
  args: { commitSha: "0d17ea93c5e1f0a8b2d4e6f7a9b1c3d5e7f90123" },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole("contentinfo")).toHaveTextContent(
      "Version 0d17ea9",
    );
  },
};

export const InLocalDevelopment: Story = {
  args: { commitSha: undefined },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole("contentinfo")).toBeNull();
  },
};
