import { expect } from "storybook/test";

import { PushNotConnected } from "@/components/canvas/push-not-connected";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * The git panel's words for a push that the git proxy refused because no connection for the host
 * is live. It names the cause and links to the step that fixes it, in place of "HTTP Error: 404".
 */
const meta = {
  title: "Canvas/PushNotConnected",
  component: PushNotConnected,
  tags: ["autodocs"],
} satisfies Meta<typeof PushNotConnected>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NoLiveConnection: Story = {
  args: { remote: { gitProvider: "github", host: "github.com" } },
  play: async ({ canvas, canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(
      "Push failed. Reconnect to GitHub, then try again.",
    );
    await expect(canvas.getByRole("link", { name: "Reconnect to GitHub" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/connect\/github\?host=github\.com&returnTo=/),
    );
    expect(canvas.queryByText(/404/)).toBeNull();
  },
};
