import { expect, userEvent, waitFor, within } from "storybook/test";

import { BranchDialog } from "@/components/canvas/branch-dialog";
import { Button } from "@/components/ui/button";
import { AppFailure } from "@/shared/errors/app-failure";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/** A new branch, and what the window says where it could not be made. */
const meta = {
  title: "Canvas/BranchDialog",
  component: BranchDialog,
  tags: ["autodocs"],
  args: {
    trigger: <Button variant="outline">New branch</Button>,
    current: "main",
    branches: ["main", "sale-prep"],
    isDirty: false,
    suggested: "scale-up",
    onStart: async () => {},
    onSwitch: () => {},
  },
} satisfies Meta<typeof BranchDialog>;

export default meta;

type Story = StoryObj<typeof meta>;

const openAndCreate = async (canvasElement: HTMLElement) => {
  const owner = within(canvasElement.ownerDocument.body);
  await userEvent.click(owner.getByRole("button", { name: "New branch" }));
  await userEvent.click(await owner.findByRole("button", { name: "Create branch" }));
  return owner;
};

export const NotCreated: Story = {
  args: {
    onStart: async () => {
      throw new DOMException("There is no space for the write.", "QuotaExceededError");
    },
  },
  play: async ({ canvasElement }) => {
    const owner = await openAndCreate(canvasElement);

    await expect(await owner.findByRole("alert")).toHaveTextContent(
      "This browser has no space left.",
    );
    await waitFor(() => expect(owner.getByRole("button", { name: "Create branch" })).toBeEnabled());
  },
};

/** The branch is there, so a second "Create branch" would be refused. The switch is what is left to do. */
export const NotSwitched: Story = {
  args: {
    onStart: async () => {
      throw new AppFailure("branch-not-switched", { branch: "scale-up" });
    },
  },
  play: async ({ canvasElement }) => {
    const owner = await openAndCreate(canvasElement);

    await expect(await owner.findByRole("button", { name: "Switch branch" })).toBeVisible();
  },
};
