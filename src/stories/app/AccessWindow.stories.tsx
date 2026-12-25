import { expect, userEvent, within } from "storybook/test";

import { AccessWindow } from "@/components/git-provider/access-window";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * A window over an empty board, for an address that this person can open after one step. The
 * mark of the Git provider stands in the title bar only, and the button says the step in one word.
 */
const meta = {
  title: "App/AccessWindow",
  component: AccessWindow,
  tags: ["autodocs"],
  args: {
    gitProvider: "github",
    subject: { kind: "design", name: "orders-and-receipts", detail: "acme/designs" },
  },
} satisfies Meta<typeof AccessWindow>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Connect: Story = {
  args: {
    title: "Connect GitHub",
    step: { kind: "connect", gitProvider: "github", host: "github.com", label: "Connect" },
    note: "GitHub asks you to allow this. The design opens here after that.",
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const window = await page.findByRole("dialog", { name: "Connect GitHub" });

    await expect(within(window).getByRole("group", { name: "Design" })).toHaveTextContent(
      "orders-and-receipts",
    );
    await expect(within(window).getByRole("link", { name: "Connect" })).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/connect\/github\?host=github\.com&returnTo=/),
    );
    await expect(within(window).getByRole("button", { name: "Cancel" })).toBeVisible();
  },
};

/** The same window for a repository that is hidden and for one that does not exist. */
export const AddRepositories: Story = {
  args: {
    title: "Add repositories",
    step: {
      kind: "choose-repositories",
      gitProvider: "github",
      host: "github.com",
      label: "Add",
    },
    note: "On GitHub, you select the repositories to add. If this one is not there, you have no access to it.",
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const window = await page.findByRole("dialog", { name: "Add repositories" });

    await expect(within(window).getByRole("link", { name: "Add" })).toBeVisible();
  },
};

/** A deployment with an OAuth App has no page to choose on, so the only way is out. */
export const NoAccess: Story = {
  args: {
    title: "No access to this repository",
    subject: { kind: "repository", name: "acme/designs", detail: "github.com" },
    note: "Your connection does not list this repository. You may have no access to it.",
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const window = await page.findByRole("dialog", { name: "No access to this repository" });

    await expect(within(window).getByRole("group", { name: "Repository" })).toBeVisible();
    await expect(within(window).queryAllByRole("link")).toHaveLength(0);
  },
};

/** The credential went. The repair is a link, because it leaves the app. */
export const Reconnect: Story = {
  args: {
    title: "Reconnect GitHub",
    step: { kind: "connect", gitProvider: "github", host: "github.com", label: "Reconnect" },
    note: "The connection has expired. Nothing is lost.",
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    const window = await page.findByRole("dialog", { name: "Reconnect GitHub" });

    await expect(within(window).getByRole("link", { name: "Reconnect" })).toBeVisible();
    await expect(within(window).queryByRole("button", { name: /reconnect/i })).toBeNull();
    await userEvent.keyboard("{Escape}");
  },
};
