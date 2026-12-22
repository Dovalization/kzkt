import { expect, within } from "storybook/test";

import { Unreachable } from "@/components/git-provider/unreachable";

import type { Meta, StoryObj } from "@storybook/nextjs-vite";

/**
 * Why a repository could not be read, when the answer is not "it is not there".
 *
 * Two reasons that look identical and send somebody somewhere different: a
 * credential that expired needs reconnecting, and a provider that did not
 * answer needs waiting. Collapsing them is what the component exists to stop —
 * its own docblock has the session it cost.
 *
 * It also exists here for a duller reason, and that one is the point of the
 * story rather than of the component. This markup carries a navigation control
 * styled as a button, and until 2026-09-04 it was a `Button` rendering a
 * `Link` — which the component library rejects at runtime, because native
 * button semantics are lost. Nothing caught it: the axe pass runs over stories,
 * and this component had none.
 */
const meta = {
  title: "App/Unreachable",
  component: Unreachable,
  tags: ["autodocs"],
  decorators: [
    (Story) => (
      <div className="w-[640px]">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof Unreachable>;

export default meta;

type Story = StoryObj<typeof meta>;

/**
 * The credential went. There is a repair and the page offers it, which is the
 * whole reason this case is told apart from the one below.
 */
export const Unauthorized: Story = {
  args: { reason: "unauthorized", gitProvider: "github", host: "github.com" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // A LINK, not a button. Both look identical and only one is honest about
    // what pressing it does — `eslint.config.ts` holds the rule now.
    const control = canvas.getByRole("link", { name: "Reconnect GitHub" });

    await expect(control).toBeVisible();
    await expect(control).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/connect\/github\?host=github\.com&returnTo=/),
    );
    await expect(canvas.queryByRole("button", { name: /reconnect/i })).toBeNull();
  },
};

/**
 * The provider did not answer. No repair is offered, deliberately — there is
 * nothing to press, and a button here would be a suggestion to do something
 * that does not help.
 */
export const Unavailable: Story = {
  args: { reason: "unavailable", gitProvider: "github", host: "github.com" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.queryByRole("link", { name: /reconnect/i })).toBeNull();
    await expect(canvas.getByText(/could not answer/i)).toBeVisible();
  },
};
