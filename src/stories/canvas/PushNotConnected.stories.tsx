import { expect } from "storybook/test";

import { PushNotConnected } from "@/components/canvas/push-not-connected";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The git panel's words for a push that the git proxy refused because no connection for the host
 * is live. It names the cause and links to the page that fixes it, in place of "HTTP Error: 404".
 */
const meta = {
  title: "Canvas/PushNotConnected",
  component: PushNotConnected,
  tags: ["autodocs"],
} satisfies Meta<typeof PushNotConnected>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoLiveConnection: Story = {
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/no Git provider connection/i)).toBeVisible();
    await expect(
      canvas.getByRole("link", { name: /reconnect it in connections/i }),
    ).toHaveAttribute("href", "/connections");
    expect(canvas.queryByText(/404/)).toBeNull();
  },
};
