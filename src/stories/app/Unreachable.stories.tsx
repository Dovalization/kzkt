import { expect, within } from "storybook/test";

import { HostNotAnswering } from "@/components/git-provider/unreachable";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/** A host that did not answer: a whole page, because there is nothing here to show. */
const meta = {
  title: "App/HostNotAnswering",
  component: HostNotAnswering,
  tags: ["autodocs"],
  args: { gitProvider: "github", host: "github.com" },
} satisfies Meta<typeof HostNotAnswering>;

export default meta;

type Story = StoryObj<typeof meta>;

/** No repair to make, only a way to ask again, and the way home. */
export const NotAvailable: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.getByRole("heading", { name: "GitHub is not available" })).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeVisible();
    await expect(canvas.getByRole("link", { name: "Home" })).toHaveAttribute("href", "/home");
    await expect(canvas.queryByRole("link", { name: /reconnect/i })).toBeNull();
  },
};
