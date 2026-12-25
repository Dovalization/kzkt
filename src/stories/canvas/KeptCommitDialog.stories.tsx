import { expect, fn, screen, userEvent } from "storybook/test";

import { KeptCommitDialog } from "@/components/canvas/kept-commit-dialog";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * What somebody sees after the version of the repository took the place of theirs. It names the branch
 * that has their commit, and each other design whose changes went there too.
 */
const meta = {
  title: "Canvas/KeptCommitDialog",
  component: KeptCommitDialog,
  args: {
    branch: "main",
    kept: "main-mine-af8462c",
    otherDesigns: [],
    isWorking: false,
    onClose: fn(),
    onPush: fn(),
    onDelete: fn(),
  },
} satisfies Meta<typeof KeptCommitDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

export const OneDesign: Story = {
  play: async ({ args }) => {
    const dialog = await screen.findByRole("dialog", {
      name: "Your commit is on main-mine-af8462c",
    });
    await expect(dialog).not.toHaveTextContent("which both sides changed");

    await userEvent.click(screen.getByRole("button", { name: "Push it" }));
    await expect(args.onPush).toHaveBeenCalled();
  },
};

export const OtherDesigns: Story = {
  args: { otherDesigns: ["orders", "receipts"] },
  play: async ({ args }) => {
    const dialog = await screen.findByRole("dialog");
    await expect(dialog).toHaveTextContent(
      "It has your changes to orders and receipts too, which both sides changed.",
    );

    await userEvent.click(screen.getByRole("button", { name: "Keep it here" }));
    await expect(args.onClose).toHaveBeenCalled();
  },
};
