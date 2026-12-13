import { AccountMenu } from "@/components/auth/account-menu";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Who you are signed in as, and the way out.
 *
 * Three nullable strings and nothing else — the server component above it reads
 * the session and passes down only what is rendered, so no session data crosses
 * the boundary. That is why this stories cleanly with no auth setup at all.
 *
 * The identity states are worth seeing side by side because the fallbacks
 * cascade: no image falls back to initials, no name falls back to the email as
 * the display line, and neither falls back to "Account" with a `?`.
 */
const meta = {
  title: "App/AccountMenu",
  component: AccountMenu,
  tags: ["autodocs"],
  args: { workspaceId: null },
} satisfies Meta<typeof AccountMenu>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { name: "Guilherme Doval", email: "ada@example.test", image: null },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
  },
};

/** No name, which is every magic-link account until somebody sets one. */
export const EmailOnly: Story = {
  args: { name: null, email: "ops-oncall@example.test", image: null },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button"));
  },
};

/** Nothing at all. The trigger still has an accessible name, which is the point. */
export const Anonymous: Story = {
  args: { name: null, email: null, image: null },
};

/** Closed, at the three identity fallbacks. */
export const Triggers: Story = {
  args: { name: "Guilherme Doval", email: "ada@example.test", image: null },
  render: (args) => (
    <div className="flex items-center gap-3">
      <AccountMenu {...args} />
      <AccountMenu name={null} email="ops-oncall@example.test" image={null} workspaceId={null} />
      <AccountMenu name={null} email={null} image={null} workspaceId={null} />
    </div>
  ),
};
