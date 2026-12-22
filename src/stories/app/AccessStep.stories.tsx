import { expect } from "storybook/test";

import { AccessStep } from "@/components/git-provider/access-step";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/** The page for an address that this person cannot open yet. */
const meta = {
  title: "App/AccessStep",
  component: AccessStep,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="flex w-[640px] flex-col gap-6">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AccessStep>;

export default meta;

type Story = StoryObj<typeof meta>;

export const NotConnected: Story = {
  args: {
    title: "Connect GitHub to open this design",
    step: {
      kind: "connect",
      gitProvider: "github",
      host: "github.com",
      label: "Connect GitHub",
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Connect GitHub" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/connect\/github\?host=github\.com&returnTo=/),
    );
    await expect(canvas.getByRole("link", { name: "All designs" })).toBeVisible();
  },
};

/** The same page for a repository that is hidden and for one that does not exist. */
export const NotListed: Story = {
  args: {
    title: "No access to this repository",
    step: {
      kind: "choose-repositories",
      gitProvider: "github",
      host: "github.com",
      label: "Choose repositories",
    },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Choose repositories" })).toBeVisible();
  },
};

/** A deployment with an OAuth App has no page to choose on. */
export const NotListedAndNothingToChooseOn: Story = {
  args: { title: "No access to this repository" },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("link")).toHaveLength(1);
  },
};
